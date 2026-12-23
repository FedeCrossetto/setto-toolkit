import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, BookmarkSimple, ClipboardText, Image, Lock, MagnifyingGlass, Plus, PushPin } from '@phosphor-icons/react'
import { transformsFor, type ClipView } from '../../src/core/clip-utils'
import { foldText } from '../../src/plugins/captures/clip-search'
import { thumbUrl, type CaptureLite, type CaptureQueryResult } from '../../src/plugins/captures/types'
import type { Snippet } from '../../src/plugins/snippets/types'
import { ago } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import { call, errText } from '../lib/ipc'
import { useLook } from '../lib/look'
import { askFor, fill, lastValues, listSaved, loadSaved, markUsed, oneLine, textOf, titleOf } from '../lib/saved'
import { play } from '../lib/sound'
import { FillFields } from '../modules/clipboard/Fill'
import { cx, IconButton, Tabs } from '../ui'

/**
 * Ventanita de Ctrl+Alt+V (`v2.html#picker`): textos guardados, lo copiado y las capturas.
 * Enter pega en la app de antes. La ventana, el atajo y el pegado están en electron/core/snippet-picker.ts.
 */
type Tab = 'all' | 'saved' | 'clips' | 'shots'
const TABS: { id: Tab; label: string }[] = [{ id: 'all', label: 'Todo' }, { id: 'saved', label: 'Guardados' }, { id: 'clips', label: 'Copiados' }, { id: 'shots', label: 'Capturas' }]

type Item =
  | { id: string; group: 'Guardados'; saved: Snippet }
  | { id: string; group: 'Copiados'; clip: ClipView }
  | { id: string; group: 'Capturas'; shot: CaptureLite }

/** Texto para transformar o poner en una secuencia; null si no se puede (imagen o contraseña). */
const plain = (it: Item | undefined): string | null =>
  !it || 'shot' in it ? null : 'clip' in it ? (it.clip.sensitive ? null : it.clip.text) : askFor(it.saved).length ? null : textOf(it.saved)

export function Picker(): JSX.Element {
  useLook()
  const [saved, setSaved] = useState<Snippet[] | null>(null)
  const [clips, setClips] = useState<ClipView[] | null>(null)
  const [autoPaste, setAutoPaste] = useState(true)
  /** Cambia en cada apertura: se empieza siempre de cero, sin recargar la ventana. */
  const [turn, setTurn] = useState(0)
  const load = useCallback(() => {
    loadSaved().then((d) => setSaved(d.snippets), () => setSaved([]))
    call<ClipView[]>('clipboard:history').then(setClips, () => setClips([]))
    call<string | null>('settings:get', 'snippets.auto_paste').then((v) => setAutoPaste(v !== '0'), () => undefined)
  }, [])
  useEffect(() => {
    load()
    const reset = (): void => setTurn((n) => n + 1)
    window.addEventListener('blur', reset)
    const off = window.api.on('snippet-picker:opened', () => { reset(); load(); play('pop') })
    return () => { window.removeEventListener('blur', reset); off() }
  }, [load])
  return <Panel key={turn} saved={saved} clips={clips} autoPaste={autoPaste} />
}

