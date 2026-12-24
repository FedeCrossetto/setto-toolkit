import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, At, BookmarkSimple, Code, FolderSimple, Image, Keyboard, Link, Lock, MagnifyingGlass, Plus, PushPin, TextAlignLeft, type Icon } from '@phosphor-icons/react'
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
import { at, cx, IconButton } from '../ui'
import { Popover } from '../ui/popover'

/**
 * Ventanita de Ctrl+Alt+V (`v2.html#picker`): textos guardados, lo copiado y las capturas.
 * Una fila de tarjetas con el contenido a la vista (← → para elegir) y una barra con el buscador.
 * Enter pega en la app de antes. La ventana, el atajo y el pegado están en electron/core/snippet-picker.ts.
 */
type Tab = 'all' | 'saved' | 'clips' | 'shots'
const TABS: { id: Tab; label: string }[] = [{ id: 'all', label: 'Todo' }, { id: 'saved', label: 'Guardados' }, { id: 'clips', label: 'Copiados' }, { id: 'shots', label: 'Capturas' }]

type Item =
  | { id: string; group: 'Guardados'; saved: Snippet }
  | { id: string; group: 'Copiados'; clip: ClipView }
  | { id: string; group: 'Capturas' | 'Copiados'; shot: CaptureLite }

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
  /** Escondida no dibuja nada: al volver a abrirse no asoma lo de antes. */
  const [shown, setShown] = useState(true)
  const openedAt = useRef(-Infinity)
  const load = useCallback(() => {
    loadSaved().then((d) => setSaved(d.snippets), () => setSaved([]))
    call<ClipView[]>('clipboard:history').then(setClips, () => setClips([]))
    call<string | null>('settings:get', 'snippets.auto_paste').then((v) => setAutoPaste(v !== '0'), () => undefined)
  }, [])
  useEffect(() => {
    const open = (): void => {
      setTurn((n) => n + 1); setShown(true); load()
      // Recién creada, puede llegar el aviso justo después de montarse: es la misma apertura y suena una vez.
      if (performance.now() - openedAt.current > 600) play('summon')
      openedAt.current = performance.now()
      requestAnimationFrame(() => requestAnimationFrame(() => window.api.send('snippet-picker:ready')))
    }
    const leave = (): void => { openedAt.current = -Infinity; setShown(false) }
    load()
    if (document.hasFocus()) open()   // el aviso llegó antes de que esto estuviera listo
    window.addEventListener('blur', leave)
    const off = window.api.on('snippet-picker:opened', open)
    return () => { window.removeEventListener('blur', leave); off() }
  }, [load])
  return shown ? <Panel key={turn} saved={saved} clips={clips} autoPaste={autoPaste} /> : <></>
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
  const [help, setHelp] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const helpBtn = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  /** Con las flechas la fila acompaña; con el mouse se queda quieta, si no se escaparía la tarjeta. */
  const follow = useRef(false)
  const mouse = useRef('')
  const query = useDebounced(q.trim(), 120)

  useEffect(() => {
    let alive = true
    const load = (): void => { call<CaptureQueryResult>('captures:query', { text: query, sort: 'new', limit: 24 }).then((r) => { if (alive) setShots(r.items) }, () => undefined) }
    load()
    // La captura recién sacada puede terminar de guardarse con la ventanita ya abierta.
    const off = window.api.on('captures:changed', load)
    return () => { alive = false; off() }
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
    // Al buscar, primero lo guardado; si no, lo fijado, lo último copiado (textos y capturas, por hora) y después el resto.
    if (words.length) return [...s.slice(0, 6), ...c.slice(0, 8), ...i.slice(0, 4)]
    const pinned = s.filter((x) => 'saved' in x && x.saved.pinned).slice(0, 3)
    const time = (x: Item): number => 'shot' in x ? x.shot.createdAt : 'clip' in x ? x.clip.at : 0
    const isPin = (x: Item): boolean => 'clip' in x && !!x.clip.pinned
    const recent = [...c.filter((x) => !isPin(x)), ...shots.map((x): Item => ({ id: `i:${x.id}`, group: 'Copiados', shot: x }))].sort((a, b) => time(b) - time(a)).slice(0, 12)
    return [...pinned, ...c.filter(isPin).slice(0, 4), ...recent, ...s.filter((x) => 'saved' in x && !x.saved.pinned).slice(0, 5)]
  }, [saved, clips, shots, q, tab])
  const current = Math.min(sel, items.length - 1)
  const it = items[current]

  const setTab = (t: Tab): void => { setTabState(t); setSel(0); strip.current?.scrollTo(0, 0); input.current?.focus() }
  const back = (): void => { setAs(null); setFilling(null); setError(''); setTimeout(() => input.current?.focus(), 0) }
  const close = (): void => { setLeaving(true); setTimeout(() => window.api.send('snippet-picker:close'), 110) }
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
    follow.current = true
    setSel(Math.max(0, Math.min(items.length - 1, current + by)))
  }
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [as?.i])
  useEffect(() => {
    const box = strip.current, card = box?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!box || !card || !follow.current) return
    follow.current = false
    box.scrollTo({ left: card.offsetLeft + card.offsetWidth / 2 - box.clientWidth / 2, behavior: document.documentElement.classList.contains('calm') ? 'auto' : 'smooth' })
  }, [current])
  /** El navegador repite el último movimiento cuando la fila se corre: sólo cuenta si el mouse se movió. */
  const hover = (e: React.MouseEvent, i: number): void => {
    const at = `${e.screenX},${e.screenY}`
    if (at === mouse.current) return
    const first = !mouse.current
    mouse.current = at
    if (!first && i !== current) setSel(i)
  }
  const openAs = (): void => {
    const text = plain(it)
    if (text) setAs({ text, list: transformsFor(it && 'clip' in it ? it.clip.kind : 'text'), i: 0 })
  }
  const result = as ? as.list[as.i]!.apply(as.text) : ''
  const key = (e: KeyboardEvent): void => {
    const n = Number(e.key)
    if (e.key === 'Escape') { e.preventDefault(); if (as || filling) back(); else if (marked.length) setMarked([]); else if (q) setQ(''); else close() }
    else if (filling) { if (e.key === 'Enter') { e.preventDefault(); pasteFilled(e.ctrlKey) } }
    else if (as) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back() }
      else if (e.key === 'Enter') { e.preventDefault(); run(() => paste(result, e.ctrlKey)) }
    }
    else if (e.ctrlKey && n >= 1 && n <= TABS.length) { e.preventDefault(); setTab(TABS[n - 1]!.id) }
    else if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); add() }
    // Con Shift o Ctrl las flechas siguen siendo del buscador.
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); move(e.key === 'ArrowRight' ? 1 : -1) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); openAs() }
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
  const view = filling ? 'fill' : as ? 'as' : 'list'
  // Las tarjetas entran una detrás de otra sólo al abrir; al buscar aparecen en el acto.
  const [entering, setEntering] = useState(true)
  useEffect(() => { if (loading) return; const t = setTimeout(() => setEntering(false), 900); return () => clearTimeout(t) }, [loading])

  // «Pegar como»: la marca de lo elegido se desliza.
  const mark = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (row && mark.current) { mark.current.style.height = `${row.offsetHeight}px`; mark.current.style.transform = `translateY(${row.offsetTop}px)` }
  }, [as])

  const verb = autoPaste ? 'pegar' : 'copiar'
  const outside = (e: React.PointerEvent): void => { if (!(e.target as Element).closest('[data-solid]')) close() }

  if (view !== 'list') return (
    <div className="h-screen grid place-items-center p-10" onPointerDown={outside}>
      <div data-solid role="dialog" aria-label={filling ? titleOf(filling) : 'Pegar como'} className={cx('deal pick-solid w-[640px] max-w-full max-h-full flex flex-col rounded-[20px] overflow-hidden', leaving && 'leaving')}>
        <header className="flex items-center gap-2 h-13 px-3 shrink-0">
          <IconButton icon={ArrowLeft} label="Volver" onClick={back} />
          <span className="text-[15px] font-medium truncate">{filling ? titleOf(filling) : 'Pegar como'}</span>
        </header>
        {filling ? <div className="min-h-0 overflow-y-auto px-5 pb-4 pt-1"><FillFields s={filling} values={values} onChange={setValues} /></div> : as && (
          <div className="flex px-2 pb-2 gap-2 h-[270px] min-h-0">
            <div ref={list} className="w-52 shrink-0 overflow-y-auto">
              <div role="listbox" aria-label="Pegar como" className="relative">
                <span ref={mark} aria-hidden className="pick-mark" />
                {as.list.map((t, i) => (
                  <button key={t.id} type="button" role="option" aria-selected={i === as.i} tabIndex={-1} onMouseMove={() => { if (i !== as.i) setAs({ ...as, i }) }} onClick={() => run(() => paste(result, false))}
                    className="relative w-full h-9 px-3 text-left truncate">{t.label}</button>
                ))}
              </div>
            </div>
            <pre className="fade flex-1 min-w-0 overflow-auto rounded-xl bg-well px-4 py-3 whitespace-pre-wrap break-words font-mono text-[12px] leading-[1.6] text-ink-2">{result.slice(0, 5000)}</pre>
          </div>
        )}
        <footer role="status" className="flex items-center justify-end gap-4 h-10 px-4 shrink-0 border-t border-line text-[12px] text-ink-3">
          {error ? <span className="fade truncate text-red" title={error}>{error}</span> : <><Key k="Esc">volver</Key><Key k="Enter">{verb}</Key></>}
        </footer>
      </div>
    </div>
  )

  return (
    <div role="dialog" aria-label="Pegar un texto" onPointerDown={outside} className={cx('h-screen flex flex-col items-center justify-center gap-1', leaving && 'leaving', entering && 'entering')}>
      <div ref={strip} onWheel={(e) => { if (!e.deltaX) strip.current?.scrollBy({ left: e.deltaY }) }} className="pick-strip w-full overflow-x-auto overflow-y-hidden">
        <div id="picker-list" role="listbox" aria-label="Textos y capturas" aria-orientation="horizontal" className="relative w-max min-w-full flex justify-center gap-3 px-14 pt-8 pb-9">
          {items.map((x, i) => (
            <div key={x.id} data-solid style={at(i)} className={cx('deal shrink-0', i > 0 && x.group !== items[i - 1]?.group && 'ml-4')}>
              <Card it={x} on={i === current} order={marked.findIndex((m) => m.id === x.id) + 1} onHover={(e) => hover(e, i)} onClick={(e) => { setSel(i); choose(x, e.ctrlKey) }} />
            </div>
          ))}
          {!items.length && !loading && (
            <div data-solid className="deal pick-solid grid place-items-center w-[330px] h-[172px] rounded-[18px] text-center text-ink-3">
              <span>
                {q ? `No hay nada con «${q}».` : tab === 'saved' ? 'Todavía no guardaste textos.' : tab === 'shots' ? 'Las capturas aparecen acá.' : 'Lo que copies aparece acá.'}
                {tab !== 'shots' && tab !== 'clips' && <><br /><button type="button" onClick={add} className="mt-1.5 font-medium text-ink hover:underline">Guardar un texto nuevo</button></>}
              </span>
            </div>
          )}
          {loading && <div className="h-[172px]" />}
        </div>
      </div>

      <div data-solid className="deal pick-solid flex items-center gap-2 h-12 max-w-[calc(100%-48px)] pl-4 pr-2 rounded-full">
        <MagnifyingGlass size={16} className="text-ink-3 shrink-0" />
        <input ref={input} autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); strip.current?.scrollTo(0, 0) }} placeholder="Escribí para buscar" aria-label="Buscar" spellCheck={false}
          role="combobox" aria-expanded="true" aria-controls="picker-list" aria-activedescendant={it ? `pick-${it.id}` : undefined}
          className="w-52 min-w-20 h-full bg-transparent outline-none text-[14.5px] placeholder:text-ink-3" />
        <span aria-hidden className="w-px h-5 bg-line-strong shrink-0" />
        <div role="status" className={error || marked.length ? 'flex items-center gap-3 px-2 min-w-0 text-[12.5px] text-ink-2' : 'sr-only'}>
          {error ? <span className="fade truncate text-red" title={error}>{error}</span>
            : marked.length > 0 && <><b className="font-medium text-ink whitespace-nowrap">{marked.length} {marked.length === 1 ? 'marcada' : 'marcadas'}</b><Key k="Enter">pega la 1ª</Key></>}
        </div>
        {!error && !marked.length && (
          <div role="tablist" aria-label="Qué mostrar" className="flex items-center gap-0.5 shrink-0">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} tabIndex={-1} onClick={() => setTab(t.id)}
                className={cx('h-8 px-3 rounded-full text-[12.5px] transition-colors', tab === t.id ? 'bg-ink text-card font-medium' : 'text-ink-3 hover:text-ink')}>{t.label}</button>
            ))}
          </div>
        )}
        <span aria-hidden className="w-px h-5 bg-line-strong shrink-0" />
        <IconButton icon={Plus} label="Guardar un texto nuevo (Ctrl+N)" tabIndex={-1} onClick={add} className="rounded-full!" />
        <IconButton ref={helpBtn} icon={Keyboard} label="Atajos" tabIndex={-1} aria-expanded={help} onClick={() => setHelp((v) => !v)} className="rounded-full! -ml-1.5" />
        {help && (
          <Popover anchor={helpBtn} align="end" width={252} onClose={() => { setHelp(false); setTimeout(() => input.current?.focus(), 0) }}>
            <div data-solid className="px-2.5 py-1.5 text-[12.5px] text-ink-2">
              {HELP.map(([k, what]) => <p key={k} className="flex items-center h-7"><span className="flex-1">{what}</span><Keys k={k} /></p>)}
            </div>
          </Popover>
        )}
      </div>
    </div>
  )
}

