/** Marcas que se dibujan sobre una captura o un video: medidas, tocar, mover y tramos de tiempo. Sin DOM. */
export type Pt = [number, number]
export type Span = [number, number]
export interface Rect { x: number; y: number; w: number; h: number }
export type BoxKind = 'rect' | 'highlight' | 'cover'
/** `size`: 0 fino, 1 medio, 2 grueso. `t`: desde y hasta qué segundo se ve (sólo en videos). */
interface Base { id: string; color: string; size: number; t?: Span }
export type Shape = Base & (
  | { kind: BoxKind | 'arrow'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'pen'; points: Pt[] }
  | { kind: 'text'; x: number; y: number; text: string }
  | { kind: 'step'; x: number; y: number; n: number }
)

/** Escala de los trazos según el tamaño de la imagen: que se vean parecido en una chica y en una 4K. */
export const unit = (w: number, h: number): number => Math.min(4, Math.max(0.8, Math.max(w, h) / 1400))
export const stroke = (s: Shape, u: number): number => [2.5, 4.5, 8][s.size]! * u
export const penWidth = (s: Shape, u: number): number => [3, 6, 12][s.size]! * u
export const fontSize = (s: Pick<Shape, 'size'>, u: number): number => [17, 25, 38][s.size]! * u
export const stepRadius = (s: Shape, u: number): number => [13, 18, 26][s.size]! * u
export const LINE = 1.25
/** Aire del cartel alrededor del texto, en proporción a la letra. */
export const PAD: Pt = [0.45, 0.22]
/** Ancho de un renglón con esa letra. Sin canvas (tests) alcanza con una aproximación. */
export type Measure = (line: string, font: number) => number
const guess: Measure = (line, font) => line.length * font * 0.58

export const norm = (x1: number, y1: number, x2: number, y2: number): Rect => ({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) })

export function bounds(s: Shape, u: number, measure = guess): Rect {
  switch (s.kind) {
    case 'pen': {
      const xs = s.points.map((p) => p[0]), ys = s.points.map((p) => p[1]), m = penWidth(s, u) / 2
      const x = xs.reduce((a, b) => Math.min(a, b)), y = ys.reduce((a, b) => Math.min(a, b))
      return { x: x - m, y: y - m, w: xs.reduce((a, b) => Math.max(a, b)) - x + 2 * m, h: ys.reduce((a, b) => Math.max(a, b)) - y + 2 * m }
    }
    case 'text': {
      const lines = s.text.split('\n'), f = fontSize(s, u)
      return { x: s.x, y: s.y, w: Math.max(...lines.map((l) => measure(l, f))) + 2 * PAD[0] * f, h: (lines.length * LINE + 2 * PAD[1]) * f }
    }
    case 'step': { const r = stepRadius(s, u); return { x: s.x - r, y: s.y - r, w: 2 * r, h: 2 * r } }
    default: return norm(s.x1, s.y1, s.x2, s.y2)
  }
}

function toSegment([x, y]: Pt, [ax, ay]: Pt, [bx, by]: Pt): number {
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy
  const k = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0
  return Math.hypot(x - ax - k * dx, y - ay - k * dy)
}

/** La marca de más arriba en ese punto. */
export function hit(shapes: Shape[], p: Pt, u: number, tol: number, measure = guess): Shape | null {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]!
    if (s.kind === 'arrow') { if (toSegment(p, [s.x1, s.y1], [s.x2, s.y2]) <= tol + stroke(s, u)) return s; continue }
    if (s.kind === 'pen') { if (s.points.some((q, k) => toSegment(p, s.points[k - 1] ?? q, q) <= tol + penWidth(s, u) / 2)) return s; continue }
    const b = bounds(s, u, measure)
    if (p[0] < b.x - tol || p[0] > b.x + b.w + tol || p[1] < b.y - tol || p[1] > b.y + b.h + tol) continue
    // Un recuadro vacío se agarra del borde: lo de adentro sigue a mano.
    if (s.kind === 'rect') {
      const m = tol + stroke(s, u)
      if (p[0] > b.x + m && p[0] < b.x + b.w - m && p[1] > b.y + m && p[1] < b.y + b.h - m) continue
    }
    return s
  }
  return null
}

