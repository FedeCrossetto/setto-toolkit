import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, ArrowUUpLeft, ArrowUUpRight, Crop, Cursor, Highlighter, NumberCircleOne, PencilSimple, Rectangle, Square, TextT, Trash, type Icon } from '@phosphor-icons/react'
import { bounds, cropRect, fontSize, handles, hit, LINE, moveBy, moveHandle, nextStep, PAD, straight, tiny, unit, type Pt, type Rect, type Shape, type Span } from '../../../src/plugins/captures/draw'
import { play } from '../../lib/sound'
import { cx, IconButton } from '../../ui'
import { inkOn, measure, paint } from './paint'

export type Tool = 'move' | 'crop' | Shape['kind']
export const TOOLS: { id: Tool; label: string; key: string; icon: Icon; fill?: boolean }[] = [
  { id: 'move', label: 'Mover', key: 'V', icon: Cursor },
  { id: 'arrow', label: 'Flecha', key: 'F', icon: ArrowUpRight },
  { id: 'rect', label: 'Recuadro', key: 'R', icon: Rectangle },
  { id: 'text', label: 'Texto', key: 'T', icon: TextT },
  { id: 'step', label: 'Número', key: 'N', icon: NumberCircleOne },
  { id: 'pen', label: 'Lápiz', key: 'L', icon: PencilSimple },
  { id: 'highlight', label: 'Resaltar', key: 'S', icon: Highlighter },
  { id: 'cover', label: 'Tapar datos', key: 'D', icon: Square, fill: true },
  { id: 'crop', label: 'Recortar', key: 'C', icon: Crop },
]
const RED = '#e0362c', YELLOW = '#ecd903', BLACK = '#1d1d1d'
const COLORS = [{ id: RED, label: 'Rojo' }, { id: YELLOW, label: 'Amarillo' }, { id: '#1f9d5b', label: 'Verde' }, { id: '#7a5fc7', label: 'Azul' }, { id: BLACK, label: 'Negro' }, { id: '#ffffff', label: 'Blanco' }]
const SIZES = ['Fino', 'Mediano', 'Grueso']

/** `cut`: tramo del video que queda. */
export interface Doc { shapes: Shape[]; crop: Rect | null; cut: Span | null }
const EMPTY: Doc = { shapes: [], crop: null, cut: null }

export interface Draw {
  doc: Doc; dirty: boolean
  /** Mientras se arrastra: se ve, pero no entra en el historial. */
  preview: (d: Partial<Doc> | null) => void
  commit: (d: Partial<Doc>) => void
  reset: () => void
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean
  tool: Tool; setTool: (t: Tool) => void
  sel: string | null; setSel: (id: string | null) => void
  color: string; setColor: (c: string) => void
  size: number; setSize: (n: number) => void
  remove: () => void
}