function Panel({ saved, clips, autoPaste }: { saved: Snippet[] | null; clips: ClipView[] | null; autoPaste: boolean }): JSX.Element {
  const [q, setQ] = useState('')
  const [tab, setTabState] = useState<Tab>('all')
  const [shots, setShots] = useState<CaptureLite[]>([])
  const [sel, setSel] = useState(0)
  /** Con su texto: se pueden marcar en una pestaña y seguir en otra. */
  const [marked, setMarked] = useState<{ id: string; text: string }[]>([])
  const [filling, setFilling] = useState<Snippet | null>(null)
  const [values, setValues] = useState<Record<string, string>>({})
  /** «Pegar como»: el texto elegido y la transformación marcada. */
  const [as, setAs] = useState<{ text: string; list: ReturnType<typeof transformsFor>; i: number } | null>(null)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const query = useDebounced(q.trim(), 120)

  useEffect(() => {
    let alive = true
    call<CaptureQueryResult>('captures:query', { text: query, sort: 'new', limit: 24 }).then((r) => { if (alive) setShots(r.items) }, () => undefined)
    return () => { alive = false }
  }, [query])

  const items = useMemo((): Item[] => {
    const words = foldText(q.trim()).split(/\s+/).filter(Boolean)
    const hit = (c: ClipView): boolean => !words.length || (!c.sensitive && words.every((w) => foldText(`${c.text} ${c.app ?? ''}`).includes(w)))
    const found = (clips ?? []).filter(hit)
    const s = listSaved(saved ?? [], q).map((x): Item => ({ id: `s:${x.id}`, group: 'Guardados', saved: x }))
    const c = [...found.filter((x) => x.pinned), ...found.filter((x) => !x.pinned)].slice(0, 60).map((x): Item => ({ id: `c:${x.id}`, group: 'Copiados', clip: x }))
    const i = shots.map((x): Item => ({ id: `i:${x.id}`, group: 'Capturas', shot: x }))
    if (tab === 'saved') return s
    if (tab === 'clips') return c
    if (tab === 'shots') return i
    return [...s.slice(0, 5), ...c.slice(0, 8), ...i.slice(0, 4)]
  }, [saved, clips, shots, q, tab])
  const current = Math.min(sel, items.length - 1)
  const it = items[current]

  const setTab = (t: Tab): void => { setTabState(t); setSel(0); list.current?.scrollTo(0, 0); input.current?.focus() }
  const back = (): void => { setAs(null); setFilling(null); setError(''); setTimeout(() => input.current?.focus(), 0) }
  const close = (): void => window.api.send('snippet-picker:close')
  const add = (): void => { window.api.send('app:open-in-main', { pluginId: 'snippets', action: 'new' }); close() }

  // ── Pegar ──────────────────────────────────────────────────────────────────
  const run = (fn: () => Promise<unknown>): void => { setError(''); fn().then(() => play('copy'), (e) => { setError(errText(e)); play('error') }) }
  const paste = (text: string, copyOnly: boolean): Promise<unknown> => call('snippet-picker:paste', text, autoPaste && !copyOnly)
  const pasteCopied = (copyOnly: boolean): Promise<unknown> => call('snippet-picker:paste-current', autoPaste && !copyOnly)
  const choose = (x: Item, copyOnly: boolean): void => {
    if ('shot' in x) run(() => call('captures:copy', x.shot.id).then(() => pasteCopied(copyOnly)))
    else if ('clip' in x) run(() => (x.clip.sensitive ? call('clipboard:copy', x.clip.id).then(() => pasteCopied(copyOnly)) : paste(x.clip.text, copyOnly)))
    else if (askFor(x.saved).length) { setValues(lastValues(x.saved)); setFilling(x.saved) }
    else run(() => paste(textOf(x.saved), copyOnly).then(() => markUsed(x.saved.id)))
  }
  const pasteFilled = (copyOnly: boolean): void => { if (filling) run(() => paste(fill(filling, values), copyOnly).then(() => markUsed(filling.id))) }
  /** El primero se pega ahora; los demás, de a uno con el atajo «siguiente». */
  const pasteMarked = (): void => {
    run(async () => { await call('clipboard:queue-set', marked.map(({ text }) => ({ text }))); await call('clipboard:queue-advance'); await pasteCopied(false) })
  }

  // ── Teclado ────────────────────────────────────────────────────────────────
  const move = (by: number): void => {
    if (as) { setAs({ ...as, i: Math.max(0, Math.min(as.list.length - 1, as.i + by)) }); return }
    setSel(Math.max(0, Math.min(items.length - 1, current + by)))
  }
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [current, as?.i])
  const openAs = (): void => {
    const text = plain(it)
    if (text) setAs({ text, list: transformsFor(it && 'clip' in it ? it.clip.kind : 'text'), i: 0 })
  }
  const result = as ? as.list[as.i]!.apply(as.text) : ''
  const key = (e: KeyboardEvent): void => {
    const atEnd = (input.current?.selectionStart ?? 0) >= q.length
    const n = Number(e.key)
    if (e.key === 'Escape') { e.preventDefault(); if (as || filling) back(); else if (marked.length) setMarked([]); else if (q) setQ(''); else close() }
    else if (filling) { if (e.key === 'Enter') { e.preventDefault(); pasteFilled(e.ctrlKey) } }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
    else if (as) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); back() }
      else if (e.key === 'Enter') { e.preventDefault(); run(() => paste(result, e.ctrlKey)) }
    }
    else if (e.ctrlKey && n >= 1 && n <= TABS.length) { e.preventDefault(); setTab(TABS[n - 1]!.id) }
    else if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); add() }
    else if (e.key === 'ArrowRight' && atEnd) { e.preventDefault(); openAs() }
    else if (e.key === 'Tab') { e.preventDefault(); setTab(TABS[(TABS.findIndex((t) => t.id === tab) + (e.shiftKey ? TABS.length - 1 : 1)) % TABS.length]!.id) }
    else if (e.key === 'Enter') {
      e.preventDefault()
      const text = plain(it)
      if (e.shiftKey) { if (it && text) setMarked((m) => (m.some((x) => x.id === it.id) ? m.filter((x) => x.id !== it.id) : [...m, { id: it.id, text }])) }
      else if (marked.length) pasteMarked()
      else if (it) choose(it, e.ctrlKey)
    }
  }
  const onKey = useRef(key)
  onKey.current = key
  useEffect(() => {
    const f = (e: KeyboardEvent): void => onKey.current(e)
    const focus = (): void => input.current?.focus()
    window.addEventListener('keydown', f); window.addEventListener('focus', focus)
    return () => { window.removeEventListener('keydown', f); window.removeEventListener('focus', focus) }
  }, [])

  const loading = !saved || !clips
  return (
    <div className="h-screen p-4 pb-6">
      <div role="dialog" aria-label="Pegar un texto" className="h-full flex flex-col p-1.5 rounded-[18px] bg-canvas border border-line-strong shadow-[0_12px_22px_-10px_rgb(0_0_0/0.3)]">
        {as || filling ? (
          <header className="flex items-center gap-2 h-11 px-1 shrink-0">
            <IconButton icon={ArrowLeft} label="Volver" onClick={back} />
            <span className="font-medium truncate">{filling ? titleOf(filling) : 'Pegar como'}</span>
          </header>
        ) : (
          <header className="flex items-center gap-2.5 h-11 pl-3 pr-1 shrink-0">
            <MagnifyingGlass size={16} className="text-ink-3 shrink-0" />
            <input ref={input} autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0) }} placeholder="Buscar un texto o una captura…" aria-label="Buscar" spellCheck={false}
              role="combobox" aria-expanded="true" aria-controls="picker-list" aria-activedescendant={it ? `pick-${it.id}` : undefined}
              className="flex-1 min-w-0 h-full bg-transparent outline-none text-[14px] placeholder:text-ink-3" />
            <Tabs label="Qué mostrar" value={tab} onChange={setTab} items={TABS} />
            <IconButton icon={Plus} label="Guardar un texto nuevo (Ctrl+N)" onClick={add} />
          </header>
        )}

        <section className="card flex-1 min-h-0 flex overflow-hidden">
          {filling ? <div className="flex-1 overflow-y-auto p-4"><FillFields s={filling} values={values} onChange={setValues} /></div> : as ? (
            <>
              <div ref={list} role="listbox" aria-label="Pegar como" className="w-56 shrink-0 overflow-y-auto p-1.5 border-r border-line">
                {as.list.map((t, i) => (
                  <button key={t.id} type="button" role="option" aria-selected={i === as.i} tabIndex={-1} onMouseMove={() => { if (i !== as.i) setAs({ ...as, i }) }} onClick={() => run(() => paste(result, false))}
                    className={cx('w-full h-9 px-2.5 rounded-lg text-left truncate', i === as.i && 'bg-well')}>{t.label}</button>
                ))}
              </div>
              <pre className="flex-1 overflow-auto px-4 py-3 whitespace-pre-wrap break-words font-mono text-[12px] leading-[1.6] text-ink-2">{result.slice(0, 5000)}</pre>
            </>
          ) : (
            <div ref={list} id="picker-list" role="listbox" aria-label="Textos y capturas" className="flex-1 overflow-y-auto p-1.5">
              {items.map((x, i) => (
                <div key={x.id}>
                  {tab === 'all' && x.group !== items[i - 1]?.group && <p className="px-2.5 pt-2 pb-1 text-[11.5px] text-ink-3">{x.group}</p>}
                  <Row it={x} on={i === current} order={marked.findIndex((m) => m.id === x.id) + 1} onHover={() => { if (i !== current) setSel(i) }} onClick={(e) => { setSel(i); choose(x, e.ctrlKey) }} />
                </div>
              ))}
              {!items.length && !loading && (
                <div className="h-full grid place-items-center text-center text-ink-3">
                  <span className="fade">
                    {q ? `No hay nada con «${q}».` : tab === 'saved' ? 'Todavía no guardaste textos.' : 'Lo que copies aparece acá.'}
                    {tab !== 'shots' && tab !== 'clips' && <><br /><button type="button" onClick={add} className="mt-1.5 font-medium text-blue hover:underline">Guardar un texto nuevo</button></>}
                  </span>
                </div>
              )}
            </div>
          )}
        </section>

        <footer role="status" className="flex items-center gap-4 h-8 px-2.5 pt-1 shrink-0 text-[11.5px] text-ink-3">
          {error ? <span className="fade truncate text-red" title={error}>{error}</span>
            : marked.length ? <><Key k="Enter">pega el 1º de {marked.length}; el resto, con el atajo de secuencia</Key><Key k="Esc">desmarca</Key></>
            : <>
              <Key k="Enter">{autoPaste ? 'pega' : 'copia'}</Key>
              {autoPaste && <Key k="Ctrl Enter">sólo copia</Key>}
              {!as && !filling && plain(it) && <><Key k="→">pegar como</Key><Key k="Shift Enter">marca varios</Key></>}
              <span className="flex-1" /><Key k="Esc">{as || filling ? 'vuelve' : 'cierra'}</Key>
            </>}
        </footer>
      </div>
    </div>
  )
}

