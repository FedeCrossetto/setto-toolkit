import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, PencilSimple, TextAa, X } from '@phosphor-icons/react'
import { call, errText } from '../lib/ipc'
import { useLook } from '../lib/look'
import { play } from '../lib/sound'
import { cx, IconButton } from '../ui'

/**
 * Recorte de pantalla de Ctrl+Alt+C (`v2.html#snip`). Arrastrar elige una
 * zona, un clic elige la ventana que está debajo y Enter, todo. Al soltar ya está copiado, y queda un
 * momento la vista previa en la esquina. La foto llega un instante después y deja la pantalla quieta. La foto, el recorte y la ventana están en electron/core/snip.ts.
 */
interface Box { x: number; y: number; w: number; h: number }
interface Shot { scale: number; windows: Box[] }
interface Photo { data: Uint8Array<ArrayBuffer>; width: number; height: number }
interface Taken { id: string | null; width: number; height: number; thumb: string }

const wait = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms) })
/** Recién cuando el cuadro está dibujado se destapa la ventana. */
const ready = (): void => { requestAnimationFrame(() => requestAnimationFrame(() => window.api.send('snip:ready'))) }
const close = (): void => window.api.send('snip:close')

export function Snip(): JSX.Element {
  useLook()
  const [shot, setShot] = useState<Shot | null>(null)
  const [taken, setTaken] = useState<Taken | null>(null)
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const load = (): void => {
      setTaken(null)
      call<Shot | null>('snip:shot').then((s) => { if (s) { setShot(s); setTurn((n) => n + 1) } }, close)
    }
    // Se canceló desde afuera (Alt+Tab): soltar la foto, que pesa.
    const leave = (): void => setShot(null)
    load()
    window.addEventListener('blur', leave)
    const off = window.api.on('snip:open', load)
    return () => { window.removeEventListener('blur', leave); off() }
  }, [])
  const take = useCallback(async (box: Box): Promise<void> => {
    play('shutter')
    try {
      const [r] = await Promise.all([call<Taken | null>('snip:take', box), wait(170)])
      if (!r) { close(); return }
      setShot(null); setTaken(r)
      if (await call<boolean>('snip:preview')) ready()
    } catch { setShot(null); fail() }
  }, [])
  return shot ? <Pick key={turn} shot={shot} onTake={take} /> : taken ? <Preview key={taken.thumb} taken={taken} /> : <></>
}

const LENS = 120, CELLS = 15

/** Una captura de video mínima deja lista la placa sin trabar la app (ver electron/core/snip.ts). No se usa su imagen. */
async function warmUp(): Promise<MediaStream | null> {
  const mandatory = { chromeMediaSource: 'desktop', chromeMediaSourceId: 'screen:0:0', maxWidth: 160, maxHeight: 90, maxFrameRate: 1 }
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory } as MediaTrackConstraints }).catch(() => null)
}

/** Si la foto falla justo después de elegir, avisan los dos pedidos que la esperaban: un solo sonido. */
let failedAt = 0
function fail(): void {
  if (Date.now() - failedAt > 1000) play('error')
  failedAt = Date.now()
  close()
}

