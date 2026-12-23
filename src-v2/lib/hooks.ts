import { createContext, useContext, useEffect, useRef, useState } from 'react'

/** ¿El módulo está a la vista? Los módulos visitados quedan montados (ocultos) para no perder su estado. */
export const ActiveContext = createContext(true)
export const useActive = (): boolean => useContext(ActiveContext)

/** Repite `fn` mientras el módulo está a la vista y la ventana visible. La primera llamada es inmediata. */
export function usePoll(fn: () => void, ms: number): void {
  const active = useActive()
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    if (!active) return
    const run = (): void => { if (document.visibilityState === 'visible') ref.current() }
    ref.current()
    const t = setInterval(run, ms)
    document.addEventListener('visibilitychange', run)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', run) }
  }, [active, ms])
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}

const calm = (): boolean => document.documentElement.classList.contains('calm') || window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Número que sube hasta su valor (para los totales). */
export function useCountUp(target: number, ms = 600): number {
  const [n, setN] = useState(0)
  const shown = useRef(0)
  useEffect(() => {
    const from = shown.current
    if (from === target) return
    if (calm()) { shown.current = target; setN(target); return }
    const t0 = performance.now()
    let raf = 0
    const step = (t: number): void => {
      const p = Math.min(1, Math.max(0, (t - t0) / ms))
      shown.current = p === 1 ? target : from + (target - from) * (1 - (1 - p) ** 3)
      setN(shown.current)
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, ms])
  return n
}