const HELP: [string, string][] = [['← →', 'Elegir'], ['Enter', 'Pegar'], ['Ctrl Enter', 'Sólo copiar'], ['↓', 'Pegar como…'], ['Shift Enter', 'Marcar varias'], ['Tab', 'Cambiar de lista'], ['Ctrl N', 'Texto nuevo'], ['Esc', 'Cerrar']]

const Keys = ({ k }: { k: string }): JSX.Element => <span className="flex gap-0.5">{k.split(' ').map((x) => <kbd key={x} className="kbd">{x}</kbd>)}</span>
const Key = ({ k, children }: { k: string; children: ReactNode }): JSX.Element => <span className="flex items-center gap-1.5 whitespace-nowrap"><span>{children}</span><Keys k={k} /></span>

/** Nombre e ícono de lo copiado: un enlace, código, una carpeta… */
const KIND: Partial<Record<ClipView['kind'], [Icon, string]>> = { url: [Link, 'Enlace'], email: [At, 'Correo'], path: [FolderSimple, 'Ruta'], code: [Code, 'Código'], sql: [Code, 'SQL'], json: [Code, 'JSON'], stacktrace: [Code, 'Error'] }
const MONO = new Set<ClipView['kind']>(['code', 'sql', 'json', 'stacktrace', 'path', 'guid', 'jwt'])
const HEX = /^#(?:[\da-f]{3}|[\da-f]{6})$/i

