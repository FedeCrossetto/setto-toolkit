import { useEffect, useRef, useState } from 'react'
import { ArrowLineLeft, ArrowLineRight, FloppyDisk, Pause, Play } from '@phosphor-icons/react'
import type { VideoItem } from '../../../src/plugins/captures/types'
import { dragSpan, lanes, layers, MIN_SPAN, newSpan, unit, type Shape, type Span } from '../../../src/plugins/captures/draw'
import { formatTime, videoUrl } from '../../../src/plugins/captures/videos-logic'
import { call } from '../../lib/ipc'
import { canvas } from '../../lib/image'
import { Button, cx, IconButton, Switch } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { toastError } from '../../ui/toast'
import { inkOn, paint } from './paint'
import { onTop, Stage, Toolbar, TOOLS, useDraw } from './Stage'

const VIDEO_TOOLS = TOOLS.filter((t) => t.id !== 'crop')
const LANE = 24
const secs = (t: number): string => `${formatTime(t)},${Math.floor((t % 1) * 10)}`
const nameOf = (s: Shape): string => (s.kind === 'text' ? s.text : TOOLS.find((t) => t.id === s.kind)!.label + (s.kind === 'step' ? ` ${s.n}` : ''))

/** Recortar un video y dibujarle marcas que aparecen un rato. Siempre se guarda un video nuevo. */
export function VideoEditor({ video, onClose, onSaved }: { video: VideoItem | null; onClose: () => void; onSaved: (path: string) => void }): JSX.Element {
  const d = useDraw(!!video, VIDEO_TOOLS)
  const el = useRef<HTMLVideoElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const [meta, setMeta] = useState<{ w: number; h: number; dur: number } | null>(null)
  const [now, setNow] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [exact, setExact] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  useEffect(() => { if (video) { d.reset(); setMeta(null); setNow(0); setPlaying(false); setExact(false); setProgress(null) } }, [video])
  useEffect(() => window.api.on('videos:progress', (p) => {
    const v = p as { path: string; ratio: number }
    setProgress((cur) => (cur !== null && v.path === video?.path ? v.ratio : cur))
  }), [video])

  // Medidas y duración antes de montar el escenario.
  useEffect(() => {
    if (!video) return
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration) && v.duration > 0 && v.videoWidth) setMeta({ w: v.videoWidth, h: v.videoHeight, dur: v.duration })
      else { toastError('No se pudo leer cuánto dura este video'); onClose() }
    }
    v.onerror = () => { toastError('No se pudo abrir este video'); onClose() }
    v.src = videoUrl(video.path)
    return () => { v.onloadedmetadata = v.onerror = null; v.removeAttribute('src'); v.load() }
  }, [video])

  const dur = meta?.dur ?? 1
  const cut: Span = d.doc.cut ?? [0, dur]
  const { shapes } = d.doc
  const busy = progress !== null
  const seek = (t: number): void => { const x = Math.max(0, Math.min(dur, t)); setNow(x); if (el.current) el.current.currentTime = x }
  const toggle = (): void => {
    const v = el.current
    if (!v || busy) return
    if (!v.paused) { v.pause(); return }
    if (v.currentTime >= cut[1] - 0.05 || v.currentTime < cut[0]) seek(cut[0])
    d.setSel(null)
    v.play().catch(toastError)
  }
  // Mientras se reproduce, la línea avanza suave y frena donde termina el recorte.
  useEffect(() => {
    if (!playing) return
    let raf = 0
    const tick = (): void => {
      const v = el.current
      if (v) { setNow(v.currentTime); if (v.currentTime >= cut[1] && cut[1] < dur - 0.05) { v.pause(); seek(cut[1]) } }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, cut[1], dur])

  const setCut = (c: Span, done: boolean): void => { (done ? d.commit : d.preview)({ cut: c[0] < 0.05 && c[1] > dur - 0.05 ? null : c }) }
  const setSpan = (s: Shape, t: Span, done: boolean): void => { (done ? d.commit : d.preview)({ shapes: shapes.map((x) => (x.id === s.id ? { ...x, t } : x)) }) }
  /** Arrastrar algo de la línea de tiempo: `run` recibe los segundos movidos. */
  const slide = (e: React.PointerEvent<HTMLElement>, run: (delta: number, done: boolean) => void): void => {
    if (e.button !== 0 || busy) return
    e.stopPropagation()
    el.current?.pause()
    const x0 = e.clientX, w = track.current!.getBoundingClientRect().width, t = e.currentTarget
    let moved = false
    t.setPointerCapture(e.pointerId)
    const delta = (ev: PointerEvent): number => ((ev.clientX - x0) / w) * dur
    const move = (ev: PointerEvent): void => { moved = true; run(delta(ev), false) }
    const up = (ev: PointerEvent): void => {
      t.removeEventListener('pointermove', move); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', up)
      if (moved) run(delta(ev), true)
    }
    t.addEventListener('pointermove', move); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up)
  }
  const scrub = (e: React.PointerEvent<HTMLElement>): void => {
    const r = track.current!.getBoundingClientRect(), t = ((e.clientX - r.left) / r.width) * dur
    seek(t)
    slide(e, (delta) => seek(t + delta))
  }

  const close = async (): Promise<void> => {
    if (busy) return
    if (!d.dirty || await confirm({ title: '¿Salir sin guardar?', message: 'Se pierden el recorte y las marcas. El video original queda igual.', confirmLabel: 'Salir sin guardar', danger: true })) onClose()
  }
  const onlyCut = !!d.doc.cut && !shapes.length
  const save = async (): Promise<void> => {
    if (!video || !meta || !d.dirty || busy) return
    el.current?.pause()
    setProgress(0)
    try {
      if (onlyCut && !exact) {
        const r = await call<{ path: string }>('videos:trim', { path: video.path, start: cut[0], end: cut[1] })
        onSaved(r.path)
        return
      }
      const u = unit(meta.w, meta.h)
      const png = layers(shapes).filter((l) => l.span[1] > cut[0] && l.span[0] < cut[1]).map((l) => {
        const [c, ctx] = canvas(meta.w, meta.h)
        paint(ctx, l.shapes, u)
        return { png: c.toDataURL('image/png'), start: l.span[0], end: l.span[1] }
      })
      const r = await call<{ path?: string; canceled?: boolean }>('videos:annotate', { path: video.path, layers: png, trim: d.doc.cut ? { start: cut[0], end: cut[1] } : undefined })
      if (r.path) onSaved(r.path)
    } catch (e) { toastError(e) } finally { setProgress(null) }
  }
  useEffect(() => {
    if (!video) return
    const key = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement).closest('input, textarea') || !onTop()) return
      const eat = (run: () => void): void => { e.preventDefault(); e.stopPropagation(); run() }
      if (e.ctrlKey && e.key === 's') eat(() => void save())
      else if (e.ctrlKey || e.altKey || d.sel) return
      else if (e.key === ' ') eat(toggle)
      else if (e.key === 'ArrowLeft') eat(() => seek(now - (e.shiftKey ? 0.1 : 1)))
      else if (e.key === 'ArrowRight') eat(() => seek(now + (e.shiftKey ? 0.1 : 1)))
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })

  const pct = (t: number): string => `${(t / dur) * 100}%`
  const rows = lanes(shapes.map((s) => s.t ?? [0, dur]))
  const grip = 'absolute inset-y-0 w-3 grid place-items-center cursor-ew-resize bg-ink after:w-0.5 after:h-3.5 after:rounded-full after:bg-card after:opacity-70'
  return (
    <Modal open={!!video} onClose={() => void close()} full title="Editar video" subtitle={video?.name}
      footer={busy ? <>
        <span className="text-ink-2" role="status">{onlyCut && !exact ? 'Guardando…' : `Guardando el video… ${Math.round(progress * 100)} %`}</span>
        <span className="flex-1 h-1.5 rounded-full bg-well overflow-hidden"><span className="block h-full rounded-full bg-ink transition-[width] duration-300" style={{ width: `${progress * 100}%` }} /></span>
        <Button onClick={() => { call('videos:cancel').catch(toastError) }} disabled={onlyCut && !exact}>Cancelar</Button>
      </> : <>
        {onlyCut ? (
          <label className="mr-auto flex items-center gap-2.5 min-w-0"><Switch on={exact} onChange={setExact} label="Corte exacto" /><span className="font-medium shrink-0">Corte exacto</span>
            <span className="text-ink-3 truncate">{exact ? 'Corta justo donde marcaste; tarda más en guardar.' : 'Apagado: se guarda al instante y puede empezar 1 o 2 segundos antes.'}</span></label>
        ) : <span className="mr-auto text-ink-3 truncate">{shapes.length ? 'Se guarda un video nuevo; puede tardar lo que dura el video.' : 'Mové las puntas de la barra para recortar, o dibujá sobre el video.'}</span>}
        <Button variant="primary" icon={FloppyDisk} disabled={!d.dirty} onClick={() => void save()} title="Ctrl+S">Guardar video</Button>
      </>}>
      <div className={cx('flex-1 min-h-0 flex flex-col', busy && 'pointer-events-none opacity-60')}>
        <Toolbar d={d} tools={VIDEO_TOOLS} />
        {meta && video ? (
          <Stage d={d} w={meta.w} h={meta.h} now={now} span={() => newSpan(now, dur)} onStart={() => el.current?.pause()}>
            <video ref={el} src={videoUrl(video.path)} preload="auto" className="block w-full h-full bg-black" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
          </Stage>
        ) : <div className="flex-1 bg-well" />}
        <div className="shrink-0 border-t border-line px-3 pt-2 pb-3">
          <div className="flex items-center gap-1 mb-2">
            <IconButton icon={playing ? Pause : Play} label={playing ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'} onClick={toggle} />
            <span className="tabular-nums w-28 text-ink-2">{secs(now)} <span className="text-ink-3">/ {secs(dur)}</span></span>
            <Button variant="ghost" icon={ArrowLineLeft} disabled={now > cut[1] - MIN_SPAN} onClick={() => setCut([now, cut[1]], true)}>Empezar acá</Button>
            <Button variant="ghost" icon={ArrowLineRight} disabled={now < cut[0] + MIN_SPAN} onClick={() => setCut([cut[0], now], true)}>Terminar acá</Button>
            <span className="ml-auto text-ink-3 tabular-nums">{d.doc.cut ? `Quedan ${secs(cut[1] - cut[0])}` : 'Sin recortar'}</span>
          </div>
          <div ref={track} className="relative" aria-label="Línea de tiempo">
            <div className="relative h-9 rounded-lg bg-well border border-line overflow-hidden" onPointerDown={scrub}>
              <div className="absolute inset-y-0 bg-card border-y-2 border-ink" style={{ left: pct(cut[0]), width: pct(cut[1] - cut[0]) }}>
                <span role="slider" aria-label="Inicio del recorte" aria-valuemin={0} aria-valuemax={dur} aria-valuenow={cut[0]} className={cx(grip, 'left-0')}
                  onPointerDown={(e) => slide(e, (x, done) => { const c = dragSpan(cut, 'a', x, dur); setCut(c, done); seek(c[0]) })} />
                <span role="slider" aria-label="Fin del recorte" aria-valuemin={0} aria-valuemax={dur} aria-valuenow={cut[1]} className={cx(grip, 'right-0')}
                  onPointerDown={(e) => slide(e, (x, done) => { const c = dragSpan(cut, 'b', x, dur); setCut(c, done); seek(c[1]) })} />
              </div>
            </div>
            {shapes.length > 0 && (
              <div className="mt-1.5 max-h-[78px] overflow-y-auto overflow-x-hidden">
                <div className="relative" style={{ height: (Math.max(...rows) + 1) * LANE }}>
                  {shapes.map((s, i) => {
                    const t = s.t ?? [0, dur], on = s.id === d.sel
                    const start = (part: 'all' | 'a' | 'b') => (e: React.PointerEvent<HTMLElement>): void => {
                      d.setSel(s.id)
                      if (now < t[0] || now > t[1]) seek(t[0])
                      slide(e, (x, done) => setSpan(s, dragSpan(t, part, x, dur), done))
                    }
                    return (
                      <div key={s.id} title={`${nameOf(s)}: de ${secs(t[0])} a ${secs(t[1])}`} onPointerDown={start('all')}
                        className={cx('absolute h-5 rounded-md border flex items-center px-2.5 text-[11.5px] font-medium cursor-grab active:cursor-grabbing', on ? 'border-ink ring-1 ring-ink' : 'border-ink-3/45')}
                        style={{ left: pct(t[0]), width: pct(t[1] - t[0]), top: rows[i]! * LANE + 1, background: s.color, color: inkOn(s.color) }}>
                        <span className="truncate">{nameOf(s)}</span>
                        <span className="absolute inset-y-0 left-0 w-2 cursor-ew-resize" onPointerDown={start('a')} />
                        <span className="absolute inset-y-0 right-0 w-2 cursor-ew-resize" onPointerDown={start('b')} />
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
            <span aria-hidden className="absolute -top-1 bottom-0 w-0.5 -ml-px rounded-full bg-red pointer-events-none" style={{ left: pct(now) }} />
          </div>
        </div>
      </div>
    </Modal>
  )
}
