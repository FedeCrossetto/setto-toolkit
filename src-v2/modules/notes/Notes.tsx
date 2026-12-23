import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowSquareOut, Bell, CalendarBlank, Copy, DotsThree, FolderOpen, FolderSimple, Keyboard, Notebook, Plus, PushPin, PushPinSlash, Trash } from '@phosphor-icons/react'
import { backlinksOf, findByTitle } from '../../../src/plugins/notes/NoteLinks'
import { readAfterSave } from '../../../src/plugins/notes/navigation'
import { toggleTask } from '../../../src/plugins/notes/tasks'
import type { NoteContent, NoteMeta } from '../../../src/plugins/notes/types'
import { ago, plural } from '../../lib/format'
import { useActive, useDebounced, usePoll } from '../../lib/hooks'
import { call } from '../../lib/ipc'
import { play } from '../../lib/sound'
import { clearIntent, useNav } from '../../lib/nav'
import { at, Button, cx, Empty, Field, IconButton, ListItem, PageHeader, SearchInput, Tabs } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { Modal } from '../../ui/modal'
import { Menu, Select } from '../../ui/popover'
import { removeWithUndo, toast, toastError, useHidden } from '../../ui/toast'
import { presets, setReminder, useReminder, when } from './reminders'
import { Writer } from './Writer'

type Mode = 'write' | 'read'
type Saving = 'idle' | 'saving' | 'saved' | 'error'
const SAVE_MS = 600
const RETRY_MS = 5000
const sort = (l: NoteMeta[]): NoteMeta[] => [...l].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
const SHORTCUTS: [string, string][] = [
  ['Ctrl+N', 'Nota nueva'], ['Ctrl+D', 'Nota de hoy'], ['Ctrl+F', 'Buscar'], ['Ctrl+↑  Ctrl+↓', 'Pasar a la nota de arriba o de abajo'], ['Ctrl+E', 'Cambiar entre escribir y leer'],
  ['Ctrl+Enter', 'Hacer una tarea o tacharla'], ['Ctrl+B  Ctrl+I', 'Negrita, cursiva'], ['Ctrl+Shift+Espacio', 'Nota rápida desde cualquier programa'],
]
const pad = (n: number): string => String(n).padStart(2, '0')

