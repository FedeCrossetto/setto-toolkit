import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import type { IpcMain } from 'electron'
import type { FileTreeNode, FindResult } from '../../../src/plugins/file-editor/types'
import { registerHandler } from '../../core/ipc-handler'
import { decodeBytes, decodeFile, detectEncoding, looksBinary } from './encoding'
import { validatePath } from './path-guard'
import { buildMatcher, type MatchOptions } from './replace'

/**
 * Carpetas grandes sin trabar la app (editor de la v2): el árbol se lee de a un nivel y
 * los recorridos son asíncronos. Una búsqueda nueva cancela la anterior.
 */
const SKIP_DIRS = new Set(['node_modules', '.git', '.vs', '__pycache__', '.next', 'dist', 'build', 'bin', 'obj', 'packages', '.cache', 'coverage'])
const MAX_ENTRIES = 3000
const MAX_FILES = 30_000
const MAX_RESULTS = 1000
const MAX_FILE_SIZE = 5 * 1024 * 1024
const MAX_LINE = 5000

/** Archivos de `dir`, de a uno, salteando dependencias y compilados. */
export async function* walk(dir: string, alive: () => boolean = () => true): AsyncGenerator<string> {
  const queue = [dir]
  while (queue.length && alive()) {
    const d = queue.shift()!
    let entries: fs.Dirent[]
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) queue.push(path.join(d, e.name)) }
      else if (e.isFile()) yield path.join(d, e.name)
    }
  }
}

export async function listDir(dir: string): Promise<FileTreeNode[]> {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true })
  return entries.filter((e) => e.name !== '.git')
    .map((e) => ({ name: e.name, path: path.join(dir, e.name), isDir: e.isDirectory() }))
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true }))
    .slice(0, MAX_ENTRIES)
}

export async function searchDir(dir: string, re: RegExp, alive: () => boolean): Promise<{ results: FindResult[]; limited: boolean }> {
  const results: FindResult[] = []
  for await (const file of walk(dir, alive)) {
    try {
      if ((await fs.promises.stat(file)).size > MAX_FILE_SIZE) continue
      const bytes = await fs.promises.readFile(file)
      const enc = detectEncoding(bytes)
      if (looksBinary(bytes, enc)) continue
      const lines = decodeBytes(bytes, enc).split(/\r?\n|\r/)
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!.slice(0, MAX_LINE)
        re.lastIndex = 0
        const m = re.exec(line)
        if (!m) continue
        // Recorte alrededor de lo encontrado: en una línea larga igual se ve.
        const from = Math.max(0, m.index - 40)
        results.push({ path: file, name: path.basename(file), lineNumber: i + 1, lineText: (from ? '…' : '') + line.slice(from, from + 220).trim() })
        if (results.length >= MAX_RESULTS) return { results, limited: true }
      }
    } catch { /* ilegible: se saltea */ }
  }
  return { results, limited: false }
}

function gitShow(file: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile('git', ['show', `HEAD:./${path.basename(file)}`], { cwd: path.dirname(file), encoding: 'buffer', maxBuffer: 50 * 1024 * 1024, windowsHide: true },
      (err, out) => (err ? reject(new Error('Este archivo no tiene una versión confirmada en git')) : resolve(out)))
  })
}

export function registerWorkspace(ipcMain: IpcMain): void {
  let search = 0
  registerHandler(ipcMain, 'editor:list-dir', (_e, dir: string) => listDir(validatePath(dir)))

  /** Todos los archivos de las carpetas abiertas, para Ctrl+P. */
  registerHandler(ipcMain, 'editor:list-files', async (_e, dirs: string[]): Promise<string[]> => {
    const out: string[] = []
    const until = Date.now() + 8000
    for (const d of Array.isArray(dirs) ? dirs.slice(0, 20) : []) {
      for await (const f of walk(validatePath(d), () => Date.now() < until)) { out.push(f); if (out.length >= MAX_FILES) return out }
    }
    return out
  })

  registerHandler(ipcMain, 'editor:search', async (_e, req: { dirs: string[]; query: string; useRegex: boolean } & MatchOptions): Promise<{ results: FindResult[]; limited: boolean; stale: boolean }> => {
    const id = ++search
    const re = buildMatcher(req?.query, !!req?.useRegex, req)
    const results: FindResult[] = []
    let limited = false
    for (const d of Array.isArray(req.dirs) ? req.dirs.slice(0, 20) : []) {
      const r = await searchDir(validatePath(d), re, () => id === search)
      results.push(...r.results)
      limited ||= r.limited
    }
    return { results: results.slice(0, MAX_RESULTS), limited, stale: id !== search }
  })

  /** El archivo como está en el último commit. */
  registerHandler(ipcMain, 'editor:git-head', async (_e, file: string): Promise<string> => decodeFile(await gitShow(validatePath(file)), 'crlf').content)
}