/** Lo dibujado, su historial y la herramienta en uso. `on`: el editor está abierto. */
export function useDraw(on: boolean, tools: typeof TOOLS): Draw {
  const [h, setH] = useState<{ past: Doc[]; doc: Doc; next: Doc[] }>({ past: [], doc: EMPTY, next: [] })
  const [live, setLive] = useState<Doc | null>(null)
  const [tool, setToolState] = useState<Tool>('arrow')
  const [sel, setSel] = useState<string | null>(null)
  const [colors, setColors] = useState<Partial<Record<Tool, string>>>({ highlight: YELLOW, cover: BLACK })
  const [size, setSizeState] = useState(1)
  const picked = h.doc.shapes.find((s) => s.id === sel)
  const commit = (d: Partial<Doc>): void => { setLive(null); setH((x) => ({ past: [...x.past, x.doc], doc: { ...x.doc, ...d }, next: [] })) }
  const change = (p: Pick<Shape, 'color'> | Pick<Shape, 'size'>): void => { if (picked) commit({ shapes: h.doc.shapes.map((s) => (s === picked ? { ...s, ...p } : s)) }) }
  const travel = (from: 'past' | 'next'): void => {
    if (live || !h[from].length) return
    setSel(null); play('undo')
    setH((x) => {
      const doc = from === 'past' ? x.past[x.past.length - 1] : x.next[0]
      if (!doc) return x
      return from === 'past' ? { past: x.past.slice(0, -1), doc, next: [x.doc, ...x.next] } : { past: [...x.past, x.doc], doc, next: x.next.slice(1) }
    })
  }
  const d: Draw = {
    doc: live ?? h.doc, dirty: h.doc.shapes.length > 0 || !!h.doc.crop || !!h.doc.cut,
    preview: (p) => setLive(p && { ...h.doc, ...p }), commit,
    reset: () => { setH({ past: [], doc: EMPTY, next: [] }); setLive(null); setSel(null); setToolState('arrow') },
    undo: () => travel('past'), redo: () => travel('next'), canUndo: h.past.length > 0, canRedo: h.next.length > 0,
    tool, setTool: (t) => { setToolState(t); setSel(null) }, sel, setSel,
    color: picked?.color ?? colors[tool] ?? RED,
    setColor: (color) => { setColors((c) => ({ ...c, [picked?.kind ?? tool]: color })); change({ color }) },
    size: picked?.size ?? size, setSize: (n) => { setSizeState(n); change({ size: n }) },
    remove: () => { if (picked) { setSel(null); commit({ shapes: h.doc.shapes.filter((s) => s !== picked) }); play('remove') } },
  }
  const ref = useRef(d)
  ref.current = d
  useEffect(() => {
    if (!on) return
    const key = (e: KeyboardEvent): void => {
      const c = ref.current
      if ((e.target as HTMLElement).closest('input, textarea') || !onTop()) return
      const k = e.key.toLowerCase(), picks = c.doc.shapes.find((s) => s.id === c.sel)
      const eat = (run: () => void): void => { e.preventDefault(); e.stopPropagation(); run() }
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') eat(e.shiftKey ? c.redo : c.undo)
        if (k === 'y') eat(c.redo)
        return
      }
      if (e.altKey) return
      if (picks) {
        const step = e.shiftKey ? 10 : 1
        const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, Pt>)[e.key]
        if (by) return eat(() => c.commit({ shapes: c.doc.shapes.map((s) => (s === picks ? moveBy(s, ...by) : s)) }))
        if (e.key === 'Delete' || e.key === 'Backspace') return eat(c.remove)
        if (e.key === 'Escape') return eat(() => c.setSel(null))
      }
      const t = tools.find((x) => x.key.toLowerCase() === k)
      if (t) eat(() => c.setTool(t.id))
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [on, tools])
  return d
}

/** ¿El editor es el diálogo de más arriba? (y no una pregunta encima) */
export const onTop = (): boolean => { const d = document.querySelectorAll('[role=dialog]'); return !!d[d.length - 1]?.querySelector('[data-stage]') }

