import { useSyncExternalStore } from 'react'

/**
 * Aspecto de la app: tema, tamaño y tipo de letra, animaciones. Se guarda en localStorage
 * y se aplica sobre <html>; los colores de cada tema están en styles.css (`data-theme`).
 */
export const THEMES = [
  { id: 'claro', label: 'Claro', dark: false },
  { id: 'arena', label: 'Arena', dark: false },
  { id: 'niebla', label: 'Niebla', dark: false },
  { id: 'salvia', label: 'Salvia', dark: false },
  { id: 'rosa', label: 'Rosa', dark: false },
  { id: 'nieve', label: 'Nieve', dark: false },
  { id: 'oscuro', label: 'Oscuro', dark: true },
  { id: 'medianoche', label: 'Medianoche', dark: true },
  { id: 'cafe', label: 'Café', dark: true },
  { id: 'bosque', label: 'Bosque', dark: true },
  { id: 'vino', label: 'Vino', dark: true },
  { id: 'negro', label: 'Negro', dark: true },
] as const
export type ThemeId = (typeof THEMES)[number]['id']

export const UI_FONTS = [
  { id: 'inter', label: 'Inter', css: "'Inter Variable'" },
  { id: 'segoe', label: 'Segoe UI (Windows)', css: "'Segoe UI Variable Text', 'Segoe UI'" },
  { id: 'verdana', label: 'Verdana', css: 'Verdana' },
]
export const CODE_FONTS = [
  { id: 'jetbrains', label: 'JetBrains Mono', css: "'JetBrains Mono'" },
  { id: 'cascadia', label: 'Cascadia Code', css: "'Cascadia Code', 'Cascadia Mono'" },
  { id: 'consolas', label: 'Consolas', css: 'Consolas' },
]

/** De a 10 %: los valores intermedios dejan el texto borroso en Windows. */
export const SCALE = { min: 80, max: 150, step: 10, base: 100 }
export const CODE = { min: 10, max: 24, step: 1, base: 13 }

/** Compacto achica la unidad de espacio de toda la app (`data-density` en styles.css). */
export type Density = 'compact' | 'roomy'

interface Look {
  /** 'system': claro u oscuro según Windows, con el tema elegido para cada uno */
  mode: 'light' | 'dark' | 'system'
  light: ThemeId; dark: ThemeId
  scale: number; code: number
  uiFont: string; codeFont: string
  motion: boolean
  /** Alto de menús, botones y filas (la letra no cambia) */
  density: Density
}
const BASE: Look = { mode: 'light', light: 'claro', dark: 'oscuro', scale: SCALE.base, code: CODE.base, uiFont: 'inter', codeFont: 'jetbrains', motion: true, density: 'compact' }
const KEY = 'setto2:look'
const media = window.matchMedia('(prefers-color-scheme: dark)')
/** El widget y la ventanita de textos guardados tienen medidas fijas: usan el tema pero no la densidad. */
const fixed = /^#(widget|picker|snip)$/.test(window.location.hash)
/** Sin agrandar: el widget por sus medidas, el recorte porque cada punto tiene que caer sobre la pantalla. */
const widget = fixed && window.location.hash !== '#picker'

const clamp = (v: unknown, r: typeof SCALE): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(r.max, Math.max(r.min, Math.round(v / r.step) * r.step)) : r.base)
const theme = (v: unknown, dark: boolean): ThemeId => THEMES.find((t) => t.id === v && t.dark === dark)?.id ?? (dark ? 'oscuro' : 'claro')

function read(): Look {
  let s: Partial<Look> = {}
  try { s = (JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Look> | null) ?? { mode: localStorage.getItem('setto2:theme') as Look['mode'] } } catch { /* valores de fábrica */ }
  return {
    mode: s.mode === 'dark' || s.mode === 'system' ? s.mode : 'light',
    light: theme(s.light, false), dark: theme(s.dark, true),
    scale: clamp(s.scale, SCALE), code: clamp(s.code, CODE),
    uiFont: UI_FONTS.find((f) => f.id === s.uiFont)?.id ?? BASE.uiFont,
    codeFont: CODE_FONTS.find((f) => f.id === s.codeFont)?.id ?? BASE.codeFont,
    motion: s.motion !== false,
    density: s.density === 'roomy' ? 'roomy' : 'compact',
  }
}

