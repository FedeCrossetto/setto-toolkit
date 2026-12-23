import { bounds, fontSize, LINE, norm, PAD, penWidth, stepRadius, stroke, type Measure, type Shape } from '../../../src/plugins/captures/draw'

const FONT = '"Inter Variable", "Segoe UI Variable Text", "Segoe UI", sans-serif'
const font = (px: number): string => `600 ${px}px ${FONT}`
let ruler: CanvasRenderingContext2D | null = null
export const measure: Measure = (line, px) => {
  ruler ??= document.createElement('canvas').getContext('2d')!
  ruler.font = font(px)
  return ruler.measureText(line).width
}

/** Letra negra o blanca, la que se lea mejor sobre ese color. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160 ? '#1d1d1d' : '#ffffff'
}

/** Dibuja las marcas en píxeles de la imagen original. `u` es la escala de los trazos. */
export function paint(ctx: CanvasRenderingContext2D, shapes: Shape[], u: number): void {
  for (const s of shapes) {
    ctx.save()
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    if (s.kind === 'pen') {
      ctx.lineWidth = penWidth(s, u)
      ctx.beginPath()
      // Curvas entre los puntos medios: el trazo no queda quebrado.
      s.points.forEach(([x, y], i) => {
        const next = s.points[i + 1]
        if (!i) ctx.moveTo(x, y)
        else if (next) ctx.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2)
        else ctx.lineTo(x, y)
      })
      ctx.stroke()
    } else if (s.kind === 'text') {
      const b = bounds(s, u, measure), f = fontSize(s, u)
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, f * 0.3); ctx.fill()
      ctx.font = font(f); ctx.fillStyle = inkOn(s.color); ctx.textBaseline = 'middle'
      s.text.split('\n').forEach((line, i) => ctx.fillText(line, b.x + PAD[0] * f, b.y + (PAD[1] + (i + 0.53) * LINE) * f))
    } else if (s.kind === 'step') {
      const r = stepRadius(s, u)
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.fill()
      ctx.lineWidth = 2 * u; ctx.strokeStyle = inkOn(s.color); ctx.stroke()
      ctx.font = font(r * 1.1); ctx.fillStyle = inkOn(s.color); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText(String(s.n), s.x, s.y + r * 0.06)
    } else if (s.kind === 'arrow') {
      const w = stroke(s, u), ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1)
      const head = Math.min(w * 5, Math.hypot(s.x2 - s.x1, s.y2 - s.y1))
      ctx.lineWidth = w
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2 - Math.cos(ang) * head * 0.7, s.y2 - Math.sin(ang) * head * 0.7); ctx.stroke()
      ctx.lineWidth = w * 0.6
      ctx.beginPath(); ctx.moveTo(s.x2, s.y2)
      for (const a of [-0.46, 0.46]) ctx.lineTo(s.x2 - head * Math.cos(ang + a), s.y2 - head * Math.sin(ang + a))
      ctx.closePath(); ctx.fill(); ctx.stroke()
    } else {
      const r = norm(s.x1, s.y1, s.x2, s.y2)
      ctx.beginPath()
      if (s.kind === 'rect') { ctx.lineWidth = stroke(s, u); ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(5 * u, r.w / 2, r.h / 2)); ctx.stroke() }
      else {
        // «Tapar» es un color liso: algo pixelado a veces se puede volver a leer.
        if (s.kind === 'highlight') ctx.globalAlpha = 0.38
        ctx.rect(r.x, r.y, r.w, r.h); ctx.fill()
      }
    }
    ctx.restore()
  }
}
