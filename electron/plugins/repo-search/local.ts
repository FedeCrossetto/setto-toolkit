import fs from 'fs'
import os from 'os'
import path from 'path'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import type { IpcMain } from 'electron'
import { registerHandler } from '../../core/ipc-handler'
import type { SettingsService } from '../../core/services/settings.service'
import { validatePath } from '../file-editor/path-guard'
import { buildMatcher } from '../file-editor/replace'
import type { LocalRepo, RepoFound, RepoHit, RepoQuery, RepoSummary } from '../../../src/plugins/repo-search/local-types'

/**
 * Buscar un texto en todos los repos bajados (v2). Se lee lo confirmado en git (`git grep … HEAD`) y no
 * los archivos del disco: abrirlos de a uno, con el antivirus en el medio, tarda minutos. Cada repo
 * avisa apenas termina y van primero los que se usaron último.
 */
const KEY = 'repos.folders'
const PER_REPO = 200
const MAX_HITS = 3000
const REPO_TIMEOUT_MS = 60_000
const WORKERS = Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2)))
const SKIP = new Set(['node_modules', 'bin', 'obj', 'packages', 'dist', 'build'])

/** `*.cs, sql, Voucher` → patrones de git. Sin comodín: una extensión corta o parte del nombre. */
export function pathspecs(files: string): string[] {
  return files.split(/[,;\s]+/).filter(Boolean).map((f) => {
    const p = f.replace(/\\/g, '/').replace(/^\.\//, '')
    if (/[*?]/.test(p)) return `:(icase,glob)${p.includes('/') ? p : `**/${p}`}`
    if (/^\.?[a-z0-9]{1,6}$/.test(p)) return `:(icase,glob)**/*.${p.replace(/^\./, '')}`
    return `:(icase,glob)**/*${p}*`
  })
}

const utf8 = new TextDecoder('utf-8', { fatal: true }), ansi = new TextDecoder('windows-1252')
/** Wigos mezcla archivos UTF-8 y Windows-1252: se decide por línea. */
export function decodeLine(latin1: string): string {
  const b = Buffer.from(latin1, 'latin1')
  try { return utf8.decode(b) } catch { return ansi.decode(b) }
}

/** Una línea de `git grep -n -z`: `HEAD:ruta\0línea` + `\0` o `:` (según la versión de git) + texto. */
export function parseLine(raw: string, re: RegExp): RepoHit | null {
  const m = /^HEAD:([^\0]*)\0(\d+)[\0:]([^]*)$/.exec(raw)
  if (!m) return null
  const text = decodeLine(m[3]!.slice(0, 5000)).replace(/\r$/, '')
  re.lastIndex = 0
  const from = Math.max(0, (re.exec(text)?.index ?? 0) - 60)
  return { path: decodeLine(m[1]!), line: Number(m[2]), text: (from ? '…' : '') + text.slice(from, from + 260).trim() }
}

export function grepArgs(q: RepoQuery): string[] {
  return ['-c', 'core.quotepath=off', 'grep', '-I', '-n', '-z', '--no-color', ...(q.matchCase ? [] : ['-i']), ...(q.wholeWord ? ['-w'] : []),
    q.useRegex ? '-P' : '-F', '-e', q.query, 'HEAD', '--', ...pathspecs(q.files ?? '')]
}

const stamp = async (f: string): Promise<number> => (await fs.promises.stat(f).catch(() => null))?.mtimeMs ?? 0

/** Los repos de una carpeta: ella misma, sus hijas o sus nietas. */
export async function findRepos(root: string): Promise<LocalRepo[]> {
  const out: LocalRepo[] = []
  const look = async (dir: string, depth: number): Promise<void> => {
    if (fs.existsSync(path.join(dir, '.git'))) {
      const git = path.join(dir, '.git')
      out.push({ name: path.basename(dir), path: dir, usedAt: Math.max(await stamp(path.join(git, 'logs', 'HEAD')), await stamp(path.join(git, 'index'))) })
      return
    }
    if (depth >= 2) return
    const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
    await Promise.all(entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)).map((e) => look(path.join(dir, e.name), depth + 1)))
  }
  await look(root, 0)
  return out
}

