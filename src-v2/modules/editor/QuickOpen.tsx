import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { File, MagnifyingGlass } from '@phosphor-icons/react'
import type { RecentFile } from '../../../src/plugins/file-editor/types'
import { call } from '../../lib/ipc'
import { usePop } from '../../lib/sound'
import { cx } from '../../ui'
import { activate, activeDoc, baseName, dirName, ed, openPath, type Doc } from './docs'
import { rank } from '../../../src/plugins/file-editor/rank'
import { symbols } from './symbols'

interface Item { key: string; name: string; path: string; id?: string; line?: number }

/** Ctrl+P: abiertos, recientes y todos los archivos de las carpetas. `nombre:120` va a la línea y `@` busca adentro del archivo. */
interface Props { doc: Doc | undefined; onClose: () => void; onLine: (n: number) => void }
export function QuickOpen({ open, ...p }: Props & { /** Con qué texto se abre; null = cerrado. */ open: string | null }): JSX.Element {
  return createPortal(<AnimatePresence>{open !== null && <Panel key="q" start={open} {...p} />}</AnimatePresence>, document.body)
}

/** Última lista de archivos: el diálogo abre al instante y se actualiza atrás. */
let cache: { key: string; files: string[] } = { key: '', files: [] }

function Panel({ start, doc, onClose, onLine }: Props & { start: string }): JSX.Element {
  usePop()
  const [q, setQ] = useState(start)
  const [sel, setSel] = useState(0)
  const key = ed.folders.join('|')
  const [files, setFiles] = useState(cache.key === key ? cache.files : [])
  const [loading, setLoading] = useState(ed.folders.length > 0)
  const [recents, setRecents] = useState<RecentFile[]>([])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    call<RecentFile[]>('editor:recent-get').then(setRecents, () => undefined)
    if (ed.folders.length) call<string[]>('editor:list-files', ed.folders).then((l) => { cache = { key, files: l }; setFiles(l) }, () => undefined).finally(() => setLoading(false))
    return () => { if (document.activeElement === document.body || !document.activeElement) before?.focus?.() }
  }, [])
  const all = useMemo<Item[]>(() => {
    const seen = new Set<string>()
    const out: Item[] = []
    const push = (i: Item): void => { const k = (i.path || i.key).toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(i) } }
    for (const id of ed.recent) { const d = ed.docs.get(id); if (d && d !== activeDoc()) push({ key: id, name: d.name, path: d.path ?? '', id }) }
    const cur = activeDoc()?.path
    if (cur) seen.add(cur.toLowerCase())
    for (const r of recents) push({ key: r.path, name: r.name, path: r.path })
    for (const f of files) push({ key: f, name: baseName(f), path: f })
    return out
  }, [files, recents])
  const inside = q.startsWith('@')
  const syms = useMemo<Item[]>(() => (inside && doc ? symbols(doc.state.doc, doc.lang).map((s) => ({ key: `${s.line}`, name: s.name, path: s.kind, line: s.line })) : []), [inside, doc])
  const m = /^(.*?)(?::(\d*))?$/.exec(q.trim())!
  const term = inside ? q.slice(1).trim() : m[1]!, line = inside ? 0 : Number(m[2]) || 0
  const items = useMemo(() => (inside ? rank(syms, term, 300) : rank(all, term, 60)), [inside, syms, all, term])
  useEffect(() => setSel(0), [q])
  const cur = Math.min(sel, items.length - 1)
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [cur])
  const run = (it: Item | undefined): void => {
    if (!term && line) { onClose(); onLine(line); return }
    if (!it) return
    onClose()
    if (it.line) { onLine(it.line); return }
    if (it.id && !line) activate(it.id)
    else void openPath(it.path, { line: line || undefined })
  }
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-0 z-[70] flex justify-center items-start pt-[14vh] px-6 bg-(--scrim) backdrop-blur-[5px]">
      <motion.div role="dialog" aria-modal="true" aria-label="Abrir un archivo" initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.985 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }} className="w-[620px] max-w-full p-1.5 rounded-[17px] bg-canvas border border-line shadow-modal">
        <div className="flex items-center gap-2.5 h-11 px-3">
          <MagnifyingGlass size={16} className="text-ink-3" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre del archivo, :120 para una línea o @ para un método" aria-label="Archivo" className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-ink-3"
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); onClose() }
              else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) setSel((cur + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length) }
              else if (e.key === 'Enter') { e.preventDefault(); run(items[cur]) }
              else if (e.key === 'Tab') e.preventDefault()
            }} />
          {loading && !inside && <span className="text-[11.5px] text-ink-3">Leyendo carpetas…</span>}
          <span className="kbd">Esc</span>
        </div>
        <div ref={list} role="listbox" aria-label="Archivos" className="max-h-[46vh] overflow-y-auto rounded-xl bg-card border border-line p-1.5">
          {items.map((it, i) => (
            <button key={it.key} type="button" role="option" aria-selected={i === cur} tabIndex={-1} onPointerMove={() => setSel(i)} onClick={() => run(it)}
              className={cx('w-full flex items-center gap-2.5 h-8.5 px-2.5 rounded-lg text-left', i === cur && 'bg-well')}>
              {!it.line && <File size={14} className="text-ink-3 shrink-0" />}<span className="truncate shrink-0 max-w-[60%]">{it.name}</span>
              {it.line ? <><span className="flex-1 truncate text-[12px] text-ink-3">{it.path}</span><span className="text-[11.5px] tabular-nums text-ink-3">{it.line}</span></>
                : <span className="flex-1 truncate text-[12px] text-ink-3" dir="rtl"><bdi>{it.path ? dirName(it.path) : 'Sin guardar'}</bdi></span>}
              {it.id && <span className="text-[11.5px] text-ink-3 shrink-0">Abierto</span>}
            </button>
          ))}
          {!items.length && <p className="py-8 text-center text-ink-3">{inside ? 'No encontré métodos ni títulos con ese nombre' : !term && line ? `Enter para ir a la línea ${line}` : loading ? 'Buscando…' : 'No hay archivos con ese nombre'}</p>}
        </div>
      </motion.div>
    </motion.div>
  )
}
