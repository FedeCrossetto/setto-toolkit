import { diffArrays, diffWordsWithSpace } from 'diff'

/** Tramo distinto: líneas [desde, hasta) de cada lado, contando desde 0. Un lado puede estar vacío. */
export interface Chunk { a: [number, number]; b: [number, number] }
export interface CompareOptions { ignoreSpace?: boolean; ignoreCase?: boolean }

const TIMEOUT_MS = 2500

export function diffChunks(a: readonly string[], b: readonly string[], o: CompareOptions = {}): Chunk[] {
  const norm = (s: string): string => { const t = o.ignoreSpace ? s.replace(/\s+/g, '') : s; return o.ignoreCase ? t.toLowerCase() : t }
  const na = a.map(norm), nb = b.map(norm)
  // Lo igual al principio y al final no se compara: en archivos grandes es casi todo.
  let start = 0
  while (start < na.length && start < nb.length && na[start] === nb[start]) start++
  let end = 0
  while (end < na.length - start && end < nb.length - start && na[na.length - 1 - end] === nb[nb.length - 1 - end]) end++
  const ma = na.slice(start, na.length - end), mb = nb.slice(start, nb.length - end)
  if (!ma.length && !mb.length) return []
  // `timeout` existe en jsdiff 5.2; los tipos instalados son anteriores.
  const parts = diffArrays(ma, mb, { timeout: TIMEOUT_MS } as object) as ReturnType<typeof diffArrays<string, string>> | undefined
  // Demasiado distintos para resolverlo a tiempo: un solo tramo.
  if (!parts) return [{ a: [start, start + ma.length], b: [start, start + mb.length] }]
  const out: Chunk[] = []
  let i = start, j = start, open = false
  for (const p of parts) {
    const n = p.value.length
    if (!p.added && !p.removed) { i += n; j += n; open = false; continue }
    if (!open) { out.push({ a: [i, i], b: [j, j] }); open = true }
    const c = out[out.length - 1]!
    if (p.removed) c.a[1] = i += n; else c.b[1] = j += n
  }
  return out
}

/** Partes que cambian dentro de dos líneas parecidas: rangos [desde, hasta) de cada una. */
export function diffInline(a: string, b: string): { a: [number, number][]; b: [number, number][] } {
  const out = { a: [] as [number, number][], b: [] as [number, number][] }
  let i = 0, j = 0
  for (const p of diffWordsWithSpace(a, b)) {
    const n = p.value.length
    if (p.removed) out.a.push([i, i + n])
    if (p.added) out.b.push([j, j + n])
    if (!p.added) i += n
    if (!p.removed) j += n
  }
  return out
}

interface Lines { lines: number; length: number; line: (n: number) => { from: number; to: number }; sliceString: (from: number, to?: number) => string }

/** Cambio que deja `to[t]` igual que `from[f]` (rangos de líneas como en `Chunk`). */
export function copyChunk(from: Lines, f: [number, number], to: Lines, t: [number, number]): { from: number; to: number; insert: string } {
  const text = f[0] < f[1] ? from.sliceString(from.line(f[0] + 1).from, from.line(f[1]).to) : null
  if (t[0] < t[1]) {
    if (text !== null) return { from: to.line(t[0] + 1).from, to: to.line(t[1]).to, insert: text }
    if (t[1] < to.lines) return { from: to.line(t[0] + 1).from, to: to.line(t[1] + 1).from, insert: '' }
    return { from: t[0] > 0 ? to.line(t[0]).to : 0, to: to.length, insert: '' }
  }
  if (t[0] < to.lines) { const at = to.line(t[0] + 1).from; return { from: at, to: at, insert: `${text ?? ''}\n` } }
  return { from: to.length, to: to.length, insert: `\n${text ?? ''}` }
}
