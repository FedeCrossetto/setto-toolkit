import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, CaretLeft, CaretRight, Copy, Export, FolderOpen, Image as ImageIcon, PencilSimple, PushPin, PushPinSlash, SortAscending, TextAa, Trash } from '@phosphor-icons/react'
import { captureUrl, thumbUrl, type CaptureEntry, type CaptureFacets, type CaptureLite, type CaptureQueryResult, type CaptureSort } from '../../../src/plugins/captures/types'
import { formatBytes } from '../../../src/plugins/captures/videos-logic'
import { call } from '../../lib/ipc'
import { useDebounced } from '../../lib/hooks'
import { ago, plural } from '../../lib/format'
import { at, Button, Chip, Empty, Field, IconButton, SearchInput } from '../../ui'
import { Modal } from '../../ui/modal'
import { Select } from '../../ui/popover'
import { removeWithUndo, toast, toastError, useHidden } from '../../ui/toast'
import { Annotate } from './Annotate'

const PAGE = 60
const SORTS: { id: CaptureSort; label: string }[] = [{ id: 'new', label: 'Más nuevas' }, { id: 'old', label: 'Más viejas' }, { id: 'ticket', label: 'Por ticket' }, { id: 'app', label: 'Por app' }, { id: 'size', label: 'Más pesadas' }]

export function Images({ facets, openId, onOpen, drawId, onDrawn, ticket, onTicket }: {
  facets: CaptureFacets | null; openId: string | null; onOpen: (id: string | null) => void; drawId: string | null; onDrawn: () => void; ticket: string | null; onTicket: (t: string | null) => void
}): JSX.Element {
  const hidden = useHidden()
  const [q, setQ] = useState('')
  const [app, setApp] = useState('')
  const [sort, setSort] = useState<CaptureSort>('new')
  const [items, setItems] = useState<CaptureLite[] | null>(null)
  const [total, setTotal] = useState(0)
  const text = useDebounced(q.trim(), 160)
  const limit = useRef(PAGE)
  const req = useRef(0)

  const load = useCallback(() => {
    const id = ++req.current
    call<CaptureQueryResult>('captures:query', { text, app: app || null, ticket, sort, limit: limit.current })
      .then((r) => { if (id === req.current) { setItems(r.items); setTotal(r.total) } }, toastError)
  }, [text, app, ticket, sort])
  useEffect(() => { limit.current = PAGE; load() }, [load])
  useEffect(() => window.api.on('captures:changed', load), [load])

  const shown = (items ?? []).filter((c) => !hidden.has(c.id))
  const copy = (id: string): void => { call('captures:copy', id).then(() => toast('Captura copiada'), toastError) }
  const remove = (c: { id: string; title: string }): void => { onOpen(null); removeWithUndo(c.id, 'Captura borrada', () => call('captures:delete', [c.id])) }

  return (
    <>
      <div className="flex items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Buscar por texto, ticket o app…" className="w-64" />
        <Select label="Ticket" value={ticket ?? ''} onChange={(v) => onTicket(v || null)} options={[{ id: '', label: 'Todos los tickets' }, ...(facets?.tickets ?? []).map((t) => ({ id: t, label: t }))]} />
        <Select label="Aplicación" value={app} onChange={setApp} options={[{ id: '', label: 'Todas las apps' }, ...(facets?.apps ?? []).map((a) => ({ id: a.name, label: a.name, badge: <span className="text-ink-3 tabular-nums">{a.count}</span> }))]} />
        <span className="flex-1" />
        <Select label="Orden" icon={SortAscending} value={sort} options={SORTS} onChange={(v) => setSort(v as CaptureSort)} />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {items && !shown.length ? (
          facets?.count ? <Empty icon={ImageIcon} title="Ninguna captura coincide" text="Probá con otra búsqueda o quitá los filtros." />
            : <Empty icon={ImageIcon} title="Todavía no hay capturas" text="Sacá una con Win+Shift+S y se guarda sola acá." />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(208px,1fr))] gap-3 p-px">
            {shown.map((c, i) => (
              <div key={c.id} style={at(i + 4)} className="hover-row rise relative rounded-[10px] border border-line overflow-hidden hover:border-line-strong transition-colors">
                <button type="button" onClick={() => onOpen(c.id)} aria-label={`Abrir ${c.title}`} className="block w-full text-left"
                  draggable onDragStart={(e) => { e.preventDefault(); window.api.send('captures:start-drag', c.id) }}>
                  <span className="block aspect-[16/10] bg-well overflow-hidden">
                    <img src={thumbUrl(c.file)} alt="" loading="lazy" draggable={false} className="w-full h-full object-cover object-top" />
                  </span>
                  <span className="block px-2.5 py-2 border-t border-line">
                    <span className="flex items-center gap-1.5 text-ink font-medium">{c.pinned && <PushPin size={11} weight="fill" className="text-ink-3 shrink-0" />}<span className="truncate">{c.title || 'Captura'}</span></span>
                    <span className="flex items-center gap-1.5 mt-0.5 text-[12px] text-ink-3 h-5"><span className="truncate flex-1">{[c.app, ago(c.createdAt)].filter(Boolean).join(' · ')}</span>{c.ticket && <Chip>{c.ticket}</Chip>}</span>
                  </span>
                </button>
                <span className="row-actions absolute top-1.5 right-1.5 flex rounded-lg bg-card border border-line shadow-card p-0.5">
                  <IconButton icon={Copy} label="Copiar la imagen" onClick={() => copy(c.id)} />
                  <IconButton icon={Trash} label="Borrar" onClick={() => remove(c)} />
                </span>
              </div>
            ))}
          </div>
        )}
        {(items?.length ?? 0) < total && <div className="py-3 text-center"><Button variant="ghost" icon={ArrowDown} onClick={() => { limit.current += PAGE; load() }}>Mostrar más</Button></div>}
      </div>
      <Viewer id={openId} drawId={drawId} onDrawn={onDrawn} ids={shown.map((c) => c.id)} onGo={onOpen} onCopy={copy} onRemove={remove} onSaved={load} />
    </>
  )
}