function Pick({ shot, onTake }: { shot: Shot; onTake: (b: Box) => Promise<void> }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const lens = useRef<HTMLCanvasElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const space = useRef(false)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const [zone, setZone] = useState<Box | null>(null)
  const [done, setDone] = useState<Box | null>(null)
  /** Llegó la foto: la pantalla ya está quieta y la lupa tiene qué mostrar. */
  const [frozen, setFrozen] = useState<Photo | null>(null)
  const W = window.innerWidth, H = window.innerHeight
  const all: Box = { x: 0, y: 0, w: W, h: H }

  useEffect(() => {
    let alive = true
    ready()
    let stream: MediaStream | null = null
    const stop = (): void => stream?.getTracks().forEach((t) => t.stop())
    void (async () => {
      stream = await warmUp()
      if (alive) await call<Photo | null>('snip:photo').then((p) => { if (alive && p) setFrozen(p) }, fail)
      stop()
    })()
    return () => { alive = false; stop() }
  }, [shot])
  useLayoutEffect(() => {
    if (!frozen) return
    // BGRX tal cual viene de Windows: la placa la dibuja sin tener que dar vuelta los colores.
    const frame = new VideoFrame(frozen.data, { format: 'BGRX', codedWidth: frozen.width, codedHeight: frozen.height, timestamp: 0 })
    canvas.current!.getContext('2d')!.drawImage(frame, 0, 0)
    frame.close()
  }, [frozen])

  /** La ventana de abajo del mouse, sin lo que se sale de la pantalla. */
  const under = ((): Box => {
    const b = at && shot.windows.find((w) => at.x >= w.x && at.y >= w.y && at.x < w.x + w.w && at.y < w.y + w.h)
    if (!b) return all
    const x = Math.max(0, b.x), y = Math.max(0, b.y)
    return { x, y, w: Math.min(W, b.x + b.w) - x, h: Math.min(H, b.y + b.h) - y }
  })()
  const box = done ?? zone ?? (at ? under : null)

  useEffect(() => {
    if (!zone || !at || !frozen || !lens.current) return
    const c = lens.current.getContext('2d')!, k = frozen.width / W, half = (CELLS - 1) / 2
    c.imageSmoothingEnabled = false
    c.fillStyle = '#000'; c.fillRect(0, 0, LENS, LENS)
    c.drawImage(canvas.current!, Math.floor(at.x * k) - half, Math.floor(at.y * k) - half, CELLS, CELLS, 0, 0, LENS, LENS)
  })

  const finish = (b: Box): void => { if (!done) { setDone(b); void onTake(b) } }
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
      else if (e.key === 'Enter') finish(zone ?? all)
      else if (e.key === ' ') { e.preventDefault(); space.current = true }
    }
    const up = (e: KeyboardEvent): void => { if (e.key === ' ') space.current = false }
    window.addEventListener('keydown', down); window.addEventListener('keyup', up)
    const off = window.api.on('snip:enter', () => finish(zone ?? all))
    return () => { off(); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  })

  const move = (e: React.PointerEvent): void => {
    if (done) return
    const p = { x: e.clientX, y: e.clientY }, s = start.current
    // Con Espacio apretado se corre la zona entera en vez de estirarla.
    if (s && zone && space.current && at) { s.x += p.x - at.x; s.y += p.y - at.y }
    setAt(p)
    if (!s || (!zone && Math.hypot(p.x - s.x, p.y - s.y) < 5)) return
    const x = Math.max(0, Math.min(s.x, p.x)), y = Math.max(0, Math.min(s.y, p.y))
    setZone({ x, y, w: Math.min(W, Math.max(s.x, p.x)) - x, h: Math.min(H, Math.max(s.y, p.y)) - y })
  }
  const up = (e: React.PointerEvent): void => {
    if (e.button !== 0 || !start.current) return
    start.current = null
    // Una línea sin ancho no es un recorte: se sigue eligiendo.
    if (zone && (zone.w < 3 || zone.h < 3)) setZone(null)
    else finish(zone ?? under)
  }

  const k = frozen ? frozen.width / W : shot.scale
  const flipX = !!at && at.x > W - LENS - 40, flipY = !!at && at.y > H - LENS - 70
  return (
    <div className="fixed inset-0 overflow-hidden cursor-crosshair select-none" data-snip={done ? 'done' : zone ? 'zone' : 'hover'} data-frozen={!!frozen}
      onPointerDown={(e) => {
        if (e.button === 2) { close(); return }
        if (e.button !== 0 || done) return
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, y: e.clientY }
        setAt({ x: e.clientX, y: e.clientY })
      }}
      onPointerMove={move} onPointerUp={up} onContextMenu={(e) => e.preventDefault()}>
      {/* Casi invisible, pero no del todo: donde una ventana es transparente, Windows deja pasar el clic a la de abajo. */}
      <div className="absolute inset-0 bg-black/1" />
      {frozen && <canvas ref={canvas} width={frozen.width} height={frozen.height} className="absolute inset-0 w-full h-full" />}
      {box
        ? <div className={cx('snip-hole', !zone && 'snip-glide', done && 'snip-flash')} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />
        : <div className="absolute inset-0 snip-dim" />}

      {zone && at && !done && (
        <div className="absolute pointer-events-none flex flex-col items-center gap-1.5" style={{ width: LENS, left: at.x + (flipX ? -LENS - 20 : 20), top: at.y + (flipY ? -LENS - 48 : 20) }}>
          {frozen && <div className="snip-lens"><canvas ref={lens} width={LENS} height={LENS} /></div>}
          <span className="snip-size">{Math.round(zone.w * k)} × {Math.round(zone.h * k)}</span>
        </div>
      )}

      {!zone && !done && (
        <div className="absolute inset-x-0 top-7 grid place-items-center pointer-events-none">
          <div className="snip-bar pick-solid flex items-center gap-4 h-11 px-5 rounded-full text-ink-2">
            <span>Arrastrá una zona o hacé clic en una ventana</span>
            <span className="w-px h-4 bg-line-strong" />
            <span className="flex items-center gap-1.5"><kbd className="kbd">Enter</kbd> Todo</span>
            <span className="flex items-center gap-1.5"><kbd className="kbd">Esc</kbd> Salir</span>
          </div>
        </div>
      )}
    </div>
  )
}

