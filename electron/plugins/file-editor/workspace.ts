import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import type { IpcMain } from 'electron'
import type { FileTreeNode, FindFound, FindRequest, FindResult, FindSummary } from '../../../src/plugins/file-editor/types'
import { registerHandler } from '../../core/ipc-handler'
import { fileFilter, findRepos, inTurns, Job, names, repoOf, searchText, readText, untracked, walk, type RepoEngine } from '../repo-search/engine'
import { decodeFile } from './encoding'
import { validatePath } from './path-guard'
import { buildMatcher } from './replace'

/**
 * Carpetas grandes sin trabar la app (editor de la v2): el árbol se lee de a un nivel y
 * los recorridos son asíncronos. Los repos de git se buscan con el motor de Repositorios, que no abre
 * archivo por archivo; el resto de las carpetas se lee del disco. Una búsqueda nueva cancela la anterior.
 */
const MAX_ENTRIES = 3000
const MAX_FILES = 150_000
const MAX_RESULTS = 1000
const READERS = 8

export async function listDir(dir: string): Promise<FileTreeNode[]> {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true })
  return entries.filter((e) => e.name !== '.git')
    .map((e) => ({ name: e.name, path: path.join(dir, e.name), isDir: e.isDirectory() }))
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true }))
    .slice(0, MAX_ENTRIES)
}

/** Lee los archivos de una carpeta, varios a la vez. `skip`: carpetas que se buscan por otro lado. */
export async function searchDir(dir: string, re: RegExp, alive: () => boolean, o: { skip?: Set<string>; files?: string; onFound?: (l: FindResult[]) => void } = {}): Promise<{ results: FindResult[]; limited: boolean }> {
  const results: FindResult[] = [], wanted = fileFilter(o.files ?? '')
  const files = walk(dir, alive, o.skip)
  await Promise.all(Array.from({ length: READERS }, async () => {
    for (let f = await files.next(); !f.done && alive() && results.length < MAX_RESULTS; f = await files.next()) {
      if (!wanted(path.relative(dir, f.value).replaceAll('\\', '/'))) continue
      const text = await readText(f.value).catch(() => null)
      if (text === null || !alive()) continue
      const hits = searchText(text, f.value, re).map((h) => ({ path: h.path, name: path.basename(h.path), lineNumber: h.line, lineText: h.text }))
      if (hits.length) { results.push(...hits); o.onFound?.(results) }
    }
  }))
  return { results: results.slice(0, MAX_RESULTS), limited: results.length >= MAX_RESULTS }
}

/** Sin las que ya están adentro de otra. */
function topDirs(dirs: unknown): string[] {
  const l = [...new Set((Array.isArray(dirs) ? dirs.slice(0, 20) : []).map((d) => validatePath(d)))]
  return l.filter((d) => !l.some((x) => x !== d && d.toLowerCase().startsWith(x.toLowerCase().replace(/\\?$/, '\\'))))
}
/** Las carpetas repartidas: lo que está en repos de git, y lo que hay que leer del disco. */
async function split(dirs: unknown): Promise<{ repos: { repo: { name: string; path: string; usedAt: number }; sub: string }[]; loose: string[]; skip: Set<string> }> {
  const repos: { repo: { name: string; path: string; usedAt: number }; sub: string }[] = [], loose: string[] = []
  for (const d of topDirs(dirs)) {
    const inside = repoOf(d)
    if (inside) { repos.push(inside); continue }
    loose.push(d)
    repos.push(...(await findRepos(d)).map((repo) => ({ repo, sub: '' })))
  }
  repos.sort((a, b) => b.repo.usedAt - a.repo.usedAt)
  return { repos, loose, skip: new Set(repos.map((r) => r.repo.path.toLowerCase())) }
}

function gitShow(file: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile('git', ['show', `HEAD:./${path.basename(file)}`], { cwd: path.dirname(file), encoding: 'buffer', maxBuffer: 50 * 1024 * 1024, windowsHide: true },
      (err, out) => (err ? reject(new Error('Este archivo no tiene una versión confirmada en git')) : resolve(out)))
  })
}

export function registerWorkspace(ipcMain: IpcMain, engine: RepoEngine): void {
  let job = new Job()
  registerHandler(ipcMain, 'editor:list-dir', (_e, dir: string) => listDir(validatePath(dir)))

  /** Todos los archivos de las carpetas abiertas, para Ctrl+P. */
  registerHandler(ipcMain, 'editor:list-files', async (_e, dirs: string[]): Promise<string[]> => {
    const out: string[] = [], { repos, loose, skip } = await split(dirs), until = Date.now() + 8000
    await inTurns(repos, 6, async ({ repo, sub }) => {
      const base = sub ? `${sub.toLowerCase()}/` : ''
      for (const f of [...await names(repo.path, ['ls-files', '-z']), ...await untracked(repo.path, true)]) if (!base || f.toLowerCase().startsWith(base)) out.push(path.join(repo.path, f))
    }, () => out.length < MAX_FILES)
    for (const d of loose) for await (const f of walk(d, () => Date.now() < until && out.length < MAX_FILES, skip)) out.push(f)
    return [...new Set(out)].slice(0, MAX_FILES)
  })

  registerHandler(ipcMain, 'editor:search-cancel', () => job.cancel())
  /** Los resultados se mandan a medida que aparecen (`editor:found`), agrupados por `key`: lo nuevo reemplaza a lo anterior de esa clave. */
  registerHandler(ipcMain, 'editor:search', async (e, id: number, req: FindRequest): Promise<FindSummary> => {
    job.cancel()
    const mine = (job = new Job())
    const re = buildMatcher(req?.query, !!req?.useRegex, req)
    if (/[\r\n\0]/.test(req.query)) throw new Error('Buscá un texto de una sola línea')
    const { repos, loose, skip } = await split(req.dirs)
    const send = (key: string, results: FindResult[]): void => { if (mine.alive && !e.sender.isDestroyed()) e.sender.send('editor:found', { id, key, results } satisfies FindFound) }
    if (repos.length) engine.remember(repos.map((r) => r.repo))
    const [git, ...disk] = await Promise.all([
      repos.length ? engine.search(repos, req, re, mine, {
        perRepo: MAX_RESULTS, max: MAX_RESULTS, folder: true,
        onFound: (repo, f) => send(repo.path, f.hits.map((h) => { const p = path.join(repo.path, h.path); return { path: p, name: path.basename(p), lineNumber: h.line, lineText: h.text } })),
      }) : null,
      ...loose.map((d) => {
        let last = 0
        return searchDir(d, re, () => mine.alive, { skip, files: req.files, onFound: (l) => { if (Date.now() - last > 250) { last = Date.now(); send(d, l) } } }).then((r) => { send(d, r.results); return r })
      }),
    ])
    return { limited: !!git?.limited || disk.some((r) => r.limited), stale: !mine.alive, failed: git?.failed.map((f) => f.repo) ?? [] }
  })

  /** El archivo como está en el último commit. */
  registerHandler(ipcMain, 'editor:git-head', async (_e, file: string): Promise<string> => decodeFile(await gitShow(validatePath(file)), 'crlf').content)
}