const Key = ({ k, children }: { k: string; children: ReactNode }): JSX.Element => (
  <span className="flex items-center gap-1.5 whitespace-nowrap"><span className="flex gap-0.5">{k.split(' ').map((x) => <kbd key={x} className="kbd">{x}</kbd>)}</span><span>{children}</span></span>
)

function Row({ it, on, order, onHover, onClick }: { it: Item; on: boolean; order: number; onHover: () => void; onClick: (e: React.MouseEvent) => void }): JSX.Element {
  const [I, title, detail, side, pinned] =
    'saved' in it ? [BookmarkSimple, titleOf(it.saved), oneLine(textOf(it.saved), 120), '', it.saved.pinned] as const
    : 'clip' in it ? [it.clip.sensitive ? Lock : ClipboardText, it.clip.sensitive ? it.clip.masked : oneLine(it.clip.text, 200), '', ago(it.clip.at), it.clip.pinned] as const
    : [Image, it.shot.title || 'Captura', '', ago(it.shot.createdAt), false] as const
  return (
    <button id={`pick-${it.id}`} type="button" role="option" aria-selected={on} tabIndex={-1} onMouseMove={onHover} onClick={onClick}
      className={cx('w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-left', on && 'bg-well')}>
      {order ? <span className="grid place-items-center w-4 h-4 rounded-[4px] bg-ink text-card text-[10px] font-semibold tabular-nums shrink-0">{order}</span>
        : 'shot' in it ? <img src={thumbUrl(it.shot.file)} alt="" className="w-9 h-6 rounded-[4px] border border-line object-cover object-top shrink-0" />
        : <I size={15} className="text-ink-3 shrink-0" />}
      <span className={cx('truncate', detail && 'shrink-0 max-w-[45%]')}>{title}</span>
      <span className="flex-1 min-w-0 truncate text-ink-3">{detail}</span>
      {pinned && <PushPin size={11} weight="fill" className="text-ink-3 shrink-0" />}
      {side && <span className="text-[11.5px] text-ink-3 shrink-0">{side}</span>}
    </button>
  )
}