function Viewer({ id, drawId, onDrawn, ids, onGo, onCopy, onRemove, onSaved }: { id: string | null; drawId: string | null; onDrawn: () => void; ids: string[]; onGo: (id: string | null) => void; onCopy: (id: string) => void; onRemove: (c: CaptureEntry) => void; onSaved: () => void }): JSX.Element {
  const [c, setC] = useState<CaptureEntry | null>(null)
  const [f, setF] = useState({ title: '', ticket: '', note: '' })
  const [drawing, setDrawing] = useState(false)
  useEffect(() => {
    if (!id) return
    let alive = true
    call<CaptureEntry>('captures:get', id).then((e) => { if (alive) { setC(e); setF({ title: e.title, ticket: e.ticket, note: e.note }) } }, (e) => { if (alive) { toastError(e); onGo(null) } })
    return () => { alive = false }
  }, [id])
  useEffect(() => { if (drawId && c?.id === drawId && id === drawId) { setDrawing(true); onDrawn() } }, [drawId, id, c, onDrawn])
  const i = id ? ids.indexOf(id) : -1
  const step = (d: 1 | -1): void => { const n = ids[i + d]; if (n) { save(); onGo(n) } }
  const patch = (p: Partial<CaptureEntry>): void => { if (c) call<CaptureEntry>('captures:update', c.id, p).then((e) => { setC((cur) => (cur?.id === e.id ? { ...e } : cur)); onSaved() }, toastError) }
  const save = (): void => { if (c && (f.title !== c.title || f.ticket.trim().toUpperCase() !== c.ticket || f.note !== c.note)) patch(f) }
  const close = (): void => { save(); onGo(null) }
  const copyText = async (): Promise<void> => {
    try {
      const r = await call<{ ok: boolean; reason?: string }>('captures:copy-ocr', c!.id)
      toast(r.ok ? 'Texto de la captura copiado' : r.reason ?? 'No se encontró texto', r.ok ? 'ok' : 'info')
    } catch (e) { toastError(e) }
  }
  useEffect(() => {
    if (!id || drawing) return
    const key = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement).closest('input, textarea')) return
      if (e.key === 'ArrowLeft') step(-1)
      if (e.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (<>
    <Modal open={!!id && !!c && !drawing} onClose={close} flush width={920} title={c?.title || 'Captura'}
      subtitle={c && [c.app, c.window, ago(c.createdAt), `${c.width} × ${c.height}`, formatBytes(c.bytes)].filter(Boolean).join(' · ')}
      footer={c && <>
        <span className="mr-auto flex">
          <IconButton icon={CaretLeft} label="Anterior" disabled={i <= 0} onClick={() => step(-1)} />
          <IconButton icon={CaretRight} label="Siguiente" disabled={i < 0 || i >= ids.length - 1} onClick={() => step(1)} />
          <IconButton icon={c.pinned ? PushPinSlash : PushPin} label={c.pinned ? 'Desfijar' : 'Fijar (no se borra sola)'} onClick={() => patch({ pinned: !c.pinned })} />
          <IconButton icon={FolderOpen} label="Mostrar en la carpeta" onClick={() => { call('captures:reveal', c.id).catch(toastError) }} />
          <IconButton icon={Export} label="Exportar a otra carpeta" onClick={() => { call<{ count?: number }>('captures:export', [c.id]).then((r) => { if (r.count) toast(`${plural(r.count, 'captura exportada', 'capturas exportadas')}`) }, toastError) }} />
          <IconButton icon={Trash} label="Borrar" onClick={() => onRemove(c)} />
        </span>
        <Button icon={PencilSimple} onClick={() => { save(); setDrawing(true) }}>Dibujar</Button>
        <Button icon={TextAa} onClick={() => void copyText()}>Copiar el texto</Button>
        <Button variant="primary" icon={Copy} onClick={() => { onCopy(c.id); close() }}>Copiar imagen</Button>
      </>}>
      {c && (
        <>
          <div className="mx-4 grid place-items-center rounded-[10px] bg-well overflow-hidden">
            <img key={c.id} src={captureUrl(c.file)} alt={c.title} className="fade max-h-[52vh] max-w-full object-contain" draggable={false} />
          </div>
          <div className="px-4 py-4 grid grid-cols-[2fr_1fr_2fr] gap-3" onBlur={save}>
            <Field label="Título"><input className="field" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Ticket"><input className="field" value={f.ticket} onChange={(e) => setF({ ...f, ticket: e.target.value })} placeholder="WIGOS-123" /></Field>
            <Field label="Nota"><input className="field" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          </div>
        </>
      )}
    </Modal>
    <Annotate capture={drawing && id ? c : null} onClose={() => setDrawing(false)} onSaved={(e, copied) => { setDrawing(false); onGo(copied ? null : e.id) }} />
  </>)
}
