import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import type { WebContents } from 'electron'
import type { SettingsService } from '../../core/services/settings.service'
import { decodeBytes, detectEncoding, looksBinary } from '../file-editor/encoding'
import { headOf, Mirror } from './mirror'
import type { LocalRepo, RepoContext, RepoHit, RepoQuery, RepoSummary } from '../../../src/plugins/repo-search/local-types'

/**
 * Buscar un texto en todos los repos bajados (v2). Se lee lo confirmado en git (`git grep … HEAD`) y no
 * los archivos del disco: abrirlos de a uno, con el antivirus en el medio, tarda minutos. Cada repo
 * avisa apenas termina y van primero los que se usaron último. Después se agregan los archivos con
 * cambios sin confirmar, que son pocos y sí se leen del disco. Lo usan Repositorios y el Editor.
 */
const KEY = 'repos.folders', EXTRA_KEY = 'repos.extra'
const START_SYNC_MS = 90_000
const REPO_TIMEOUT_MS = 60_000
const DIRTY_MAX = 3000, DISK_TTL_MS = 15_000
const MAX_FILE = 5 * 1024 * 1024
const AROUND = 5
const WORKERS = Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2)))
export const SKIP_DIRS = new Set(['node_modules', '.git', '.vs', '__pycache__', '.next', 'dist', 'build', 'bin', 'obj', 'packages', '.cache', 'coverage'])
/** Está en una carpeta de dependencias o compilados. */
export const skipped = (rel: string): boolean => rel.split('/').slice(0, -1).some((d) => SKIP_DIRS.has(d))
/** Archivos que deberían ser de texto: si git los toma por binarios (UTF-16), se leen del disco. */
const TEXT_EXT = 'sql cs vb txt xml config resx html htm js ts css json md rc ini log bat cmd ps1 csproj vbproj sln xaml rdl'.split(' ')

/** `*.cs, sql, Voucher` → patrones de git. Sin comodín: una extensión corta o parte del nombre. */
export function pathspecs(files: string, sub = ''): string[] {
  const base = sub ? `${sub.replace(/[\\*?[\]]/g, '\\$&')}/` : ''
  const all = files.split(/[,;\s]+/).filter(Boolean).map((f) => {
    const p = f.replace(/\\/g, '/').replace(/^\.\//, '')
    if (/[*?]/.test(p)) return `:(icase,glob)${base}${p.includes('/') ? p : `**/${p}`}`
    if (/^\.?[a-z0-9]{1,6}$/.test(p)) return `:(icase,glob)${base}**/*.${p.replace(/^\./, '')}`
    return `:(icase,glob)${base}**/*${p}*`
  })
  return all.length || !base ? all : [`:(icase,glob)${base}**`]
}

/** El mismo filtro de `pathspecs`, para los archivos que se leen del disco. */
export function fileFilter(files: string): (p: string) => boolean {
  const all = pathspecs(files).map((s) => new RegExp(`^${s.replace(/^:\([^)]*\)/, '').replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\/|\*\*|\*|\?/g, (m) => (m === '**/' ? '(?:.*/)?' : m === '**' ? '.*' : m === '*' ? '[^/]*' : '[^/]'))}$`, 'i'))
  return (p) => !all.length || all.some((r) => r.test(p))
}

/** Recorte de una línea alrededor de lo encontrado. */
function cut(text: string, index: number): string {
  const from = Math.max(0, index - 60)
  return (from ? '…' : '') + text.slice(from, from + 260).trim()
}

export function searchText(text: string, file: string, re: RegExp, dirty = true): RepoHit[] {
  const out: RepoHit[] = []
  text.split(/\r\n|\n|\r/).forEach((l, i) => {
    const line = l.slice(0, 5000)
    re.lastIndex = 0
    const m = re.exec(line)
    if (m) out.push({ path: file, line: i + 1, text: cut(line, m.index), ...(dirty ? { dirty } : {}) })
  })
  return out
}

export function around(text: string, line: number): RepoContext {
  const all = text.split(/\r\n|\n|\r/), from = Math.max(1, line - AROUND)
  return { from, lines: all.slice(from - 1, line + AROUND).map((l) => l.slice(0, 400)) }
}

const decode = (b: Buffer): string | null => { const enc = detectEncoding(b); return looksBinary(b, enc) ? null : decodeBytes(b, enc) }
export async function readText(file: string): Promise<string | null> {
  const s = await fs.promises.stat(file).catch(() => null)
  return s?.isFile() && s.size <= MAX_FILE ? decode(await fs.promises.readFile(file)) : null
}

/** Con un idioma UTF-8, git descarta las líneas en Windows-1252: `LC_ALL=C` hace que compare bytes. */
export const GIT_ENV = { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }
export const git = (cwd: string, args: string[]): Promise<Buffer> => new Promise((resolve, reject) => {
  execFile('git', args, { cwd, encoding: 'buffer', maxBuffer: 50 * 1024 * 1024, timeout: REPO_TIMEOUT_MS, windowsHide: true, env: GIT_ENV }, (e, out) => (e ? reject(e) : resolve(out)))
})

export const names = async (dir: string, args: string[]): Promise<string[]> => (await git(dir, args).catch(() => Buffer.alloc(0))).toString('utf8').split('\0').filter(Boolean)

/** Archivos de `dir`, de a uno, salteando dependencias, compilados y lo que diga `skip`. */
export async function* walk(dir: string, alive: () => boolean = () => true, skip?: Set<string>): AsyncGenerator<string> {
  const queue = [dir]
  while (queue.length && alive()) {
    const d = queue.shift()!
    let entries: fs.Dirent[]
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !skip?.has(p.toLowerCase())) queue.push(p) }
      else if (e.isFile()) yield p
    }
  }
}

