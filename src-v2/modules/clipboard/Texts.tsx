import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, BookmarkSimple, ClipboardText, Copy, ListNumbers, Lock, PushPin, PushPinSlash, Trash, X } from '@phosphor-icons/react'
import { CLIP_CATEGORIES, clipCategory, guessLanguage, transformsFor, type ClipCategory, type ClipView } from '../../../src/core/clip-utils'
import { actionsFor, KIND_ICON, KIND_LABEL } from '../../../src/core/clip-actions'
import { splitHighlights, type ClipSearchItem, type ClipSearchResult } from '../../../src/plugins/captures/clip-search'
import type { SnippetLanguage } from '../../../src/plugins/snippets/types'
import { call } from '../../lib/ipc'
import { useDebounced } from '../../lib/hooks'
import { ago, plural } from '../../lib/format'
import { openPlugin } from '../../lib/nav'
import { at, Button, Chip, cx, Empty, IconButton, SearchInput } from '../../ui'
import { Modal } from '../../ui/modal'
import { Select } from '../../ui/popover'
import { removeWithUndo, toast, toastError } from '../../ui/toast'

type Filter = '' | ClipCategory | 'pinned'
const PAGE = 80
/** Acciones que la v2 no tiene (Utilidades) o que ya están como botón (guardar). */
const NOT_HERE = new Set(['json', 'jwt', 'ts', 'snippet'])
const catOf = (c: ClipView): ClipCategory => (c.sensitive ? 'text' : clipCategory(c.kind, c.text))

