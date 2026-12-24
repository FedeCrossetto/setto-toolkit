import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, MotionConfig } from 'framer-motion'
import { ArrowSquareOut, Check, ClipboardText, Image, Key, MagnifyingGlass, PaperPlaneTilt, PushPin, PushPinSlash, User } from '@phosphor-icons/react'
import type { ClipView } from '../../src/core/clip-utils'
import { foldText } from '../../src/plugins/captures/clip-search'
import { thumbUrl, type CaptureLite, type CaptureQueryResult } from '../../src/plugins/captures/types'
import { credentialsApi, loadLocalCredentialList } from '../../src/plugins/credentials/data'
import type { Credential } from '../../src/plugins/credentials/types'
import { ago } from '../lib/format'
import { useDebounced } from '../lib/hooks'
import { call, errText } from '../lib/ipc'
import { useLook } from '../lib/look'
import { play } from '../lib/sound'
import { Logo } from '../modules/passwords/Logo'
import { at, cx, IconButton, Mark, Tabs } from '../ui'

type Tab = 'text' | 'shots' | 'keys'
type Bump = 'text' | 'image' | 'video'
interface DockState { expanded: boolean; pinned: boolean; shortcut: string | null; pad: { top: number; bottom: number; edge: number; outer: number } }

const TABS: { id: Tab; label: string; module: string; find: string }[] = [
  { id: 'text', label: 'Textos', module: 'clipboard', find: 'Buscar en lo copiado…' },
  { id: 'shots', label: 'Capturas', module: 'captures', find: 'Buscar capturas…' },
  { id: 'keys', label: 'Claves', module: 'credentials', find: 'Buscar claves…' },
]
const TAB_KEY = 'setto2:widget-tab'
const HOVER_MS = 220
const BUMP_MS = 1700
/** Lo que tarda en acomodarse el cuadradito después de cerrar el panel. */
const SETTLE_MS = 900
const EASE = [0.22, 1, 0.36, 1] as const

/** Arrastrar la ventana desde un elemento. `moved` distingue el arrastre del clic. */
function useDrag() {
  const start = useRef<{ x: number; y: number } | null>(null)
  const moved = useRef(false)
  return {
    moved,
    bind: {
      onPointerDown: (e: React.PointerEvent<HTMLElement>): void => {
        if (e.button !== 0) return
        moved.current = false
        start.current = { x: e.screenX, y: e.screenY }
        e.currentTarget.setPointerCapture(e.pointerId)
        window.api.send('dock:move', 'start')
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>): void => {
        if (!start.current) return
        if (Math.hypot(e.screenX - start.current.x, e.screenY - start.current.y) > 4) moved.current = true
        if (moved.current) window.api.send('dock:move', 'move')
      },
      onLostPointerCapture: (): void => { start.current = null; window.api.send('dock:move', 'end') },
    },
  }
}

export function Widget(): JSX.Element | null {
  const { motion: moves } = useLook()
  const [st, setSt] = useState<DockState | null>(null)
  useEffect(() => {
    call<DockState>('dock:state').then(setSt, () => undefined)
    return window.api.on('dock:state', (s) => setSt(s as DockState))
  }, [])
  if (!st) return null
  return (
    <MotionConfig reducedMotion={moves ? 'user' : 'always'}>
      <AnimatePresence initial={false}>
        {st.expanded ? <Panel key="panel" st={st} /> : <Tile key="tile" top={st.pad.top} />}
      </AnimatePresence>
    </MotionConfig>
  )
}

/** Cerrado: un cuadradito con la marca. Al copiar algo se ensancha un momento y lo dice. */
function Tile({ top }: { top: number }): JSX.Element {
  const drag = useDrag()
  const [bump, setBump] = useState<Bump | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const hover = useRef<ReturnType<typeof setTimeout>>()
  const born = useRef(performance.now())
  useEffect(() => window.api.on('dock:bump', (p) => {
    const kind = (p as { kind?: string } | undefined)?.kind
    setBump(kind === 'image' || kind === 'video' ? kind : 'text')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setBump(null), BUMP_MS)
  }), [])
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(hover.current) }, [])
  const open = (): void => { clearTimeout(hover.current); window.api.send('dock:expand') }
  return (
    <div className="fixed inset-x-0 flex justify-center" style={{ top }}>
      {/* La entrada espera a que main achique la ventana: antes se vería corrido. */}
      <motion.button type="button" aria-label="Abrir el widget de Setto" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1, transition: { delay: 0.4, duration: 0.2 } }} exit={{ opacity: 0, transition: { duration: 0.08 } }}
        {...drag.bind}
        onMouseEnter={() => {
          clearTimeout(hover.current)
          // Al cerrarse el panel puede aparecer justo bajo el mouse: eso no es pedir que se abra.
          if (performance.now() - born.current > SETTLE_MS) hover.current = setTimeout(open, HOVER_MS)
        }}
        onMouseMove={(e) => { if (e.buttons) clearTimeout(hover.current) }}
        onMouseLeave={() => clearTimeout(hover.current)}
        onClick={() => { if (!drag.moved.current) open() }}
        className="flex items-center h-10 p-[3px] rounded-[12px] bg-card border border-line shadow-[0_3px_10px_-2px_rgb(0_0_0/0.18)]">
        <Mark size={32} />
        <AnimatePresence>
          {bump && (
            <motion.span role="status" initial={{ width: 0, opacity: 0 }} animate={{ width: 'auto', opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.28, ease: EASE }}
              className="overflow-hidden whitespace-nowrap text-[12px] font-medium text-ink-2">
              <span className="block pl-2 pr-1.5">{bump === 'image' ? 'Captura lista' : bump === 'video' ? 'Video listo' : 'Copiado'}</span>
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
    </div>
  )
}