/** Lo que git no sigue; con `ignored`, también lo que ignora a propósito (logs), sin compilados. */
export async function untracked(dir: string, ignored: boolean): Promise<string[]> {
  if (!ignored) return names(dir, ['ls-files', '-o', '--exclude-standard', '-z'])
  const out: string[] = []
  // `--directory` junta en un renglón cada carpeta entera: no hace falta que git recorra `bin` y `obj`.
  for (const f of await names(dir, ['ls-files', '-o', '--directory', '-z'])) {
    if (skipped(f) || out.length >= DIRTY_MAX) continue
    if (!f.endsWith('/')) out.push(f)
    else if (!fs.existsSync(path.join(dir, f, '.git'))) for await (const w of walk(path.join(dir, f), () => out.length < DIRTY_MAX)) out.push(path.relative(dir, w).replaceAll('\\', '/'))
  }
  return out
}

/** Archivos cambiados o nuevos que todavía no están en un commit (también los borrados). */
export async function dirtyFiles(dir: string, ignored = false): Promise<string[]> {
  const [changed, fresh] = await Promise.all([names(dir, ['diff', '--name-only', '--no-renames', '-z', 'HEAD']), untracked(dir, ignored)])
  return [...new Set([...changed, ...fresh])].slice(0, DIRTY_MAX)
}

const utf8 = new TextDecoder('utf-8', { fatal: true }), ansi = new TextDecoder('windows-1252')
/** Wigos mezcla archivos UTF-8 y Windows-1252: se decide por línea. */
export function decodeLine(latin1: string): string {
  const b = Buffer.from(latin1, 'latin1')
  try { return utf8.decode(b) } catch { return ansi.decode(b) }
}

/** Una línea de `git grep -n -z`: `HEAD:ruta (o la referencia de la copia)\0línea` + `\0` o `:` (según la versión de git) + texto. */
export function parseLine(raw: string, re: RegExp): RepoHit | null {
  const m = /^(?:HEAD|refs\/repos\/\w+):([^\0]*)\0(\d+)[\0:]([^]*)$/.exec(raw)
  if (!m) return null
  const text = decodeLine(m[3]!.slice(0, 5000)).replace(/\r$/, '')
  re.lastIndex = 0
  const at = re.exec(text)?.index
  // git compara bytes: con acentos o palabra entera puede traer de más.
  if (at === undefined && m[3]!.length < 5000) return null
  return { path: decodeLine(m[1]!), line: Number(m[2]), text: cut(text, at ?? 0) }
}

const ASCII = /^[\x20-\x7e\t]*$/
/** Con acentos hay que encontrar la palabra en UTF-8 y en Windows-1252: se pide «cualquier letra» ahí y `parseLine` confirma. */
const accented = (q: RepoQuery): boolean => !q.useRegex && !ASCII.test(q.query)

export function grepArgs(q: RepoQuery, rev = 'HEAD', sub = ''): string[] {
  const loose = accented(q)
  const text = loose ? q.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[^\x20-\x7e\t]+/g, (m) => `.{1,${m.length * 4}}`) : q.query
  return ['-c', 'core.quotepath=off', 'grep', '-I', '-n', '-z', '--no-color', ...(q.matchCase ? [] : ['-i']), ...(q.wholeWord && !loose ? ['-w'] : []),
    q.useRegex ? '-P' : loose ? '-E' : '-F', '-e', text, rev, '--', ...pathspecs(q.files ?? '', sub)]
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
    await Promise.all(entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name)).map((e) => look(path.join(dir, e.name), depth + 1)))
  }
  await look(root, 0)
  return out
}