export function Texts({ items, loaded, reload, onSave }: { items: ClipView[]; loaded: boolean; reload: () => void; onSave: (text: string, language: SnippetLanguage) => void }): JSX.Element {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('')
  const [app, setApp] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [hits, setHits] = useState<Map<string, ClipSearchItem> | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  /** Pegar en secuencia: ids en el orden en que se marcaron. */
  const [marked, setMarked] = useState<string[]>([])
  const [queue, setQueue] = useState<{ total: number; pos: number; next: string | null } | null>(null)
  const [nextKey, setNextKey] = useState<string | null>(null)

  const term = useDebounced(q.trim(), 140)
  useEffect(() => {
    if (!term) { setHits(null); return }
    let alive = true
    call<ClipSearchResult>('clipboard:search', term, { kinds: ['text'], limit: 200 }).then((r) => { if (alive) setHits(new Map(r.items.map((h) => [h.id, h]))) }, () => { if (alive) setHits(null) })
    return () => { alive = false }
  }, [term])
  useEffect(() => { call<{ next: string | null }>('clipboard:shortcuts').then((k) => setNextKey(k.next), () => undefined) }, [])
  // El historial se relee cada 1,5 s: de paso, cuánto falta de la secuencia.
  useEffect(() => { call<typeof queue>('clipboard:queue-state').then(setQueue, () => undefined) }, [items])

  const apps = useMemo(() => [...new Set(items.map((c) => c.app).filter((a): a is string => !!a))].sort(), [items])
  const shown = useMemo(() => {
    const ok = (c: ClipView): boolean => (!app || c.app === app) && (!filter || (filter === 'pinned' ? c.pinned : catOf(c) === filter))
    if (term && hits) {
      const byId = new Map(items.map((c) => [c.id, c]))
      return [...hits.keys()].map((id) => byId.get(id)).filter((c): c is ClipView => !!c && ok(c))
    }
    const list = items.filter(ok)
    return [...list.filter((c) => c.pinned), ...list.filter((c) => !c.pinned)]
  }, [items, filter, app, term, hits])
  const open = items.find((c) => c.id === openId) ?? null

  const copy = (c: ClipView): void => { call('clipboard:copy', c.id).then(() => { toast('Copiado'); reload() }, toastError) }
  const pin = (c: ClipView): void => { call('clipboard:pin', c.id, !c.pinned).then(reload, toastError) }
  const remove = (c: ClipView): void => { setOpenId(null); setMarked((m) => m.filter((x) => x !== c.id)); removeWithUndo(c.id, 'Texto borrado', async () => { await call('clipboard:remove', c.id); reload() }) }
  const startQueue = (): void => {
    call('clipboard:queue-set', marked.map((id) => ({ id }))).then(() => { setMarked([]); reload(); toast(`Secuencia lista. ${nextKey ? `${nextKey} pega el siguiente.` : ''}`) }, toastError)
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <SearchInput value={q} onChange={(v) => { setQ(v); setLimit(PAGE) }} placeholder="Buscar en lo copiado…" className="w-64" />
        <Select label="Tipo" value={filter} onChange={(v) => setFilter(v as Filter)} options={[{ id: '', label: 'Todos los tipos' }, { id: 'pinned', label: 'Fijados' }, ...CLIP_CATEGORIES]} />
        {apps.length > 0 && <Select label="Aplicación" value={app} onChange={setApp} options={[{ id: '', label: 'Todas las apps' }, ...apps.map((a) => ({ id: a, label: a }))]} />}
        <span className="flex-1" />
        {marked.length > 0 ? (
          <span className="fade flex items-center gap-2">
            <span className="text-ink-3">{plural(marked.length, 'marcado', 'marcados')}</span>
            <Button icon={ListNumbers} onClick={startQueue}>Pegar en secuencia</Button>
            <IconButton icon={X} label="Quitar las marcas" onClick={() => setMarked([])} />
          </span>
        ) : queue && queue.total > 0 && queue.pos < queue.total ? (
          <span className="fade flex items-center gap-2 min-w-0 text-ink-3">
            <ListNumbers size={15} /><span className="truncate max-w-80">Secuencia {queue.pos} de {queue.total}{queue.next ? `. Sigue: ${queue.next}` : ''}</span>
            <Button variant="ghost" onClick={() => { call('clipboard:queue-clear').then(reload, toastError) }}>Cancelar</Button>
          </span>
        ) : null}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {!shown.length ? (loaded && (items.length
          ? <Empty icon={ClipboardText} title="Ningún texto coincide" text="Probá con otra búsqueda o quitá los filtros." />
          : <Empty icon={ClipboardText} title="Todavía no copiaste textos" text="Copiá algo con Ctrl+C en cualquier programa y aparece acá." />)
        ) : (
          <table className="tbl">
            <colgroup><col className="w-[42px]" /><col /><col className="w-[104px]" /><col className="opt w-[15%]" /><col className="w-[112px]" /><col className="w-[104px]" /></colgroup>
            <thead><tr><th><span className="sr-only">Marcar</span></th><th>Texto</th><th>Tipo</th><th className="opt">Copiado en</th><th>Cuándo</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {shown.slice(0, limit).map((c, i) => {
                const order = marked.indexOf(c.id)
                const hit = hits?.get(c.id)
                return (
                  <tr key={c.id} className="rise" style={at(i + 7)} onClick={() => setOpenId(c.id)}>
                    <td className="px-0! text-center!">
                      <button type="button" aria-pressed={order >= 0} aria-label="Marcar para pegar en secuencia" title="Marcar para pegar en secuencia"
                        onClick={(e) => { e.stopPropagation(); setMarked((m) => (order >= 0 ? m.filter((x) => x !== c.id) : [...m, c.id])) }}
                        className={cx('inline-grid place-items-center w-[18px] h-[18px] rounded-[5px] border text-[10.5px] font-semibold tabular-nums align-middle transition-colors', order >= 0 ? 'bg-ink border-ink text-card' : 'border-line-strong hover:border-ink-3')}>
                        {order >= 0 ? order + 1 : ''}
                      </button>
                    </td>
                    <td className="text-ink!">
                      <span className="flex items-center gap-2 min-w-0">
                        {c.pinned && <PushPin size={12} weight="fill" className="text-ink-3 shrink-0" />}
                        {c.sensitive && <Lock size={13} className="text-ink-3 shrink-0" />}
                        <span className={cx('truncate', catOf(c) === 'code' && 'font-mono text-[12px]')}>
                          {c.sensitive ? c.masked : hit
                            ? splitHighlights(hit.snippet, hit.ranges).map((p, k) => p.hit ? <mark key={k} className="bg-amber-soft text-amber rounded-[3px]">{p.text}</mark> : p.text)
                            : c.text.slice(0, 400).trim().replace(/\s+/g, ' ')}
                        </span>
                      </span>
                    </td>
                    <td><Chip>{c.sensitive ? 'Oculto' : KIND_LABEL[c.kind]}</Chip></td>
                    <td className="opt">{c.app ?? '–'}</td>
                    <td>{ago(c.at)}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <span className="flex justify-end">
                        <span className="row-actions flex">
                          {!c.sensitive && <IconButton icon={c.pinned ? PushPinSlash : PushPin} label={c.pinned ? 'Desfijar' : 'Fijar'} onClick={() => pin(c)} />}
                          <IconButton icon={Trash} label="Borrar" onClick={() => remove(c)} />
                        </span>
                        <IconButton icon={Copy} label="Copiar" onClick={() => copy(c)} />
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {shown.length > limit && <div className="py-3 text-center"><Button variant="ghost" icon={ArrowDown} onClick={() => setLimit((n) => n + PAGE)}>Mostrar más</Button></div>}
      </div>
      <Detail clip={open} onClose={() => setOpenId(null)} onCopy={copy} onPin={pin} onRemove={remove} onSave={(c) => { setOpenId(null); onSave(c.text, guessLanguage(c.text, c.kind)) }} />
    </>
  )
}

function Detail({ clip, onClose, onCopy, onPin, onRemove, onSave }: {
  clip: ClipView | null; onClose: () => void; onCopy: (c: ClipView) => void; onPin: (c: ClipView) => void; onRemove: (c: ClipView) => void; onSave: (c: ClipView) => void
}): JSX.Element {
  // Conserva el último mientras se cierra (si no, la salida se ve vacía).
  const [last, setLast] = useState(clip)
  useEffect(() => { if (clip) setLast(clip) }, [clip])
  const c = clip ?? last
  if (!c) return <Modal open={false} onClose={onClose} title="" />
  const I = c.sensitive ? Lock : KIND_ICON[c.kind]
  const actions = c.sensitive ? [] : actionsFor(c.kind, c.text).filter((a) => !NOT_HERE.has(a.id))
  const copyAs = (label: string, text: string): void => { navigator.clipboard.writeText(text).then(() => toast(`Copiado como ${label}`), toastError) }
  return (
    <Modal open={!!clip} onClose={onClose} width={620} title={c.sensitive ? 'Texto oculto' : KIND_LABEL[c.kind]}
      subtitle={[c.app, ago(c.at), c.sensitive ? 'Parece una contraseña: no se muestra y se borra en un minuto' : plural(c.text.length, 'carácter', 'caracteres')].filter(Boolean).join(' · ')}
      footer={<>
        <span className="mr-auto flex">
          {!c.sensitive && <IconButton icon={c.pinned ? PushPinSlash : PushPin} label={c.pinned ? 'Desfijar' : 'Fijar'} onClick={() => onPin(c)} />}
          <IconButton icon={Trash} label="Borrar" onClick={() => onRemove(c)} />
        </span>
        {!c.sensitive && <Button icon={BookmarkSimple} onClick={() => onSave(c)}>Guardar</Button>}
        <Button variant="primary" icon={Copy} autoFocus onClick={() => { onCopy(c); onClose() }}>Copiar</Button>
      </>}>
      <pre className={cx('selectable max-h-[42vh] overflow-auto rounded-[10px] bg-well px-3 py-2.5 whitespace-pre-wrap break-words text-[12.5px] leading-[1.6]', catOf(c) === 'code' ? 'font-mono' : 'font-sans')}>{c.sensitive ? c.masked : c.text}</pre>
      {actions.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {actions.map((a) => <Button key={a.id} onClick={() => { Promise.resolve(a.run(c.text, (x) => { onClose(); openPlugin(x) })).catch(toastError) }}><a.icon size={14} />{a.label}</Button>)}
        </div>
      )}
      {!c.sensitive && (
        <div className="mt-4">
          <p className="mb-1.5 font-medium flex items-center gap-1.5"><I size={14} className="text-ink-3" />Copiar como</p>
          <div className="flex flex-wrap gap-1.5">
            {transformsFor(c.kind).map((t) => <Button key={t.id} className="h-7! px-2.5!" onClick={() => copyAs(t.label, t.apply(c.text))}>{t.label}</Button>)}
          </div>
        </div>
      )}
    </Modal>
  )
}