export function Toolbar({ d, tools }: { d: Draw; tools: typeof TOOLS }): JSX.Element {
  const option = 'grid place-items-center h-7 rounded-[7px] border transition-colors'
  const mark = (on: boolean): string => (on ? 'bg-card border-line shadow-card text-ink' : 'border-transparent text-ink-3 hover:text-ink')
  return (
    <div role="toolbar" aria-label="Herramientas" className="flex items-center flex-wrap gap-x-3 gap-y-2 px-3 py-2 border-b border-line shrink-0">
      <div className="flex p-0.5 rounded-[9px] bg-well">
        {tools.map((t) => (
          <button key={t.id} type="button" aria-label={t.label} aria-pressed={d.tool === t.id} title={`${t.label} (${t.key})`} onClick={() => d.setTool(t.id)} className={cx(option, 'w-8', mark(d.tool === t.id))}>
            <t.icon size={16} weight={t.fill ? 'fill' : 'regular'} />
          </button>
        ))}
      </div>
      <div className="flex gap-0.5" role="group" aria-label="Color">
        {COLORS.map((c) => (
          <button key={c.id} type="button" aria-label={c.label} title={c.label} aria-pressed={d.color === c.id} onClick={() => d.setColor(c.id)}
            className={cx('grid place-items-center w-6 h-6 rounded-full border-2 transition-colors', d.color === c.id ? 'border-ink' : 'border-transparent hover:border-line-strong')}>
            <span className="w-4 h-4 rounded-full border border-ink-3/45" style={{ background: c.id }} />
          </button>
        ))}
      </div>
      <div className="flex p-0.5 rounded-[9px] bg-well" role="group" aria-label="Grosor">
        {SIZES.map((s, i) => (
          <button key={s} type="button" aria-label={s} title={s} aria-pressed={d.size === i} onClick={() => d.setSize(i)} className={cx(option, 'w-7', mark(d.size === i))}>
            <span className="rounded-full bg-current" style={{ width: 4 + i * 4, height: 4 + i * 4 }} />
          </button>
        ))}
      </div>
      <span className="flex ml-auto">
        <IconButton icon={ArrowUUpLeft} label="Deshacer (Ctrl+Z)" disabled={!d.canUndo} onClick={d.undo} />
        <IconButton icon={ArrowUUpRight} label="Rehacer (Ctrl+Y)" disabled={!d.canRedo} onClick={d.redo} />
        <IconButton icon={Trash} label="Quitar la marca elegida (Supr)" disabled={!d.sel} onClick={d.remove} />
      </span>
    </div>
  )
}

type Drag = { from: Pt; last: Pt; make: (p: Pt, shift: boolean) => Partial<Doc>; end?: (d: Partial<Doc>, p: Pt) => void; draft?: Shape; moved: boolean }
interface Editing { id: string | null; x: number; y: number; text: string; color: string; size: number }