/** El repo que contiene a `dir`, y la carpeta adentro de él. */
export function repoOf(dir: string): { repo: LocalRepo; sub: string } | null {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return { repo: { name: path.basename(d), path: d, usedAt: 0 }, sub: path.relative(d, dir).replaceAll('\\', '/') }
    if (d === path.dirname(d)) return null
  }
}

export async function inTurns<T>(items: Iterable<T>, n: number, run: (x: T) => Promise<void>, alive: () => boolean): Promise<void> {
  const l = [...items]
  await Promise.all(Array.from({ length: n }, async () => { for (let x = l.shift(); x !== undefined && alive(); x = l.shift()) await run(x) }))
}

/** Una búsqueda en curso: al cancelarla se cortan sus procesos. */
export class Job {
  alive = true
  procs = new Set<ChildProcessWithoutNullStreams>()
  cancel(): void { this.alive = false; for (const p of this.procs) p.kill() }
}

export interface Found { hits: RepoHit[]; limited: boolean; error: string | null }
export interface SearchOptions {
  /** Líneas por repo y en total. */
  perRepo: number; max: number
  /** Incluir lo que git ignora (logs) y saltear los compilados: como buscar en la carpeta. */
  folder?: boolean
  onFound: (repo: LocalRepo, f: Found, again: boolean) => void
}

export class RepoEngine {
  viewer: WebContents | null = null
  readonly mirror: Mirror
  private busy = 0
  private disks = new Map<string, { at: number; files: Promise<string[]> }>()
  private blind: Record<string, { sha: string; files: string[] }> | null = null

  constructor(private settings: SettingsService, mirrorDir: string) {
    this.mirror = new Mirror(mirrorDir, (p) => { if (this.viewer && !this.viewer.isDestroyed()) this.viewer.send('repos:mirror', p) })
    setTimeout(() => { if (this.folders().length || this.strings(EXTRA_KEY).length) this.sync() }, START_SYNC_MS).unref()
  }

  private strings(key: string): string[] {
    try { const l: unknown = JSON.parse(this.settings.get(key) ?? '[]'); return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [] } catch { return [] }
  }
  folders(): string[] { return this.strings(KEY) }
  setFolders(l: string[]): void { this.settings.set(KEY, JSON.stringify(l)) }
  async list(): Promise<{ folders: string[]; repos: LocalRepo[] }> {
    const f = this.folders(), seen = new Map<string, LocalRepo>()
    for (const l of await Promise.all(f.map(findRepos))) for (const r of l) seen.set(r.path.toLowerCase(), r)
    return { folders: f, repos: [...seen.values()].sort((a, b) => b.usedAt - a.usedAt) }
  }

  /** Pone al día la copia: los repos elegidos y los de las carpetas abiertas en el Editor. */
  sync(): void {
    void this.list().then((l) => {
      const all = new Map([...l.repos.map((r) => r.path), ...this.strings(EXTRA_KEY).filter((p) => fs.existsSync(path.join(p, '.git')))].map((p) => [p.toLowerCase(), p]))
      return this.mirror.sync([...all.values()])
    }).catch(() => undefined)
  }
  remember(repos: LocalRepo[]): void {
    const had = this.strings(EXTRA_KEY), next = [...new Set([...repos.map((r) => r.path), ...had])].slice(0, 200)
    if (next.length !== had.length) this.settings.set(EXTRA_KEY, JSON.stringify(next))
  }

  private grep(repo: LocalRepo, sub: string, q: RepoQuery, re: RegExp, ref: string | null, job: Job, o: SearchOptions): Promise<Found> {
    return new Promise((resolve) => {
      const hits: RepoHit[] = []
      let rest = '', err = '', limited = false
      const p = spawn('git', grepArgs(q, ref ?? undefined, sub), { cwd: ref ? this.mirror.dir : repo.path, windowsHide: true, env: GIT_ENV })
      job.procs.add(p)
      // Que no le saque aire a lo que se esté usando.
      try { if (p.pid) os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* ya terminó */ }
      const timer = setTimeout(() => { err = 'tardó demasiado'; p.kill() }, REPO_TIMEOUT_MS)
      const end = (error: string | null): void => { clearTimeout(timer); job.procs.delete(p); resolve({ hits, limited, error }) }
      p.stdin.end()
      p.stdout.setEncoding('latin1')
      p.stdout.on('data', (chunk: string) => {
        if (limited) return
        const lines = (rest + chunk).split('\n')
        rest = lines.pop()!
        for (const l of lines) {
          const h = parseLine(l, re)
          if (h && !(o.folder && skipped(h.path))) hits.push(h)
          if (hits.length >= o.perRepo) { limited = true; p.kill(); return }
        }
      })
      p.stderr.on('data', (d: Buffer) => { if (err.length < 300) err += d.toString() })
      p.on('error', (e: NodeJS.ErrnoException) => end(e.code === 'ENOENT' ? 'Falta instalar git en esta PC' : e.message))
      // 1 = no encontró nada; un repo recién creado, sin commits, tampoco es un error.
      p.on('close', (code) => end(limited || code === 0 || code === 1 || /unable to resolve revision|ambiguous argument|bad revision/i.test(err) ? null : err.trim().split('\n')[0] || 'no se pudo leer'))
    })
  }

