import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowsLeftRight, BookmarkSimple, ClipboardText, Database, File, Image, Lock, MagnifyingGlass, Moon, Notebook, Plus, Sun, TerminalWindow, User, Wallet, type Icon, GitBranch } from '@phosphor-icons/react'
import { filterCredentials, loadCredentials, rankCredentials } from '../../src/plugins/credentials/data'
import type { Credential } from '../../src/plugins/credentials/types'
import type { ClipSearchItem, ClipSearchResult } from '../../src/plugins/captures/clip-search'
import type { RecentFile } from '../../src/plugins/file-editor/types'
import type { NoteMeta } from '../../src/plugins/notes/types'
import type { QueryFavorite, QueryTabsState } from '../../src/plugins/sql-runner/types'
import { rank, type Used } from '../../src/plugins/terminal/memory'
import type { GastosCacheState, Servicio } from '../../src/plugins/gastos/types'
import type { Snippet } from '../../src/plugins/snippets/types'
import { call } from '../lib/ipc'
import { useDebounced } from '../lib/hooks'
import { ago } from '../lib/format'
import { go } from '../lib/nav'
import { isDark, toggleDark } from '../lib/look'
import { askFor, listSaved, loadSaved, markUsed, oneLine, textOf, titleOf } from '../lib/saved'
import { usePop } from '../lib/sound'
import { copySecret } from '../modules/passwords/copy'
import { cx } from '../ui'
import { toast, toastError } from '../ui/toast'
import { MODULES } from './modules'

/** Se leen del guardado para no cargar la terminal sólo por buscar. */
function terminalFolders(): Used[] {
  try { return rank((JSON.parse(localStorage.getItem('setto2:terminal') ?? '{}') as { folders?: Used[] }).folders ?? [], Date.now()) } catch { return [] }
}

interface Item { id: string; group: string; label: string; detail?: string; hint?: string; icon: Icon; run: () => void }