export function Notes(): JSX.Element {
  const active = useActive()
  const hidden = useHidden()
  const { intents } = useNav()
  const [notes, setNotes] = useState<NoteMeta[] | null>(null)
  /** `rev` cambia cuando el texto se vuelve a cargar: el editor arranca de nuevo con él. */
  const [open, setOpen] = useState<{ id: string; rev: number; focus: boolean } | null>(null)
  const [text, setText] = useState('')
  const [mode, setMode] = useState<Mode>('write')
  const [saving, setSaving] = useState<Saving>('idle')
  const [q, setQ] = useState('')
  const [tag, setTag] = useState('')
  const [hits, setHits] = useState<Set<string> | null>(null)
  const [help, setHelp] = useState(false)
  const search = useRef<HTMLInputElement>(null)

  // Lo que se está editando, fuera de React: un guardado que termina tarde nunca escribe en otra nota.
  const doc = useRef({ id: null as string | null, text: '', dirty: false, seen: 0 })
  const revision = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const writing = useRef<Promise<boolean> | null>(null)
  /** Ya se abrió (o se está abriendo) algo: no elegir la primera nota sola. */
  const started = useRef(false)
  /** Creadas con «Nueva nota»: si se dejan en blanco, se borran al salir. */
  const fresh = useRef(new Set<string>())

  const upsert = useCallback((m: NoteMeta) => setNotes((l) => sort([m, ...(l ?? []).filter((n) => n.id !== m.id)])), [])

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current)
    while (writing.current) if (!await writing.current) return false
    const d = doc.current
    const id = d.id
    if (!id || !d.dirty) return true
    d.dirty = false
    setSaving('saving')
    const run = call<NoteMeta>('notes:write', id, d.text).then((m) => {
      if (doc.current.id === id) doc.current.seen = m.updatedAt
      upsert(m); setSaving('saved')
      return true
    }, (e: unknown) => {
      doc.current.dirty = true
      setSaving((s) => { if (s !== 'error') toastError(e); return 'error' })
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), RETRY_MS)
      return false
    })
    writing.current = run
    try { return await run } finally { writing.current = null }
  }, [upsert])

  const change = useCallback((t: string): void => {
    revision.current++
    Object.assign(doc.current, { text: t, dirty: true })
    setText(t)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_MS)
  }, [flush])

  const show = useCallback((r: NoteContent | null, focus = false): void => {
    const prev = doc.current
    if (prev.id && prev.id !== r?.meta.id && fresh.current.delete(prev.id) && !prev.text.trim()) {
      const id = prev.id
      call('notes:delete', id).then(() => setNotes((l) => l && l.filter((n) => n.id !== id)), () => undefined)
    }
    doc.current = { id: r?.meta.id ?? null, text: r?.content ?? '', dirty: false, seen: r?.meta.updatedAt ?? 0 }
    setText(doc.current.text)
    setSaving('idle')
    setOpen((o) => (r ? { id: r.meta.id, rev: (o?.rev ?? 0) + 1, focus } : null))
    if (r) upsert(r.meta)
  }, [upsert])

  const openNote = useCallback(async (id: string, focus = false): Promise<void> => {
    started.current = true
    try {
      await readAfterSave(revision, flush, () => call<NoteContent>('notes:read', id), (r) => { if (focus) setMode('write'); show(r, focus) })
    } catch (e) { toastError(e) }
  }, [flush, show])

  const create = useCallback(async (content = ''): Promise<void> => {
    started.current = true
    if (!await flush()) return
    try {
      const m = await call<NoteMeta>('notes:write', null, content)
      if (!content) fresh.current.add(m.id)
      setQ(''); setTag('')
      await openNote(m.id, true)
    } catch (e) { toastError(e) }
  }, [flush, openNote])

  const today = useCallback(async (): Promise<void> => {
    started.current = true
    try { const m = await call<NoteMeta>('notes:today'); setQ(''); setTag(''); await openNote(m.id, true) } catch (e) { toastError(e) }
  }, [openNote])

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const list = await call<NoteMeta[]>('notes:list')
      setNotes(sort(list))
      const d = doc.current
      const meta = list.find((n) => n.id === d.id)
      if (!d.id) { if (!started.current && list[0]) void openNote(list[0].id); return }
      if (d.dirty || writing.current) return
      const version = revision.current
      // La borraron o la cambiaron por fuera (otro editor, otra computadora).
      if (!meta) { if (!fresh.current.has(d.id)) show(null) }
      else if (meta.updatedAt > d.seen) {
        const r = await call<NoteContent>('notes:read', d.id)
        if (version !== revision.current || doc.current !== d || d.dirty) return
        if (r.content === d.text) d.seen = r.meta.updatedAt
        else show(r)
      }
    } catch (e) { setNotes((l) => l ?? []); toastError(e) }
  }, [openNote, show])
  usePoll(() => void refresh(), 10_000)
  useEffect(() => {
    const f = (): void => void refresh()
    window.addEventListener('setto2:notes', f)
    const off = window.api.on('sync:changed', (p) => { if ((p as { notes?: boolean } | undefined)?.notes) f() })
    return () => { window.removeEventListener('setto2:notes', f); off() }
  }, [refresh])

  // Guardar al cambiar de módulo, de ventana o al cerrar.
  useEffect(() => { if (!active) void flush() }, [active, flush])
  useEffect(() => {
    const f = (): void => void flush()
    window.addEventListener('blur', f)
    window.addEventListener('beforeunload', f)
    return () => { window.removeEventListener('blur', f); window.removeEventListener('beforeunload', f); f() }
  }, [flush])
  useEffect(() => {
    const it = intents.notes
    if (!it) return
    clearIntent('notes')
    if (it.action === 'new') { const c = (it.payload as { content?: unknown } | undefined)?.content; void create(typeof c === 'string' ? c : '') }
    if (it.action === 'today') void today()
    if (it.action === 'open' && typeof it.payload === 'string') { setQ(''); setTag(''); void openNote(it.payload) }
  }, [intents.notes, create, today, openNote])

  const term = useDebounced(q.trim(), 160)
  useEffect(() => {
    if (!term) { setHits(null); return }
    let alive = true
    call<string[]>('notes:search', term).then((ids) => { if (alive) setHits(new Set(ids)) }, toastError)
    return () => { alive = false }
  }, [term, notes])

  const visible = useMemo(() => (notes ?? []).filter((n) => !hidden.has(n.id)), [notes, hidden])
  const tags = useMemo(() => [...new Set(visible.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b)), [visible])
  const shown = useMemo(() => visible.filter((n) => (!tag || n.tags.includes(tag)) && (!term || !hits || hits.has(n.id))), [visible, tag, term, hits])
  const note = open && !hidden.has(open.id) ? visible.find((n) => n.id === open.id) : undefined

  const pin = (n: NoteMeta): void => { call('notes:set-pinned', n.id, !n.pinned).then(() => upsert({ ...n, pinned: !n.pinned }), toastError) }
  const remove = async (n: NoteMeta): Promise<void> => {
    if (!await flush()) return
    const next = shown[shown.indexOf(n) + 1] ?? shown[shown.indexOf(n) - 1]
    removeWithUndo(n.id, 'Nota borrada', async () => { await call('notes:delete', n.id); setReminder(n.id, null); await refresh() })
    if (next) void openNote(next.id); else show(null)
  }
  const byTitle = (title: string): void => {
    const n = findByTitle(visible, title)
    if (n) void openNote(n.id); else void create(`# ${title}\n\n`)
  }
  const chooseDir = (): void => {
    void flush().then((ok) => (ok ? call<string | null>('notes:choose-dir') : null)).then((dir) => {
      if (!dir) return
      started.current = false
      show(null); toast('Carpeta de notas cambiada'); void refresh()
    }, toastError)
  }

  const step = (by: number): void => {
    const next = shown[Math.max(0, Math.min(shown.length - 1, shown.findIndex((n) => n.id === open?.id) + by))]
    if (next && next.id !== open?.id) void openNote(next.id, mode === 'write' && !!document.activeElement?.closest('.writer'))
  }
  const onKey = useRef<(e: KeyboardEvent) => void>(() => undefined)
  onKey.current = (e) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey || document.querySelector('[role="dialog"]')) return
    const run = {
      n: () => void create(), d: () => void today(), f: () => { search.current?.focus(); search.current?.select() }, e: () => setMode((m) => (m === 'write' ? 'read' : 'write')),
      arrowup: () => step(-1), arrowdown: () => step(1),
    }[e.key.toLowerCase()]
    if (run) { e.preventDefault(); e.stopPropagation(); run() }
  }
  // En captura: le gana al editor, que usa algunas de estas teclas para otra cosa.
  useEffect(() => {
    if (!active) return
    const f = (e: KeyboardEvent): void => onKey.current(e)
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  }, [active])
  useEffect(() => { document.querySelector('[data-notes-list] [aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [open?.id])

  const list = useMemo(() => shown.map((n, i) => (
    <ListItem key={n.id} i={i} on={n.id === open?.id} onClick={() => void openNote(n.id)} title={n.title} pinned={n.pinned} side={ago(n.updatedAt)} text={n.preview.replace(/\*\*|\[\[|\]\]|`/g, '') || 'Sin más texto'} />
  )), [shown, open?.id, openNote])

  return (
    <div className="h-full flex flex-col gap-3 p-5">
      <PageHeader title="Notas" subtitle="Se guardan solas mientras escribís.">
        <Menu trigger={(p) => <Button {...p} aria-label="Más opciones"><DotsThree size={17} weight="bold" /></Button>} items={[
          { label: 'Abrir la carpeta de notas', icon: FolderOpen, onClick: () => { call('notes:reveal').catch(toastError) } },
          { label: 'Usar otra carpeta…', icon: FolderSimple, onClick: chooseDir },
          null,
          { label: 'Atajos de teclado', icon: Keyboard, onClick: () => setHelp(true) },
        ]} />
        <Button icon={CalendarBlank} title="Ctrl+D" onClick={() => void today()}>Nota de hoy</Button>
        <Button variant="primary" icon={Plus} title="Ctrl+N" onClick={() => void create()}>Nueva nota</Button>
      </PageHeader>
      <div className="flex-1 min-h-72 flex gap-3">
        <section className="rise card w-[290px] shrink-0 flex flex-col overflow-hidden" style={at(2)}>
          <div className="p-2.5 pb-2 flex gap-2">
            <SearchInput ref={search} value={q} onChange={setQ} placeholder="Buscar notas…" title="Ctrl+F" className="flex-1"
              onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); void openNote(shown[0].id, true) } }} />
            {tags.length > 0 && <Select label="Etiqueta" value={tag} onChange={setTag} className="max-w-28" options={[{ id: '', label: 'Todas' }, ...tags.map((t) => ({ id: t, label: `#${t}` }))]} />}
          </div>
          <div data-notes-list className="flex-1 min-h-0 overflow-y-auto px-1.5 pb-1.5">
            {list}
            {notes && visible.length > 0 && !shown.length && <p className="fade py-10 text-center text-ink-3">Ninguna nota coincide.</p>}
          </div>
        </section>
        <section className="rise card flex-1 min-w-0 flex flex-col overflow-hidden" style={at(4)}>
          {note && open ? (
            <>
              <NoteBar note={note} mode={mode} onMode={setMode} saving={saving} text={text} onPin={() => pin(note)} onRemove={() => void remove(note)} />
              <div className="flex-1 min-h-0 overflow-y-auto">
                <div key={`${open.id}:${open.rev}:${mode}`} className="fade min-h-full max-w-[760px] mx-auto px-9 py-5 flex flex-col">
                  {mode === 'write'
                    ? <Writer initial={text} focus={open.focus} onChange={change} />
                    : text.trim() ? <Markdown text={text} onNote={byTitle} onTask={(i) => { const next = toggleTask(doc.current.text, i); play((next.match(/\[x\]/gi)?.length ?? 0) > (doc.current.text.match(/\[x\]/gi)?.length ?? 0) ? 'copy' : 'pop'); change(next) }} /> : <p className="text-ink-3">Esta nota está vacía.</p>}
                </div>
              </div>
              <Links note={note} notes={visible} onOpen={(id) => void openNote(id)} onTitle={byTitle} />
            </>
          ) : notes && !visible.length ? (
            <Empty icon={Notebook} title="Todavía no hay notas" text="Anotá algo rápido. Con Ctrl+Shift+Espacio también podés hacerlo desde cualquier programa."><Button icon={Plus} onClick={() => void create()}>Nueva nota</Button></Empty>
          ) : notes && !open ? <Empty icon={Notebook} title="Elegí una nota" text="O empezá una nueva." /> : null}
        </section>
      </div>
      <Modal open={help} onClose={() => setHelp(false)} title="Atajos de Notas" width={420}>
        <dl>{SHORTCUTS.map(([k, what]) => (
          <div key={k} className="flex items-center h-9 border-b border-line last:border-0"><dt className="flex-1">{what}</dt><dd className="flex gap-1">{k.split('  ').map((x) => <span key={x} className="kbd">{x}</span>)}</dd></div>
        ))}</dl>
      </Modal>
    </div>
  )
}

function NoteBar({ note, mode, onMode, saving, text, onPin, onRemove }: {
  note: NoteMeta; mode: Mode; onMode: (m: Mode) => void; saving: Saving; text: string; onPin: () => void; onRemove: () => void
}): JSX.Element {
  const reminder = useReminder(note.id)
  const [custom, setCustom] = useState<string | null>(null)
  const remind = (d: Date): void => { setReminder(note.id, { title: note.title, at: d.getTime() }); toast(`Te lo recuerdo: ${when(d.getTime()).toLowerCase()}`) }
  const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
  const pick = (): void => { const d = new Date(Date.now() + 3_600_000); setCustom(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`) }
  const past = custom !== null && !(new Date(custom).getTime() > Date.now())
  return (
    <header className="flex items-center gap-1 h-12 px-3 border-b border-line shrink-0">
      <Tabs label="Modo" value={mode} onChange={onMode} items={[{ id: 'write', label: 'Escribir' }, { id: 'read', label: 'Leer' }]} />
      <span role="status" className={cx('flex-1 truncate px-2 text-[12px]', saving === 'error' ? 'text-red' : 'text-ink-3')}>
        {saving === 'saving' ? 'Guardando…' : saving === 'error' ? 'Sin guardar. Reintentando…' : `${saving === 'saved' ? 'Guardado' : `Editada ${ago(note.updatedAt)}`} · ${plural(words, 'palabra', 'palabras')}`}
      </span>
      <Menu trigger={(p) => reminder
        ? <Button {...p} icon={Bell} variant="ghost" title="Cambiar el recordatorio">{when(reminder.at)}</Button>
        : <IconButton {...p} icon={Bell} label="Recordarme esta nota" />}
        items={[
          ...presets().map((x) => ({ label: x.label, onClick: () => remind(x.at) })),
          { label: 'Elegir día y hora…', onClick: pick },
          ...(reminder ? [null, { label: 'Quitar el recordatorio', danger: true, onClick: () => setReminder(note.id, null) }] : []),
        ]} />
      <IconButton icon={note.pinned ? PushPinSlash : PushPin} label={note.pinned ? 'Desfijar' : 'Fijar arriba'} onClick={onPin} />
      <Menu trigger={(p) => <IconButton {...p} icon={DotsThree} label="Más acciones" size={18} />} items={[
        { label: 'Copiar todo el texto', icon: Copy, onClick: () => { navigator.clipboard.writeText(text).then(() => toast('Nota copiada'), toastError) } },
        { label: 'Mostrar en la carpeta', icon: ArrowSquareOut, onClick: () => { call('notes:reveal', note.id).catch(toastError) } },
        null,
        { label: 'Borrar', icon: Trash, danger: true, onClick: onRemove },
      ]} />
      <Modal open={custom !== null} onClose={() => setCustom(null)} title="¿Cuándo te lo recuerdo?" subtitle={note.title} width={380}
        onSubmit={() => { if (custom && !past) { remind(new Date(custom)); setCustom(null) } }}
        footer={<><Button onClick={() => setCustom(null)}>Cancelar</Button><Button variant="primary" type="submit" disabled={past}>Guardar</Button></>}>
        <Field label="Día y hora" error={past ? 'Elegí un momento que todavía no haya pasado.' : undefined}><input type="datetime-local" className="field" value={custom ?? ''} onChange={(e) => setCustom(e.target.value)} /></Field>
      </Modal>
    </header>
  )
}

/** Al pie, sólo si hay: qué notas menciona y cuáles la mencionan. */
function Links({ note, notes, onOpen, onTitle }: { note: NoteMeta; notes: NoteMeta[]; onOpen: (id: string) => void; onTitle: (t: string) => void }): JSX.Element | null {
  const back = backlinksOf(notes, note)
  if (!note.links.length && !back.length) return null
  const link = 'max-w-52 truncate text-ink-2 hover:text-ink underline decoration-line-strong underline-offset-[3px] transition-colors'
  return (
    <footer className="fade flex flex-wrap gap-x-5 gap-y-1 px-4 py-2.5 border-t border-line text-[12px] text-ink-3 shrink-0 max-h-20 overflow-y-auto">
      {note.links.length > 0 && <span className="flex flex-wrap gap-x-2.5">Enlaza a {note.links.map((t) => <button key={t} type="button" className={link} title={findByTitle(notes, t) ? undefined : 'No existe: se crea al abrirla'} onClick={() => onTitle(t)}>{t}</button>)}</span>}
      {back.length > 0 && <span className="flex flex-wrap gap-x-2.5">La mencionan {back.map((n) => <button key={n.id} type="button" className={link} onClick={() => onOpen(n.id)}>{n.title}</button>)}</span>}
    </footer>
  )
}