/** Una fila cualquiera, para que el teclado y los botones hagan lo mismo en las tres pestañas. */
interface Row { id: string; copy: () => Promise<unknown>; paste: () => Promise<unknown> }

function Panel({ st }: { st: DockState }): JSX.Element {
  const drag = useDrag()
  const [tab, setTabState] = useState<Tab>(() => TABS.find((t) => t.id === localStorage.getItem(TAB_KEY))?.id ?? 'text')
  const [q, setQ] = useState('')
  const query = useDebounced(q, 140)
  const [clips, setClips] = useState<ClipView[] | null>(null)
  const [shots, setShots] = useState<CaptureLite[] | null>(null)
  const [keys, setKeys] = useState<Credential[] | null>(null)
  const [sel, setSel] = useState(0)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const flash = useRef<ReturnType<typeof setTimeout>>()
  const info = TABS.find((t) => t.id === tab)!

  const setTab = (t: Tab): void => { localStorage.setItem(TAB_KEY, t); setTabState(t); setSel(0); setError(''); list.current?.scrollTo(0, 0) }
  const fail = useCallback((e: unknown) => setError(errText(e)), [])

  const load = useCallback(() => {
    if (tab === 'text') call<ClipView[]>('clipboard:history').then(setClips, fail)
    if (tab === 'shots') call<CaptureQueryResult>('captures:query', { text: query, sort: 'new', limit: 30 }).then((r) => setShots(r.items), fail)
    if (tab === 'keys') Promise.all([credentialsApi.top(200), loadLocalCredentialList()]).then(([top, all]) => {
      const seen = new Set(top.map((c) => c.id))
      setKeys([...top, ...all.items.filter((c) => !seen.has(c.id))])
    }).catch(fail)
  }, [tab, query, fail])
  useEffect(() => { load(); const t = setInterval(load, 2500); return () => clearInterval(t) }, [load])
  useEffect(() => { setSel(0) }, [query])
  useEffect(() => () => clearTimeout(flash.current), [])
  // Abierto con el atajo la ventana toma el foco: directo a escribir.
  useEffect(() => {
    const focus = (): void => input.current?.focus()
    if (document.hasFocus()) focus()
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [])

  const hit = useCallback((s: string): boolean => foldText(s).includes(foldText(query.trim())), [query])
  const texts = useMemo(() => {
    const all = (clips ?? []).filter((c) => (query.trim() ? !c.sensitive && hit(`${c.text} ${c.app ?? ''}`) : true))
    return [...all.filter((c) => c.pinned), ...all.filter((c) => !c.pinned)].slice(0, 60)
  }, [clips, query, hit])
  const creds = useMemo(() => (keys ?? []).filter((c) => hit(`${c.nombre} ${c.usuario ?? ''} ${c.categoria ?? ''}`)).slice(0, 60), [keys, hit])

  const copyKey = async (id: string, what: 'copyPassword' | 'copyUsername'): Promise<void> => {
    const r = await credentialsApi[what](id)
    if (r.ok) return
    // Con PIN: se pide en la ventana principal, que después copia.
    if (r.locked) { window.api.send('app:open-in-main', { pluginId: 'credentials', action: what === 'copyPassword' ? 'copy-password' : 'copy-username', payload: id }); window.api.send('dock:collapse'); throw new Error('Desbloqueá las claves en Setto') }
    throw new Error(r.error)
  }
  const pasteCurrent = (): Promise<unknown> => call('dock:paste', { current: true })
  const rows: Row[] = tab === 'text' ? texts.map((c) => ({ id: c.id, copy: () => call('clipboard:copy', c.id), paste: () => call('dock:paste', { clipId: c.id }) }))
    : tab === 'shots' ? (shots ?? []).map((c) => ({ id: c.id, copy: () => call('captures:copy', c.id), paste: () => call('captures:copy', c.id).then(pasteCurrent) }))
    : creds.map((c) => ({ id: c.id, copy: () => copyKey(c.id, 'copyPassword'), paste: () => copyKey(c.id, 'copyPassword').then(pasteCurrent) }))

  const run = (id: string, fn: () => Promise<unknown>, after?: () => void): void => {
    setError('')
    fn().then(() => {
      setDone(id); play('copy')
      clearTimeout(flash.current)
      flash.current = setTimeout(() => setDone(null), 1300)
      load(); after?.()
    }, fail)
  }
  const current = Math.min(sel, rows.length - 1)
  const move = (by: number): void => {
    const n = Math.max(0, Math.min(rows.length - 1, current + by))
    setSel(n)
    list.current?.querySelector(`[data-i="${n}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  const key = (e: KeyboardEvent): void => {
    const cols = tab === 'shots' ? 2 : 1
    const n = Number(e.key)
    if (e.key === 'Escape') { e.preventDefault(); if (q) setQ(''); else close() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(cols) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-cols) }
    else if (cols > 1 && !q && e.key === 'ArrowRight') { e.preventDefault(); move(1) }
    else if (cols > 1 && !q && e.key === 'ArrowLeft') { e.preventDefault(); move(-1) }
    else if (e.ctrlKey && n >= 1 && n <= TABS.length) { e.preventDefault(); setTab(TABS[n - 1]!.id) }
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      const r = rows[current]
      e.preventDefault()
      // Con teclado se cierra al copiar: el foco vuelve a la app y alcanza con Ctrl+V.
      if (r) run(r.id, e.ctrlKey ? r.paste : r.copy, e.ctrlKey ? undefined : () => setTimeout(close, 350))
    }
  }
  // En la ventana y no en el panel: el foco se pierde cuando un botón de la fila desaparece.
  const onKey = useRef(key)
  onKey.current = key
  useEffect(() => {
    const f = (e: KeyboardEvent): void => onKey.current(e)
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])
  const close = (): void => { if (st.pinned) window.api.send('dock:pin', false); else window.api.send('dock:collapse') }
  const paste = (r: Row | undefined): JSX.Element => <IconButton icon={PaperPlaneTilt} label="Pegar en la app de adelante" className="w-6.5! h-6.5!" onClick={(e) => { e.stopPropagation(); if (r) run(r.id, r.paste) }} />
  const loading = tab === 'text' ? !clips : tab === 'shots' ? !shots : !keys
  const Icon = tab === 'text' ? ClipboardText : tab === 'shots' ? Image : Key

  return (
    <motion.div role="dialog" aria-label="Setto"
      initial={{ opacity: 0, y: -8, scale: 0.98, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -6, scale: 0.985, transition: { duration: 0.16 } }}
      transition={{ duration: 0.28, ease: EASE }}
      style={{ top: st.pad.top, bottom: st.pad.bottom, left: st.pad.edge, right: st.pad.outer, transformOrigin: 'top' }}
      className="fixed flex flex-col p-1.5 rounded-[18px] bg-canvas border border-line-strong shadow-[0_14px_30px_-10px_rgb(0_0_0/0.28)]">
      <header className="flex items-center gap-2 h-9 pl-1.5 pr-0.5 shrink-0">
        <span {...drag.bind} onDoubleClick={() => window.api.send('dock:move', 'reset')} title="Arrastrar para mover · doble clic para volver a su lugar" className="cursor-grab active:cursor-grabbing"><Mark size={24} /></span>
        <MagnifyingGlass size={14} className="ml-1 text-ink-3 shrink-0" />
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onPointerDown={() => window.api.send('dock:want-focus')} placeholder={info.find} aria-label={info.find} className="flex-1 min-w-0 h-full bg-transparent outline-none text-[13px] placeholder:text-ink-3" />
        <IconButton icon={PushPin} on={st.pinned} label={st.pinned ? 'Soltar: se cierra solo' : 'Dejar abierto'} aria-pressed={st.pinned} onClick={() => window.api.send('dock:pin', !st.pinned)} />
        <IconButton icon={ArrowSquareOut} label="Abrir en Setto" onClick={() => { window.api.send('app:open-in-main', { pluginId: info.module }); close() }} />
      </header>

      <section className="card flex-1 min-h-0 mt-1 flex flex-col overflow-hidden">
        <div className="p-2 pb-1.5"><div className="flex rounded-[9px] bg-well"><Tabs label="Qué mostrar" value={tab} onChange={setTab} items={TABS} /></div></div>
        <div ref={list} role="listbox" aria-label={info.label} className="flex-1 min-h-0 overflow-y-auto px-2 pb-2">
          {!loading && !rows.length && (
            <div className="fade h-full grid place-items-center text-center text-ink-3"><span><Icon size={20} className="mx-auto mb-2" />{query.trim() ? 'Nada coincide.' : tab === 'text' ? 'Lo que copies aparece acá.' : tab === 'shots' ? 'Tus capturas aparecen acá.' : 'Todavía no hay claves.'}</span></div>
          )}
          {tab === 'text' && texts.map((c, i) => (
            <Line key={c.id} i={i} on={i === current} done={done === c.id} onPick={() => run(c.id, rows[i]!.copy)} onHover={() => setSel(i)} right={ago(c.at)}
              actions={<><IconButton icon={c.pinned ? PushPinSlash : PushPin} label={c.pinned ? 'Desfijar' : 'Fijar'} className="w-6.5! h-6.5!" onClick={(e) => { e.stopPropagation(); call('clipboard:pin', c.id, !c.pinned).then(load, fail) }} />{paste(rows[i])}</>}>
              {c.pinned && <PushPin size={11} weight="fill" className="text-ink-3 shrink-0" />}
              <span className="truncate">{c.sensitive ? c.masked : c.text.slice(0, 200).replace(/\s+/g, ' ').trim()}</span>
            </Line>
          ))}
          {tab === 'keys' && creds.map((c, i) => (
            <Line key={c.id} i={i} on={i === current} done={done === c.id} onPick={() => run(c.id, rows[i]!.copy)} onHover={() => setSel(i)} right={<span className="block truncate max-w-32">{c.usuario}</span>}
              actions={<>{c.usuario && <IconButton icon={User} label="Copiar usuario" className="w-6.5! h-6.5!" onClick={(e) => { e.stopPropagation(); run(c.id, () => copyKey(c.id, 'copyUsername')) }} />}{paste(rows[i])}</>}>
              <Logo c={c} size={20} /><span className="truncate">{c.nombre}</span>
            </Line>
          ))}
          {tab === 'shots' && (
            <div className="grid grid-cols-2 gap-2">
              {(shots ?? []).map((c, i) => (
                <div key={c.id} data-i={i} role="option" aria-selected={i === current} style={at(i)} title={c.title} draggable
                  onDragStart={(e) => { e.preventDefault(); window.api.send('captures:start-drag', [c.id]) }}
                  onMouseMove={() => { if (i !== current) setSel(i) }} onClick={() => run(c.id, rows[i]!.copy)}
                  className={cx('rise hover-row relative aspect-[16/10] rounded-lg overflow-hidden bg-well border transition-colors', i === current ? 'border-ink-3' : 'border-line')}>
                  <img src={thumbUrl(c.file)} alt="" draggable={false} className="w-full h-full object-cover object-top" />
                  <span className="absolute inset-x-0 bottom-0 h-7 pl-2 pr-0.5 flex items-center bg-card border-t border-line text-[11.5px] text-ink-2">
                    {done === c.id ? <Copied /> : <><span className="flex-1 truncate">{c.title || ago(c.createdAt)}</span><span className="row-actions">{paste(rows[i])}</span></>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <footer className="flex items-center gap-1.5 h-7 px-2 pt-1 shrink-0 text-[11.5px] text-ink-3" role="status">
        {error ? <span className="fade truncate text-red" title={error}>{error}</span> : <>Clic para copiar<span className="flex-1" />{st.shortcut && <span className="kbd" title="Abre y cierra el widget">{st.shortcut}</span>}</>}
      </footer>
    </motion.div>
  )
}

const Copied = (): JSX.Element => <span className="fade flex items-center gap-1 text-[12px] font-medium text-green"><Check size={13} weight="bold" />Copiado</span>

function Line({ i, on, done, onPick, onHover, right, actions, children }: {
  i: number; on: boolean; done: boolean; onPick: () => void; onHover: () => void; right: React.ReactNode; actions: React.ReactNode; children: React.ReactNode
}): JSX.Element {
  return (
    <div data-i={i} role="option" aria-selected={on} style={at(i)} onClick={onPick} onMouseMove={() => { if (!on) onHover() }}
      className={cx('rise hover-row flex items-center gap-2 h-9 pl-2.5 pr-1.5 rounded-lg', on && 'bg-hover')}>
      <span className="flex-1 min-w-0 flex items-center gap-2">{children}</span>
      {done ? <span className="pr-1"><Copied /></span> : (
        // El dato y los botones comparten el lugar: al pasar el mouse se cambian sin mover la fila.
        <span className="relative shrink-0 flex items-center justify-end min-w-14">
          <span className="line-info pr-1 text-[11.5px] text-ink-3">{right}</span>
          <span className="row-actions absolute right-0 flex">{actions}</span>
        </span>
      )}
    </div>
  )
}