let look = read()
const subs = new Set<() => void>()
const subscribe = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useLook = (): Look => useSyncExternalStore(subscribe, () => look)

export const isDark = (): boolean => look.mode === 'dark' || (look.mode === 'system' && media.matches)
export const useDark = (): boolean => useSyncExternalStore(subscribe, isDark)
/** Alto de una línea de código, en px enteros. */
export const codeLine = (size: number): number => Math.round(size * 1.6)

export function applyLook(): void {
  const el = document.documentElement, dark = isDark()
  el.classList.toggle('dark', dark)
  el.classList.toggle('calm', !look.motion)
  el.dataset['density'] = fixed ? 'roomy' : look.density
  el.dataset['theme'] = dark ? look.dark : look.light
  el.style.setProperty('--ui-font', UI_FONTS.find((f) => f.id === look.uiFont)!.css)
  el.style.setProperty('--code-font', CODE_FONTS.find((f) => f.id === look.codeFont)!.css)
  el.style.setProperty('--zoom', String(look.scale / 100))
  el.style.setProperty('--code-size', `${look.code}px`)
  el.style.setProperty('--code-line', `${codeLine(look.code)}px`)
  try {
    window.api.setZoomFactor(widget ? 1 : look.scale / 100)
    if (!widget) window.api.send('app:theme', dark, look.mode === 'system')
  } catch { /* sin puente */ }
  subs.forEach((f) => f())
}

export function setLook(patch: Partial<Look>): void {
  const next = { ...look, ...patch }
  next.scale = clamp(next.scale, SCALE); next.code = clamp(next.code, CODE)
  const code = next.code !== look.code || next.codeFont !== look.codeFont
  const resized = next.density !== look.density
  look = next
  localStorage.setItem(KEY, JSON.stringify(look))
  applyLook()
  // Los editores abiertos vuelven a medir sus líneas.
  if (code || resized) window.dispatchEvent(new Event('resize'))
}

/** Elegir un tema. Siguiendo a Windows, cambia sólo el del día o el de la noche. */
export function pickTheme(id: ThemeId): void {
  const dark = THEMES.find((t) => t.id === id)!.dark
  setLook({ [dark ? 'dark' : 'light']: id, ...(look.mode !== 'system' && { mode: dark ? 'dark' : 'light' }) })
}
export const toggleDark = (): void => setLook({ mode: isDark() ? 'light' : 'dark' })

media.addEventListener('change', () => { if (look.mode === 'system') applyLook() })
// Cambió en la otra ventana (principal ↔ widget).
window.addEventListener('storage', (e) => { if (e.key === KEY) { look = read(); applyLook() } })

/** Ctrl + y Ctrl − cambian el tamaño de la app, Ctrl 0 lo repone. Ctrl y la rueda sobre código, su letra. */
export function sizeShortcuts(): () => void {
  let turned = 0
  const key = (e: KeyboardEvent): void => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return
    const by = e.key === '+' || e.key === '=' ? 1 : e.key === '-' || e.key === '_' ? -1 : e.key === '0' ? 0 : null
    if (by === null) return
    e.preventDefault()
    setLook({ scale: by ? look.scale + by * SCALE.step : SCALE.base })
  }
  const wheel = (e: WheelEvent): void => {
    if (!e.ctrlKey || !(e.target as Element).closest?.('.code')) return
    e.preventDefault()
    turned += e.deltaY
    if (Math.abs(turned) < 50) return
    setLook({ code: look.code + (turned < 0 ? 1 : -1) })
    turned = 0
  }
  window.addEventListener('keydown', key)
  window.addEventListener('wheel', wheel, { passive: false, capture: true })
  return () => { window.removeEventListener('keydown', key); window.removeEventListener('wheel', wheel, { capture: true }) }
}