export function registerLocalRepos(ipcMain: IpcMain, settings: SettingsService): void {
  let turn = 0
  let running = new Set<ChildProcessWithoutNullStreams>()
  const cancel = (): number => { for (const p of running) p.kill(); running = new Set(); return ++turn }

  const folders = (): string[] => {
    try { const l: unknown = JSON.parse(settings.get(KEY) ?? '[]'); return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [] } catch { return [] }
  }
  const list = async (): Promise<{ folders: string[]; repos: LocalRepo[] }> => {
    const f = folders(), seen = new Map<string, LocalRepo>()
    for (const l of await Promise.all(f.map(findRepos))) for (const r of l) seen.set(r.path.toLowerCase(), r)
    return { folders: f, repos: [...seen.values()].sort((a, b) => b.usedAt - a.usedAt) }
  }

  const grep = (repo: LocalRepo, q: RepoQuery, re: RegExp): Promise<Omit<RepoFound, 'id' | 'repo'>> => new Promise((resolve) => {
    const hits: RepoHit[] = []
    let rest = '', err = '', limited = false
    const p = spawn('git', grepArgs(q), { cwd: repo.path, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } })
    running.add(p)
    // Que no le saque aire a lo que se esté usando.
    try { if (p.pid) os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* ya terminó */ }
    const timer = setTimeout(() => { err = 'tardó demasiado'; p.kill() }, REPO_TIMEOUT_MS)
    const end = (error: string | null): void => { clearTimeout(timer); running.delete(p); resolve({ hits, limited, error }) }
    p.stdin.end()
    p.stdout.setEncoding('latin1')
    p.stdout.on('data', (chunk: string) => {
      if (limited) return
      const lines = (rest + chunk).split('\n')
      rest = lines.pop()!
      for (const l of lines) {
        const h = parseLine(l, re)
        if (h) hits.push(h)
        if (hits.length >= PER_REPO) { limited = true; p.kill(); return }
      }
    })
    p.stderr.on('data', (d: Buffer) => { if (err.length < 300) err += d.toString() })
    p.on('error', (e: NodeJS.ErrnoException) => end(e.code === 'ENOENT' ? 'Falta instalar git en esta PC' : e.message))
    // 1 = no encontró nada; un repo recién creado, sin commits, tampoco es un error.
    p.on('close', (code) => end(limited || code === 0 || code === 1 || /unable to resolve revision|ambiguous argument|bad revision/i.test(err) ? null : err.trim().split('\n')[0] || 'no se pudo leer'))
  })

  registerHandler(ipcMain, 'repos:list', list)
  registerHandler(ipcMain, 'repos:set-folders', (_e, dirs: string[]) => {
    if (!Array.isArray(dirs)) throw new Error('Carpetas no válidas')
    settings.set(KEY, JSON.stringify([...new Set(dirs.slice(0, 20).map((d) => validatePath(d)))]))
    return list()
  })
  registerHandler(ipcMain, 'repos:cancel', () => { cancel() })
  registerHandler(ipcMain, 'repos:search', async (e, id: number, q: RepoQuery): Promise<RepoSummary> => {
    const mine = cancel()
    if (typeof q?.query !== 'string' || q.query.trim().length < 2 || q.query.length > 500 || /[\r\n\0]/.test(q.query)) throw new Error('Escribí al menos 2 letras, en una sola línea')
    const re = buildMatcher(q.query, !!q.useRegex, q)
    const todo = (await list()).repos
    const sum: RepoSummary = { repos: todo.length, hits: 0, limited: false, failed: [], stopped: false }
    const work = async (): Promise<void> => {
      for (let r = todo.shift(); r && mine === turn; r = todo.shift()) {
        const found = await grep(r, q, re)
        if (mine !== turn) return
        sum.hits += found.hits.length
        if (found.error) sum.failed.push({ repo: r.name, error: found.error })
        if (!e.sender.isDestroyed()) e.sender.send('repos:found', { id, repo: r, ...found } satisfies RepoFound)
        if (sum.hits >= MAX_HITS) { sum.limited = true; todo.length = 0 }
      }
    }
    await Promise.all(Array.from({ length: WORKERS }, work))
    sum.stopped = mine !== turn
    return sum
  })
}