export function Palette({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element {
  return createPortal(<AnimatePresence>{open && <Panel key="p" onClose={onClose} />}</AnimatePresence>, document.body)
}

function Panel({ onClose }: { onClose: () => void }): JSX.Element {
  usePop()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [creds, setCreds] = useState<Credential[]>([])
  const [queries, setQueries] = useState<QueryFavorite[]>([])
  const [notes, setNotes] = useState<NoteMeta[]>([])
  const [noteHits, setNoteHits] = useState<string[]>([])
  const [files, setFiles] = useState<RecentFile[]>([])
  const [services, setServices] = useState<Servicio[]>([])
  const [saved, setSaved] = useState<Snippet[]>([])
  const [dirs] = useState(terminalFolders)
  const [clips, setClips] = useState<ClipSearchItem[]>([])
  const listRef = useRef<HTMLDivElement>(null)
  const term = useDebounced(q.trim(), 120)

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    loadCredentials().then(setCreds, () => undefined)
    loadSaved().then((d) => setSaved(d.snippets), () => undefined)
    call<RecentFile[]>('editor:recent-get').then(setFiles, () => undefined)
    call<GastosCacheState>('gastos:cache-get').then((c) => setServices((c.data?.servicios ?? []).filter((x) => x.activo)), () => undefined)
    call<NoteMeta[]>('notes:list').then(setNotes, () => undefined)
    Promise.all([call<QueryFavorite[]>('sql:favs-get'), call<QueryTabsState | null>('sql:tabs-get')])
      .then(([f, t]) => setQueries([...f, ...(t?.tabs ?? []).filter((x) => x.sql.trim()).map((x) => ({ ...x, createdAt: x.updatedAt }))]), () => undefined)
    return () => before?.focus?.()
  }, [])
  useEffect(() => {
    if (term.length < 2) { setClips([]); setNoteHits([]); return }
    let alive = true
    call<ClipSearchResult>('clipboard:search', term, { limit: 6 }).then((r) => { if (alive) setClips(r.items) }, () => undefined)
    call<string[]>('notes:search', term).then((ids) => { if (alive) setNoteHits(ids) }, () => undefined)
    return () => { alive = false }
  }, [term])

  const items = useMemo<Item[]>(() => {
    const t = q.trim().toLowerCase()
    const hit = (s: string): boolean => !t || s.toLowerCase().includes(t)
    const out: Item[] = MODULES.filter((m) => hit(m.label)).map((m) => ({ id: m.id, group: 'Ir a', label: m.label, icon: m.icon, run: () => go(m.id) }))
    const actions: Item[] = [
      { id: 'a-file', group: 'Acciones', label: 'Abrir un archivo', icon: File, run: () => go('editor', 'quick') },
      { id: 'a-compare', group: 'Acciones', label: 'Comparar archivos', icon: ArrowsLeftRight, run: () => go('editor', 'compare') },
      { id: 'a-note', group: 'Acciones', label: 'Nueva nota', icon: Plus, run: () => go('notes', 'new') },
      { id: 'a-today', group: 'Acciones', label: 'Nota de hoy', icon: Notebook, run: () => go('notes', 'today') },
      { id: 'a-saved', group: 'Acciones', label: 'Guardar un texto', icon: BookmarkSimple, run: () => go('clipboard', 'saved-new') },
      { id: 'a-key', group: 'Acciones', label: 'Nueva clave', icon: Plus, run: () => go('passwords', 'new') },
      { id: 'a-sql', group: 'Acciones', label: 'Nueva consulta', icon: Plus, run: () => go('sql', 'open-sql', { sql: '' }) },
      { id: 'a-pay', group: 'Acciones', label: 'Cargar un pago', icon: Wallet, run: () => go('expenses', 'pay') },
      { id: 'a-expense', group: 'Acciones', label: 'Nuevo gasto suelto', icon: Plus, run: () => go('expenses', 'new') },
      { id: 'a-term', group: 'Acciones', label: 'Nueva consola', icon: TerminalWindow, run: () => go('terminal', 'new') },
      { id: 'a-theme', group: 'Acciones', label: isDark() ? 'Pasar a claro' : 'Pasar a oscuro', icon: isDark() ? Sun : Moon, run: toggleDark },
    ]
    if (!t) return [...out, ...actions]
    for (const { item: c } of rankCredentials(filterCredentials(creds, q), q, 5)) {
      if (c.hasPassword) out.push({ id: `p-${c.id}`, group: 'Claves', label: c.nombre, detail: c.usuario, hint: 'Copiar contraseña', icon: Lock, run: () => void copySecret(c, 'password') })
      else if (c.usuario) out.push({ id: `u-${c.id}`, group: 'Claves', label: c.nombre, detail: c.usuario, hint: 'Copiar usuario', icon: User, run: () => void copySecret(c, 'username') })
    }
    for (const s of listSaved(saved, q).slice(0, 5)) {
      out.push({
        id: `s-${s.id}`, group: 'Textos guardados', label: titleOf(s), detail: oneLine(textOf(s), 90), hint: 'Copiar', icon: BookmarkSimple,
        run: () => { if (askFor(s).length) go('clipboard', 'saved-copy', s.id); else navigator.clipboard.writeText(textOf(s)).then(() => { toast('Copiado'); markUsed(s.id) }, toastError) },
      })
    }
    for (const f of files.filter((x) => hit(x.name)).slice(0, 5)) {
      out.push({ id: `f-${f.path}`, group: 'Archivos', label: f.name, detail: f.path, icon: File, run: () => go('editor', 'open', f.path) })
    }
    for (const n of notes.filter((x) => noteHits.includes(x.id) || hit(x.title)).slice(0, 5)) {
      out.push({ id: `n-${n.id}`, group: 'Notas', label: n.title, detail: n.preview, icon: Notebook, run: () => go('notes', 'open', n.id) })
    }
    for (const x of services.filter((y) => hit(y.nombre)).slice(0, 4)) {
      out.push({ id: `g-${x.id}`, group: 'Gastos', label: x.nombre, detail: x.categoria, hint: 'Cargar pago', icon: Wallet, run: () => go('expenses', 'pay', x.id) })
    }
    for (const x of dirs.filter((y) => hit(y.text)).slice(0, 4)) {
      out.push({ id: `t-${x.text}`, group: 'Terminal', label: x.text.split(/[\\/]/).pop() || x.text, detail: x.text, hint: 'Abrir consola', icon: TerminalWindow, run: () => go('terminal', 'open-here', x.text) })
    }
    for (const f of queries.filter((x) => hit(`${x.title} ${x.sql}`)).slice(0, 5)) {
      out.push({ id: `q-${f.id}`, group: 'Consultas', label: f.title, detail: f.sql.replace(/\s+/g, ' ').slice(0, 90), icon: Database, run: () => go('sql', 'open-query', f) })
    }
    for (const c of clips) {
      const image = c.kind === 'capture'
      out.push({
        id: `c-${c.id}`, group: 'Portapapeles', label: c.snippet.replace(/\s+/g, ' ') || 'Captura', detail: ago(c.at), hint: image ? 'Ver' : 'Copiar', icon: image ? Image : ClipboardText,
        run: () => { if (image) go('clipboard', 'capture', c.id); else call('clipboard:copy', c.id).then(() => toast('Copiado'), toastError) },
      })
    }
    out.push(...actions.filter((a) => hit(a.label)))
    if (t.length > 2) out.push({ id: 'a-repos', group: 'Acciones', label: `Buscar «${q.trim()}» en los repos`, icon: GitBranch, run: () => go('repos', 'search', q.trim()) })
    return out
  }, [q, creds, saved, files, notes, noteHits, queries, services, clips])

  useEffect(() => setSel(0), [q])
  const current = Math.min(sel, items.length - 1)
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [current])
  const run = (it: Item | undefined): void => { if (it) { onClose(); it.run() } }

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-0 z-[70] flex justify-center items-start pt-[14vh] px-6 bg-(--scrim) backdrop-blur-[5px]">
      <motion.div role="dialog" aria-modal="true" aria-label="Buscar en Setto" initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.985 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="w-[600px] max-w-full p-1.5 rounded-[17px] bg-canvas border border-line shadow-modal">
        <div className="flex items-center gap-2.5 h-11 px-3">
          <MagnifyingGlass size={16} className="text-ink-3" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar claves, archivos, notas, consultas o copiados…" aria-label="Buscar"
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={items[current] ? `pal-${items[current].id}` : undefined}
            className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-ink-3"
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onClose() }
              else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) setSel((current + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length) }
              else if (e.key === 'Enter') { e.preventDefault(); run(items[current]) }
              else if (e.key === 'Tab') e.preventDefault()
            }} />
          <span className="kbd">Esc</span>
        </div>
        <div ref={listRef} id="palette-list" role="listbox" aria-label="Resultados" className="max-h-[46vh] overflow-y-auto rounded-xl bg-card border border-line p-1.5">
          {items.map((it, i) => (
            <div key={it.id}>
              {it.group !== items[i - 1]?.group && <p className="px-2.5 pt-2 pb-1 text-[11.5px] text-ink-3">{it.group}</p>}
              <button id={`pal-${it.id}`} type="button" role="option" aria-selected={i === current} tabIndex={-1} onPointerMove={() => setSel(i)} onClick={() => run(it)}
                className={cx('w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-left', i === current && 'bg-well')}>
                <it.icon size={15} className="text-ink-3 shrink-0" />
                <span className="truncate shrink-0 max-w-[60%]">{it.label}</span>
                <span className="flex-1 truncate text-ink-3">{it.detail}</span>
                {i === current && it.hint && <span className="text-[11.5px] text-ink-3 shrink-0">{it.hint}</span>}
              </button>
            </div>
          ))}
          {!items.length && <p className="py-8 text-center text-ink-3">No hay nada con «{q}»</p>}
        </div>
      </motion.div>
    </motion.div>
  )
}
