import { matchSnippets } from '../../src/plugins/snippets/search'
import { initialValues, parseVariables, renderTemplate, stripDataUrls } from '../../src/plugins/snippets/template'
import type { Snippet, SnippetCollection } from '../../src/plugins/snippets/types'
import { call } from './ipc'

/**
 * Textos guardados: los «snippets» del motor. Pueden llevar datos a completar (`{{nombre}}`),
 * que se piden al copiar o pegar y se recuerdan para la próxima.
 */
export interface Saved { snippets: Snippet[]; collections: SnippetCollection[] }

export const loadSaved = (): Promise<Saved> => call<Saved>('snippets:load')
export const markUsed = (id: string): void => { call('snippets:mark-used', id).catch(() => undefined) }

/** El texto sin las imágenes que la clásica dejaba incrustadas. */
export const textOf = (s: Snippet): string => stripDataUrls(s.content)
export const titleOf = (s: Snippet): string => s.title.trim() || oneLine(textOf(s), 50) || 'Sin nombre'
export const oneLine = (s: string, max = 200): string => s.slice(0, max * 2).replace(/\s+/g, ' ').trim().slice(0, max)

/** Sin búsqueda: los fijados, después lo último que se usó y el resto por nombre. */
export function listSaved(all: Snippet[], query: string): Snippet[] {
  if (query.trim()) return matchSnippets(all, query.trim(), 200).map((r) => r.snippet)
  return [...all].sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || titleOf(a).localeCompare(titleOf(b), 'es'))
}

// ── Datos a completar (misma clave que la clásica) ───────────────────────────

const KEY = 'snippets.vars.'
export const askFor = (s: Snippet): ReturnType<typeof parseVariables> => parseVariables(textOf(s))
export function lastValues(s: Snippet): Record<string, string> {
  let before: Record<string, string> = {}
  try { before = (JSON.parse(localStorage.getItem(KEY + s.id) ?? '{}') as Record<string, string> | null) ?? {} } catch { /* dañado: se empieza de nuevo */ }
  return initialValues(askFor(s), before)
}
export function fill(s: Snippet, values: Record<string, string>): string {
  try { localStorage.setItem(KEY + s.id, JSON.stringify(values)) } catch { /* sin lugar: no se recuerda */ }
  return renderTemplate(textOf(s), values)
}
