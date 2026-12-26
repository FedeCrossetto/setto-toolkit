import fs from 'fs'
import path from 'path'
import { names, repoOf } from '../repo-search/engine'

/** Operaciones del árbol de archivos (v2). Nunca pisan algo que ya existe. */
const inside = (dir: string, p: string): boolean => { const r = path.relative(dir, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)) }

/** Cambiar el nombre o mover de carpeta. */
export async function moveItem(from: string, to: string): Promise<void> {
  // En Windows «Uno.cs» y «uno.cs» son el mismo archivo: ese cambio sí se puede.
  const same = from.toLowerCase() === to.toLowerCase()
  if (!same && fs.existsSync(to)) throw new Error(`Ya existe «${path.basename(to)}» en esa carpeta`)
  if (!same && inside(from, to)) throw new Error('No se puede mover una carpeta adentro de sí misma')
  try { await fs.promises.rename(from, to) } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'EXDEV') throw new Error('Está en otro disco: copialo y después borrá el original')
    if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') throw new Error(`Otro programa está usando «${path.basename(from)}», o no tenés permiso`)
    if (code === 'ENOENT') throw new Error(`«${path.basename(from)}» ya no está en el disco`)
    throw e
  }
}

/** Un nombre libre en la carpeta: `uno - copia.cs`, `uno - copia 2.cs`… */
export function freeName(dir: string, name: string): string {
  if (!fs.existsSync(path.join(dir, name))) return name
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length)
  for (let n = 1; ; n++) { const x = `${base} - copia${n > 1 ? ` ${n}` : ''}${ext}`; if (!fs.existsSync(path.join(dir, x))) return x }
}

/** Copia un archivo o una carpeta adentro de `dir` y devuelve dónde quedó. */
export async function copyItem(from: string, dir: string): Promise<string> {
  if (fs.statSync(from).isDirectory() && inside(from, dir)) throw new Error('No se puede copiar una carpeta adentro de sí misma')
  const to = path.join(dir, freeName(dir, path.basename(from)))
  await fs.promises.cp(from, to, { recursive: true, force: false, errorOnExist: true })
  return to
}

export type GitMark = 'M' | 'A' | 'D'
const MAX_REPOS = 12
/** Qué cambió en los repos de esas carpetas. Una carpeta nueva entera viene como un solo renglón. */
export async function gitMarks(dirs: string[]): Promise<Record<string, GitMark>> {
  const repos = new Map<string, string>()
  for (const d of dirs) { const r = repoOf(d)?.repo.path; if (r && repos.size < MAX_REPOS) repos.set(r.toLowerCase(), r) }
  const out: Record<string, GitMark> = {}
  await Promise.all([...repos.values()].map(async (r) => {
    for (const l of await names(r, ['status', '--porcelain', '--no-renames', '-z'])) {
      const xy = l.slice(0, 2)
      out[path.join(r, l.slice(3)).replace(/[\\/]$/, '').toLowerCase()] = xy.includes('D') ? 'D' : /[?A]/.test(xy) ? 'A' : 'M'
    }
  }))
  return out
}
