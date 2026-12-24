import path from 'path'
import type { IpcMain } from 'electron'
import { registerHandler } from '../../core/ipc-handler'
import { decodeFile, looksBinary } from '../file-editor/encoding'
import { validatePath } from '../file-editor/path-guard'
import { buildMatcher } from '../file-editor/replace'
import { around, git, Job, readText, type RepoEngine } from './engine'
import type { RepoContext, RepoFound, RepoHit, RepoQuery, RepoSummary } from '../../../src/plugins/repo-search/local-types'

/** Sección Repositorios (v2): el motor está en engine.ts. */
export function registerLocalRepos(ipcMain: IpcMain, engine: RepoEngine): void {
  let job = new Job()

  registerHandler(ipcMain, 'repos:list', async (e) => {
    engine.viewer = e.sender
    const l = await engine.list()
    engine.sync()
    return l
  })
  /** Unas líneas alrededor de un resultado, sin abrir el archivo. */
  registerHandler(ipcMain, 'repos:context', async (_e, dir: string, h: RepoHit): Promise<RepoContext> => {
    const repo = (await engine.list()).repos.find((r) => r.path === dir)
    const file = path.resolve(dir, String(h?.path)), line = Number(h?.line)
    if (!repo || !file.startsWith(repo.path + path.sep) || !Number.isInteger(line)) throw new Error('Resultado no válido')
    const ref = h.dirty ? null : await engine.mirror.fresh(repo.path)
    const bytes = h.dirty ? null : await git(ref ? engine.mirror.dir : repo.path, ['show', `${ref ?? 'HEAD'}:${h.path}`])
    const text = bytes ? (looksBinary(bytes) ? null : decodeFile(bytes, 'crlf').content) : await readText(file)
    if (text === null) throw new Error('No se pudo leer el archivo')
    return around(text, line)
  })
  registerHandler(ipcMain, 'repos:set-folders', async (e, dirs: string[]) => {
    engine.viewer = e.sender
    if (!Array.isArray(dirs)) throw new Error('Carpetas no válidas')
    engine.setFolders([...new Set(dirs.slice(0, 20).map((d) => validatePath(d)))])
    const l = await engine.list()
    engine.sync()
    return l
  })
  registerHandler(ipcMain, 'repos:cancel', () => job.cancel())
  registerHandler(ipcMain, 'repos:search', async (e, id: number, q: RepoQuery): Promise<RepoSummary> => {
    job.cancel()
    const mine = (job = new Job())
    if (typeof q?.query !== 'string' || q.query.trim().length < 2 || q.query.length > 500 || /[\r\n\0]/.test(q.query)) throw new Error('Escribí al menos 2 letras, en una sola línea')
    const re = buildMatcher(q.query, !!q.useRegex, q)
    const where = (await engine.list()).repos.map((repo) => ({ repo, sub: '' }))
    return engine.search(where, q, re, mine, {
      perRepo: 200, max: 3000,
      onFound: (repo, f, again) => { if (!e.sender.isDestroyed()) e.sender.send('repos:found', { id, repo, ...f, ...(again ? { again } : {}) } satisfies RepoFound) },
    })
  })
}