/** Puntos para estirar: las puntas de una flecha o las esquinas de un recuadro. */
export function handles(s: Shape): Pt[] {
  if (!('x1' in s)) return []
  return s.kind === 'arrow' ? [[s.x1, s.y1], [s.x2, s.y2]] : [[s.x1, s.y1], [s.x2, s.y1], [s.x2, s.y2], [s.x1, s.y2]]
}
export function moveHandle(s: Shape, i: number, [x, y]: Pt): Shape {
  if (!('x1' in s)) return s
  if (s.kind === 'arrow') return i === 0 ? { ...s, x1: x, y1: y } : { ...s, x2: x, y2: y }
  return { ...s, ...(i === 0 || i === 3 ? { x1: x } : { x2: x }), ...(i < 2 ? { y1: y } : { y2: y }) }
}
export function moveBy(s: Shape, dx: number, dy: number): Shape {
  if (s.kind === 'pen') return { ...s, points: s.points.map(([x, y]) => [x + dx, y + dy]) }
  return 'x1' in s ? { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy } : { ...s, x: s.x + dx, y: s.y + dy }
}

/** Con Mayús: flechas cada 45° y recuadros cuadrados. */
export function straight(kind: Shape['kind'], [ax, ay]: Pt, [bx, by]: Pt): Pt {
  const dx = bx - ax, dy = by - ay
  if (kind === 'arrow') {
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy)
    return [ax + Math.cos(ang) * len, ay + Math.sin(ang) * len]
  }
  const d = Math.max(Math.abs(dx), Math.abs(dy))
  return [ax + (dx < 0 ? -d : d), ay + (dy < 0 ? -d : d)]
}

/** Un clic sin arrastrar no deja una marca. */
export function tiny(s: Shape, u: number): boolean {
  if (s.kind === 'pen') return s.points.length < 2
  return 'x1' in s && (s.kind === 'arrow' ? Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 8 * u : Math.abs(s.x2 - s.x1) < 5 * u || Math.abs(s.y2 - s.y1) < 5 * u)
}
export const nextStep = (shapes: Shape[]): number => shapes.reduce((n, s) => (s.kind === 'step' ? Math.max(n, s.n) : n), 0) + 1

/** Recorte dentro de la imagen y en píxeles enteros; null si quedó en nada. */
export function cropRect([ax, ay]: Pt, [bx, by]: Pt, W: number, H: number): Rect | null {
  const cx = (v: number): number => Math.round(Math.min(W, Math.max(0, v))), cy = (v: number): number => Math.round(Math.min(H, Math.max(0, v)))
  const r = norm(cx(ax), cy(ay), cx(bx), cy(by))
  return r.w >= 8 && r.h >= 8 ? r : null
}

// ── Tramos de tiempo (videos) ────────────────────────────────────────────────

export const MIN_SPAN = 0.3
/** Lo que dura en pantalla una marca nueva. */
const NEW_SPAN = 4

export function newSpan(now: number, dur: number): Span {
  const a = Math.max(0, Math.min(now, dur - 1))
  return [a, Math.min(dur, a + NEW_SPAN)]
}
/** Correr un tramo entero o una de sus puntas, sin salirse del video ni darse vuelta. */
export function dragSpan([a, b]: Span, part: 'all' | 'a' | 'b', d: number, dur: number): Span {
  if (part === 'a') return [Math.max(0, Math.min(a + d, b - MIN_SPAN)), b]
  if (part === 'b') return [a, Math.min(dur, Math.max(b + d, a + MIN_SPAN))]
  const m = Math.max(-a, Math.min(d, dur - b))
  return [a + m, b + m]
}
/** Renglón de cada tramo para que en la línea de tiempo no se tapen. */
export function lanes(spans: Span[]): number[] {
  const ends: number[] = [], out = new Array<number>(spans.length)
  for (const i of spans.map((_, k) => k).sort((x, y) => spans[x]![0] - spans[y]![0])) {
    let l = ends.findIndex((e) => e <= spans[i]![0])
    if (l < 0) l = ends.length
    ends[l] = spans[i]![1]
    out[i] = l
  }
  return out
}
/** Marcas que se ven en el mismo tramo van en una sola capa: menos trabajo al exportar. */
export function layers(shapes: Shape[]): { span: Span; shapes: Shape[] }[] {
  const by = new Map<string, { span: Span; shapes: Shape[] }>()
  for (const s of shapes) {
    if (!s.t) continue
    const k = s.t.map((x) => x.toFixed(3)).join()
    const g = by.get(k)
    if (g) g.shapes.push(s); else by.set(k, { span: s.t, shapes: [s] })
  }
  return [...by.values()]
}