/** El lienzo: la imagen o el video (`children`) y encima lo que se dibuja, siempre en píxeles del original. */
export function Stage({ d, w, h, now, span, onStart, children }: {
  d: Draw; w: number; h: number; children: ReactNode
  /** Videos: segundo que se está viendo y tramo de una marca nueva. */
  now?: number; span?: () => Span; onStart?: () => void
}): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLCanvasElement>(null)
  const drag = useRef<Drag | null>(null)
  /** Este clic abrió el cuadro de texto: que no le saque el foco. */
  const opening = useRef(false)
  const [scale, setScale] = useState(0)
  const [edit, setEdit] = useState<Editing | null>(null)
  const u = unit(w, h)
  const { doc } = d
  const seen = doc.shapes.filter((s) => now === undefined || !s.t || (s.t[0] <= now + 0.01 && now <= s.t[1] + 0.01))
  const sel = seen.find((s) => s.id === d.sel) ?? null
  const cropShape = (r: Rect): Shape => ({ id: 'crop', kind: 'rect', color: '', size: 0, x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.h })

  useLayoutEffect(() => {
    const el = box.current!
    const fit = (): void => setScale(Math.max(0.01, Math.min(1.5, (el.clientWidth - 32) / w, (el.clientHeight - 32) / h)))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [w, h])

  useEffect(() => {
    const c = ref.current, ctx = c?.getContext('2d')
    if (!c || !ctx || !scale) return
    ctx.clearRect(0, 0, w, h)
    paint(ctx, edit?.id ? seen.filter((s) => s.id !== edit.id) : seen, u)
    const px = 1 / scale
    const dots = (pts: Pt[]): void => {
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#7a5fc7'; ctx.lineWidth = 1.5 * px
      for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 4.5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke() }
    }
    if (doc.crop) {
      const r = doc.crop
      ctx.fillStyle = 'rgb(0 0 0 / 0.52)'
      ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.rect(r.x, r.y, r.w, r.h); ctx.fill('evenodd')
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5 * px; ctx.strokeRect(r.x, r.y, r.w, r.h)
      if (d.tool === 'crop') dots(handles(cropShape(r)))
    }
    if (sel && !edit && drag.current?.draft === undefined) {
      if (sel.kind !== 'arrow') {
        const b = bounds(sel, u, measure), m = 4 * px
        ctx.strokeStyle = '#7a5fc7'; ctx.lineWidth = px; ctx.setLineDash([4 * px, 3 * px])
        ctx.strokeRect(b.x - m, b.y - m, b.w + 2 * m, b.h + 2 * m); ctx.setLineDash([])
      }
      dots(handles(sel))
    }
  })

  const at = (e: React.PointerEvent | React.MouseEvent): Pt => {
    const r = ref.current!.getBoundingClientRect()
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h]
  }
  const tol = 7 / (scale || 1)
  const near = (pts: Pt[], p: Pt): number => pts.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) <= tol * 1.4)
  const swap = (id: string, s: Shape): Shape[] => doc.shapes.map((x) => (x.id === id ? s : x))
  /** Lo que se agarraría en ese punto con la herramienta actual. */
  const grab = (p: Pt): Shape | null => (d.tool === 'move' ? hit(seen, p, u, tol, measure) : sel && d.tool !== 'pen' && d.tool !== 'crop' ? hit([sel], p, u, tol, measure) : null)
  const openText = (s: Shape): void => { if (s.kind === 'text') { d.setSel(s.id); setEdit({ id: s.id, x: s.x, y: s.y, text: s.text, color: s.color, size: s.size }) } }

  const down = (e: React.PointerEvent): void => {
    opening.current = false
    if (e.button !== 0 || edit) return
    onStart?.()
    const p = at(e), base = { from: p, last: p, moved: false }
    const start = (x: Drag): void => { drag.current = x; e.currentTarget.setPointerCapture(e.pointerId) }
    if (d.tool === 'crop') {
      const i = doc.crop ? near(handles(cropShape(doc.crop)), p) : -1
      // La esquina opuesta queda fija.
      const fixed = i >= 0 ? handles(cropShape(doc.crop!))[(i + 2) % 4]! : p
      start({ ...base, make: (q) => ({ crop: cropRect(fixed, q, w, h) }) })
      return
    }
    const i = sel ? near(handles(sel), p) : -1
    if (sel && i >= 0) {
      const anchor = handles(sel)[sel.kind === 'arrow' ? 1 - i : (i + 2) % 4]!
      start({ ...base, make: (q, shift) => ({ shapes: swap(sel.id, moveHandle(sel, i, shift ? straight(sel.kind, anchor, q) : q)) }) })
      return
    }
    if (d.tool === 'text') {
      opening.current = true
      const t = hit(seen.filter((s) => s.kind === 'text'), p, u, 0, measure)
      if (t) openText(t); else { d.setSel(null); setEdit({ id: null, x: p[0], y: p[1] - (fontSize(d, u) * (LINE + 2 * PAD[1])) / 2, text: '', color: d.color, size: d.size }) }
      return
    }
    const g = grab(p)
    if (g) { d.setSel(g.id); start({ ...base, make: (q) => ({ shapes: swap(g.id, moveBy(g, q[0] - p[0], q[1] - p[1])) }) }); return }
    d.setSel(null)
    if (d.tool === 'move') return
    const common = { id: crypto.randomUUID(), color: d.color, size: d.size, t: span?.() }
    if (d.tool === 'step') {
      d.commit({ shapes: [...doc.shapes, { ...common, kind: 'step', x: p[0], y: p[1], n: nextStep(doc.shapes) }] }); d.setSel(common.id)
      return
    }
    const x: Drag = { ...base, make: (q, shift) => {
      const s = x.draft!
      if (s.kind === 'pen') x.draft = { ...s, points: [...s.points, q] }
      else if ('x1' in s) { const [x2, y2] = shift ? straight(s.kind, p, q) : q; x.draft = { ...s, x2, y2 } }
      return { shapes: [...doc.shapes, x.draft!] }
    } }
    x.draft = d.tool === 'pen' ? { ...common, kind: 'pen', points: [p] } : { ...common, kind: d.tool, x1: p[0], y1: p[1], x2: p[0], y2: p[1] }
    start(x)
  }
  const move = (e: React.PointerEvent): void => {
    const p = at(e), x = drag.current
    if (!x) {
      const c = ref.current!
      c.style.cursor = d.tool === 'text' ? 'text' : (sel && near(handles(sel), p) >= 0) || (d.tool === 'crop' && doc.crop && near(handles(cropShape(doc.crop)), p) >= 0) ? 'pointer' : grab(p) ? 'move' : d.tool === 'move' ? 'default' : 'crosshair'
      return
    }
    // Un temblor de la mano no es un arrastre.
    if (!x.moved && Math.hypot(p[0] - x.from[0], p[1] - x.from[1]) * scale < 3) return
    x.last = p; x.moved = true
    d.preview(x.make(p, e.shiftKey))
  }
  const up = (e: React.PointerEvent): void => {
    const x = drag.current
    if (!x) return
    drag.current = null
    // Un clic con «Recortar» quita el recorte.
    if (!x.moved) { if (d.tool === 'crop' && doc.crop && near(handles(cropShape(doc.crop)), x.from) < 0) d.commit({ crop: null }); return }
    if (x.draft) {
      if (tiny(x.draft, u)) { d.preview(null); return }
      d.commit({ shapes: [...doc.shapes.filter((s) => s.id !== x.draft!.id), x.draft] })
      if (x.draft.kind !== 'pen') d.setSel(x.draft.id)
    } else d.commit(x.make(x.last, e.shiftKey))
  }
  const finish = (text: string): void => {
    if (!edit) return
    setEdit(null)
    const t = text.replace(/\s+$/, '')
    const old = doc.shapes.find((s) => s.id === edit.id)
    if (old?.kind === 'text') { if (t !== old.text) d.commit({ shapes: t ? swap(old.id, { ...old, text: t }) : doc.shapes.filter((s) => s !== old) }); return }
    if (!t) return
    const id = crypto.randomUUID()
    d.commit({ shapes: [...doc.shapes, { id, kind: 'text', color: edit.color, size: edit.size, t: span?.(), x: edit.x, y: edit.y, text: t }] })
    d.setSel(id)
  }
  const f = edit ? fontSize(edit, u) * scale : 0
  return (
    <div ref={box} data-stage className="flex-1 min-h-0 min-w-0 grid place-items-center overflow-hidden bg-well">
      {scale > 0 && (
        <div className="relative fade" style={{ width: w * scale, height: h * scale }}>
          {children}
          <canvas ref={ref} width={w} height={h} aria-label="Dibujo" className="absolute inset-0 w-full h-full touch-none"
            onPointerDown={down} onMouseDown={(e) => { if (opening.current) e.preventDefault() }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            onDoubleClick={(e) => { const s = hit(seen, at(e), u, tol, measure); if (s && d.tool === 'move') openText(s) }} />
          {edit && (
            <textarea autoFocus aria-label="Texto" rows={1} defaultValue={edit.text} onFocus={(e) => e.currentTarget.select()} onBlur={(e) => finish(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur() }
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEdit(null) }
              }}
              className="absolute block border-0 outline-none resize-none overflow-hidden whitespace-pre font-semibold [field-sizing:content]"
              style={{ left: edit.x * scale, top: edit.y * scale, minWidth: f * 1.5, fontSize: f, lineHeight: LINE, padding: `${PAD[1] * f}px ${PAD[0] * f}px`, borderRadius: f * 0.3, background: edit.color, color: inkOn(edit.color) }} />
          )}
        </div>
      )}
    </div>
  )
}
