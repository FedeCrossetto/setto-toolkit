import type { RepoHit } from '../../../src/plugins/repo-search/local-types'

/** La misma búsqueda que hace git, para marcar lo encontrado. null si la expresión no vale acá. */
export function toRegex(q: string, o: { matchCase: boolean; wholeWord: boolean; useRegex: boolean }): RegExp | null {
  if (!q) return null
  const s = o.useRegex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  try { return new RegExp(o.wholeWord ? `(?<!\\w)(?:${s})(?!\\w)` : s, o.matchCase ? '' : 'i') } catch { return null }
}

/** La línea del archivo en disco que tiene ese texto, la más cercana a la de git. */
export function nearestLine(text: string, h: RepoHit): number {
  const want = h.text.replace(/^…/, '').trim(), lines = text.split(/\r\n|\n|\r/)
  if (!want) return h.line
  for (let d = 0; d < lines.length; d++) {
    if (lines[h.line - 1 - d]?.includes(want)) return h.line - d
    if (lines[h.line - 1 + d]?.includes(want)) return h.line + d
  }
  return h.line
}