const STAY_MS = 5000

/** Ya está copiado. Se va sola, salvo que el mouse esté encima. */
function Preview({ taken }: { taken: Taken }): JSX.Element {
  const [over, setOver] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [note, setNote] = useState('Copiado')
  const [busy, setBusy] = useState(false)
  const bye = useCallback(() => { setLeaving(true); setTimeout(close, 180) }, [])
  useEffect(() => {
    if (over || busy || leaving) return
    const t = setTimeout(bye, STAY_MS)
    return () => clearTimeout(t)
  }, [over, busy, leaving, note, bye])
  const draw = (): void => { window.api.send('app:open-in-main', { pluginId: 'captures', action: 'draw', payload: taken.id }); close() }
  const text = async (): Promise<void> => {
    setBusy(true); setNote('Leyendo el texto…')
    try {
      const r = await call<{ ok: boolean; reason?: string }>('captures:copy-ocr', taken.id)
      setNote(r.ok ? 'Texto copiado' : r.reason ?? 'No se encontró texto')
      if (r.ok) play('copy')
    } catch (e) { setNote(errText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="fixed inset-0 flex items-end justify-end p-4" onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
      <div role="status" className={cx('snip-card pick-solid w-[264px] rounded-[18px] p-2 flex flex-col gap-2', leaving && 'snip-out')}>
        <div className="relative grid place-items-center h-[150px] rounded-[12px] bg-well overflow-hidden" draggable={!!taken.id} title={taken.id ? 'Arrastrala a otro programa' : undefined}
          onDragStart={(e) => { e.preventDefault(); window.api.send('captures:start-drag', taken.id) }}>
          <img src={taken.thumb} alt="Lo que recortaste" draggable={false} className="max-w-full max-h-[150px] object-contain" />
          <button type="button" aria-label="Cerrar" title="Cerrar" onClick={bye} className={cx('snip-x', !over && 'opacity-0')}><X size={12} weight="bold" /></button>
        </div>
        <div className="flex items-center gap-1 h-8 pl-1.5">
          <Check size={14} weight="bold" className="text-green shrink-0" />
          <span className="flex-1 min-w-0 truncate font-medium" title={note}>{note}{note === 'Copiado' && <span className="ml-1.5 font-normal text-ink-3 tabular-nums">{taken.width} × {taken.height}</span>}</span>
          {taken.id && <>
            <IconButton icon={TextAa} label="Copiar el texto" disabled={busy} onClick={() => void text()} />
            <IconButton icon={PencilSimple} label="Dibujar" onClick={draw} />
          </>}
        </div>
      </div>
    </div>
  )
}
