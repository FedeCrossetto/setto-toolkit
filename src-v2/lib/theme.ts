import { useSyncExternalStore } from 'react'

export type ThemeMode = 'light' | 'dark' | 'system'
const KEY = 'setto2:theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')

const read = (): ThemeMode => {
  const v = localStorage.getItem(KEY)
  return v === 'dark' || v === 'system' ? v : 'light'
}
let mode = read()
const subs = new Set<() => void>()

export const isDark = (): boolean => mode === 'dark' || (mode === 'system' && media.matches)

export function applyTheme(): void {
  document.documentElement.classList.toggle('dark', isDark())
  try { window.api.send('app:theme', isDark()) } catch { /* sin puente */ }
  subs.forEach((f) => f())
}
media.addEventListener('change', () => { if (mode === 'system') applyTheme() })

// Cambió en la otra ventana (principal ↔ widget).
window.addEventListener('storage', (e) => { if (e.key === KEY) { mode = read(); applyTheme() } })

export function setTheme(m: ThemeMode): void { mode = m; localStorage.setItem(KEY, m); applyTheme() }

const subscribe = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useDark = (): boolean => useSyncExternalStore(subscribe, isDark)