function Card({ it, on, order, onHover, onClick }: { it: Item; on: boolean; order: number; onHover: (e: React.MouseEvent) => void; onClick: (e: React.MouseEvent) => void }): JSX.Element {
  const clip = 'clip' in it ? it.clip : null, saved = 'saved' in it ? it.saved : null, shot = 'shot' in it ? it.shot : null
  const color = clip && !clip.sensitive && HEX.test(clip.text.trim()) ? clip.text.trim() : null
  const [I, name] = saved ? [BookmarkSimple, 'Guardado'] as const : shot ? [Image, 'Captura'] as const : color ? [null, 'Color'] as const : clip?.sensitive ? [Lock, 'Privado'] as const : (clip && KIND[clip.kind]) ?? [TextAlignLeft, 'Texto'] as const
  const text = clip ? (clip.sensitive ? clip.masked ?? '' : clip.text) : saved ? textOf(saved) : ''
  const mono = clip ? !clip.sensitive && MONO.has(clip.kind) : !!saved && saved.language !== 'plaintext' && saved.language !== 'markdown'
  /** Lo corto va más grande: se lee de un vistazo y la tarjeta no queda vacía. */
  const short = !saved && !text.trim().includes('\n') && text.trim().length <= 40
  const when = clip ? ago(clip.at) : shot ? ago(shot.createdAt) : ''
  const label = saved ? titleOf(saved) : shot ? shot.title || 'Captura' : oneLine(text, 80)
  return (
    <button id={`pick-${it.id}`} type="button" role="option" aria-selected={on} aria-label={`${name}: ${label}`} tabIndex={-1} onMouseMove={onHover} onClick={onClick} className="pick-card pick-solid">
      {shot ? <img src={thumbUrl(shot.file)} alt="" draggable={false} className="w-full flex-1 min-h-0 object-cover object-top border-b border-line" />
        : color ? <span className="w-full flex-1 min-h-0 border-b border-line" style={{ background: color }} />
        : <span className="flex-1 min-h-0 w-full px-3.5 pt-3 overflow-hidden">
          {saved && <span className="block truncate mb-1 text-[13.5px] font-semibold">{titleOf(saved)}</span>}
          <span className={cx('pick-text', mono ? cx('font-mono leading-[1.55]', short ? 'text-[13px]' : 'text-[11px]') : short ? 'text-[16px] leading-[1.4] font-medium tracking-[-0.01em]' : 'text-[12.5px] leading-[1.5]', saved && 'text-ink-2')}>{text.trim().slice(0, 420)}</span>
        </span>}
      <span className="flex items-center gap-1.5 w-full h-9 px-3.5 shrink-0 text-[11.5px] text-ink-3">
        {I && <I size={13} className="shrink-0" />}
        <span className="truncate flex-1 text-left">{color ?? (shot ? label : name)}</span>
        {(clip?.pinned || saved?.pinned) && <PushPin size={11} weight="fill" className="shrink-0" />}
        {order > 0 ? <span className="grid place-items-center w-[18px] h-[18px] rounded-full bg-ink text-card text-[10.5px] font-semibold tabular-nums shrink-0">{order}</span>
          : on ? <kbd className="kbd fade shrink-0">Enter</kbd> : when && <span className="shrink-0">{when}</span>}
      </span>
    </button>
  )
}
