import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, Check, Code2, Copy, Database, Star, SquareTerminal } from 'lucide-react'
import { isSensitive, redactSecrets } from '../core/clip-utils'
import './library.css'
import { SPACE_KEY, type Spaces } from '../core/workspaces'
import { normalize } from '../core/search'
import { hasVariables, stripDataUrls } from '../plugins/snippets/template'
import type { Snippet } from '../plugins/snippets/types'
import type { QueryFavorite } from '../plugins/sql-runner/types'

function currentSpace() {
  try {
    const data = JSON.parse(localStorage.getItem(SPACE_KEY) ?? 'null') as Spaces
    return data?.items[data.current]
  } catch { return undefined }
}

export function useDockSpace() {
  const [space, setSpace] = useState(currentSpace)
  useEffect(() => {
    const sync = (event: StorageEvent): void => {
      if (event.key === SPACE_KEY) setSpace(currentSpace())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  return space
}

export interface LibraryEntry {
  key: string
  title: string
  body: string
  meta: string
  action: string
  open: () => void
  view: () => void
  language: string
}

export function libraryEntries(snippets: Snippet[], queries: QueryFavorite[],
  open: (target: { pluginId: string; action?: string; payload?: unknown }) => void,
  copy: (text: string, key: string) => void): LibraryEntry[] {
  return [
    ...queries.map(f => {
      const view = (): void => open({ pluginId: 'sql-runner', action: 'open-sql', payload: { title: f.title, sql: f.sql, profileId: f.profileId, database: f.database } })
      return { key: 'q:' + f.id, title: f.title, body: f.sql, meta: 'SQL · ' + (f.database || 'Consulta favorita'),
        language: 'sql', action: 'Abrir en SQL', open: view, view }
    }),
    ...snippets.map(s => {
      const body = stripDataUrls(s.content)
      const view = (): void => open({ pluginId: 'snippets', action: 'open', payload: s.id })
      const needsEditor = !body.trim() || hasVariables(body)
      return {
        key: 's:' + s.id, title: s.title || 'Sin título', body, meta: [s.language, ...s.tags].join(' · '),
        language: s.language, view, action: needsEditor ? 'Abrir snippet' : 'Copiar',
        open: needsEditor ? view : () => copy(body, 's:' + s.id),
      }
    }),
  ]
}

export type Scope = 'Todo' | 'SQL' | 'Snippets' | 'Favoritos'
export function filterEntries(entries: LibraryEntry[], scope: Scope, query: string, pins: string[]): LibraryEntry[] {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean)
  return entries.filter(e => {
    if ((scope === 'SQL' && !e.key.startsWith('q:')) || (scope === 'Snippets' && !e.key.startsWith('s:'))) return false
    if ((scope === 'Favoritos' || (scope === 'Todo' && !words.length)) && !pins.includes(e.key)) return false
    if (!words.length) return true
    const text = normalize(e.title + ' ' + e.meta + ' ' + e.body)
    return words.every(w => text.includes(w))
  }).sort((a,b) => Number(pins.includes(b.key)) - Number(pins.includes(a.key)))
}

export function LibraryRow({ entry, pinned, toggle, selected, done, select, index }: {
  entry: LibraryEntry; pinned: boolean; toggle: () => void; selected: boolean; done: boolean; select: () => void; index: number
}): JSX.Element {
  const Icon = entry.language === 'sql' ? Database : /bash|shell|powershell/.test(entry.language) ? SquareTerminal : Code2
  const label = (pinned ? 'Desfijar ' : 'Fijar ') + entry.title
  return <div data-idx={index} data-current={selected} className="library-row flex items-center gap-1 rounded-xl px-2"
    onMouseEnter={select} onFocus={select}>
    <button className="flex flex-1 items-center gap-2 min-w-0 py-2 text-left" onClick={entry.open}>
      <span className="library-symbol" data-lang={entry.language}><Icon size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold">{entry.title}</span>
        <span className="block truncate t-caption text-on-surface-variant">{entry.meta}</span>
      </span>
      <span className="sr-only">{entry.action}</span>
      {done ? <Check size={15} className="text-success" /> : selected && (entry.action === 'Copiar' ? <Copy size={14} /> : <ArrowUpRight size={14} />)}
    </button>
    <button className="ui-btn ui-btn-ghost ui-btn-icon" aria-label={label} title={label} aria-pressed={pinned} onClick={toggle}>
      <Star size={15} weight={pinned ? 'fill' : 'regular'} className={pinned ? 'text-warning' : ''} />
    </button>
  </div>
}

export function LibraryPreview({ entry, done }: { entry: LibraryEntry; done: boolean }): JSX.Element {
  const code = useMemo(() => isSensitive(entry.body) ? 'Vista previa oculta' :
    redactSecrets(entry.body.slice(0, 4000)) + (entry.body.length > 4000 ? '\n…' : ''), [entry.body])
  return <section className="library-preview" aria-label="Vista previa">
    <div className="flex items-center gap-2">
      <strong className="truncate flex-1 text-[13px]">{entry.title}</strong>
      <span className="library-lang">{entry.language}</span>
    </div>
    <pre key={entry.key} className="flex-1 overflow-auto font-mono select-text">{code || 'Abrí el snippet para ver su contenido.'}</pre>
    <div className="flex gap-2 items-center">
      <button className="ui-btn ui-btn-sm ui-btn-primary" onClick={entry.open}>
        {entry.action === 'Copiar' ? <Copy size={14} /> : <ArrowUpRight size={14} />}
        {done ? 'Copiado' : entry.action}
      </button>
      {entry.action === 'Copiar' && <button className="ui-btn ui-btn-sm ui-btn-ghost" onClick={entry.view}>Abrir en Setto <ArrowUpRight size={13} /></button>}
    </div>
  </section>
}