  private disk(repo: LocalRepo, folder: boolean): Promise<string[]> {
    const key = `${folder}|${repo.path.toLowerCase()}`, had = this.disks.get(key)
    if (had && Date.now() - had.at < DISK_TTL_MS) return had.files
    const files = dirtyFiles(repo.path, folder)
    this.disks.set(key, { at: Date.now(), files })
    return files
  }
  /** Setto acaba de escribir en el disco: lo que se sabía de los cambios ya no vale. */
  changed(): void { this.disks.clear() }

  /** Archivos de texto que git toma por binarios. Se averigua una vez por versión y se guarda. */
  private async unread(repo: LocalRepo, ref: string | null): Promise<string[]> {
    const file = `${this.mirror.dir}.json`, key = repo.path.toLowerCase()
    this.blind ??= await fs.promises.readFile(file, 'utf8').then((t) => JSON.parse(t) as Record<string, { sha: string; files: string[] }>, () => ({}))
    const sha = await headOf(repo.path), had = this.blind[key]
    if (!sha || had?.sha === sha) return had?.files ?? []
    const l = await names(ref ? this.mirror.dir : repo.path, ['-c', 'core.quotepath=off', 'grep', '-I', '-L', '-z', '-e', '', ref ?? 'HEAD', '--', ...pathspecs(TEXT_EXT.join(' '))])
    const files = l.map((f) => f.replace(/^(?:HEAD|refs\/repos\/\w+):/, ''))
    this.blind[key] = { sha, files }
    await fs.promises.writeFile(file, JSON.stringify(this.blind)).catch(() => undefined)
    return files
  }

  async search(where: { repo: LocalRepo; sub: string }[], q: RepoQuery, re: RegExp, job: Job, o: SearchOptions): Promise<RepoSummary> {
    const refs = new Map(await Promise.all(where.map(async (w) => [w, await this.mirror.fresh(w.repo.path)] as const)))
    // Primero los que ya están en la copia: contestan al instante.
    const todo = [...where].sort((a, b) => Number(!refs.get(a)) - Number(!refs.get(b)))
    const sum: RepoSummary = { repos: todo.length, hits: 0, limited: false, failed: [], stopped: false }
    const got = new Map<{ repo: LocalRepo; sub: string }, Found>()
    this.mirror.pause(++this.busy > 0)
    try {
      await inTurns(todo, WORKERS, async (w) => {
        const found = await this.grep(w.repo, w.sub, q, re, refs.get(w) ?? null, job, o)
        if (!job.alive) return
        got.set(w, found)
        sum.hits += found.hits.length
        if (found.error) sum.failed.push({ repo: w.repo.name, error: found.error })
        o.onFound(w.repo, found, false)
        if (sum.hits >= o.max) sum.limited = true
      }, () => job.alive && !sum.limited)
      // Lo que está sin confirmar manda sobre lo de git.
      const wanted = fileFilter(q.files ?? '')
      await inTurns([...got], WORKERS, async ([w, found]) => {
        const dirty = new Set(await this.disk(w.repo, !!o.folder)), blind = (await this.unread(w.repo, refs.get(w) ?? null)).filter((f) => !dirty.has(f))
        const kept = found.hits.filter((h) => !dirty.has(h.path)), extra: RepoHit[] = [], base = w.sub ? `${w.sub.toLowerCase()}/` : ''
        for (const f of [...dirty, ...blind]) {
          if (!job.alive) return
          const inner = f.slice(base.length)
          if (!f.toLowerCase().startsWith(base) || !wanted(inner) || (o.folder && skipped(f))) continue
          const text = await readText(path.join(w.repo.path, f)).catch(() => null)
          if (text !== null) extra.push(...searchText(text, f, re, dirty.has(f)).slice(0, o.perRepo))
        }
        if (!job.alive || (kept.length === found.hits.length && !extra.length)) return
        sum.hits += kept.length + extra.length - found.hits.length
        o.onFound(w.repo, { ...found, hits: [...extra, ...kept] }, true)
      }, () => job.alive)
    } finally { this.mirror.pause(--this.busy > 0) }
    sum.stopped = !job.alive
    if (job.alive) this.sync()
    return sum
  }
}

let shared: RepoEngine | null = null
export const repoEngine = (settings: SettingsService, userData: string): RepoEngine => (shared ??= new RepoEngine(settings, path.join(userData, 'repo-mirror.git')))
