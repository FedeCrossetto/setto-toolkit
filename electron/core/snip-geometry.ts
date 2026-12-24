/** Cuentas del recorte de pantalla (snip.ts), aparte para poder probarlas. */
export interface Box { x: number; y: number; w: number; h: number }

const inside = (b: Box, x: number, y: number): boolean => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h

/** `list` viene de adelante hacia atrás. */
export const topmostAt = <T extends Box>(list: T[], x: number, y: number): T | null => list.find((b) => inside(b, x, y)) ?? null

/** Ventanas que se ven dentro de la zona: la de más adelante en una grilla de puntos. */
export function windowsUnder<T extends Box>(list: T[], box: Box, n = 12): T[] {
  const seen = new Set<T>()
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const w = topmostAt(list, box.x + (box.w * (i + 0.5)) / n, box.y + (box.h * (j + 0.5)) / n)
      if (w) seen.add(w)
    }
  }
  return [...seen]
}

/** De puntos de pantalla a píxeles de la foto, sin salirse. null si no queda nada. */
export function toPixels(box: unknown, view: { width: number; height: number }, image: { width: number; height: number }): { x: number; y: number; width: number; height: number } | null {
  const b = box as Partial<Box> | null
  if (!b || ![b.x, b.y, b.w, b.h].every((v) => typeof v === 'number' && Number.isFinite(v))) return null
  const kx = image.width / view.width, ky = image.height / view.height
  const clamp = (v: number, max: number): number => Math.min(max, Math.max(0, Math.round(v)))
  const x = clamp(b.x! * kx, image.width), y = clamp(b.y! * ky, image.height)
  const width = clamp((b.x! + b.w!) * kx, image.width) - x, height = clamp((b.y! + b.h!) * ky, image.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}
