import { useEffect, useSyncExternalStore } from 'react'

/**
 * Sonidos de la interfaz, hechos con Web Audio (sin archivos). El carácter sale del video que
 * pasó el usuario: clic seco al apretar y al soltar, un «pop» que sube cuando algo aparece y
 * una campanita de dos notas cuando algo salió bien.
 * Sólo acompañan lo que el usuario acaba de hacer o estaba esperando; lo automático no suena.
 */
export type Sound = 'press' | 'release' | 'pop' | 'copy' | 'ok' | 'done' | 'remove' | 'undo' | 'error'

/** Nota: frecuencia, cuándo entra, cuánto dura, volumen y, si se desliza, hasta qué frecuencia. */
interface Note { hz: number; at?: number; len: number; vol: number; to?: number }
const bell = (hz: number, at: number, vol = 0.5): Note => ({ hz, at, len: 0.34, vol })
const NOTES: Record<Exclude<Sound, 'press' | 'release'>, Note[]> = {
  pop: [{ hz: 420, to: 1000, len: 0.075, vol: 0.42 }],
  copy: [bell(880, 0), bell(1174.66, 0.1)],
  ok: [bell(587.33, 0), bell(880, 0.1)],
  done: [bell(880, 0), bell(1174.66, 0.1), bell(1479.98, 0.2, 0.42)],
  remove: [{ hz: 820, to: 330, len: 0.1, vol: 0.5 }],
  undo: [{ hz: 330, to: 820, len: 0.1, vol: 0.5 }],
  error: [{ hz: 233.08, len: 0.16, vol: 0.5 }, { hz: 196, at: 0.13, len: 0.26, vol: 0.5 }],
}
/** Armónicos de la campanita: [múltiplo, proporción, cuánto más rápido se apaga]. */
const PARTIALS = [[1, 1, 1], [2, 0.4, 0.6], [3, 0.1, 0.35]] as const
const VOLUME = 0.13

const noise = new WeakMap<BaseAudioContext, AudioBuffer>()
function noiseOf(ctx: BaseAudioContext): AudioBuffer {
  let b = noise.get(ctx)
  if (!b) {
    b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.05), ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    noise.set(ctx, b)
  }
  return b
}

function fade(ctx: BaseAudioContext, t: number, len: number, vol: number, attack: number): GainNode {
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(vol, t + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  return g
}

/** Clic de mouse: un chasquido con cuerpo en 1900 Hz que se apaga en unos 15 ms. Al soltar, más chico. */
function click(ctx: BaseAudioContext, out: AudioNode, t: number, vol: number): number {
  const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), body = ctx.createOscillator()
  src.buffer = noiseOf(ctx)
  band.type = 'bandpass'; band.frequency.value = 1900; band.Q.value = 2.2
  src.connect(band).connect(fade(ctx, t, 0.045, vol * 3.4, 0.001)).connect(out)
  body.frequency.value = 1900
  body.connect(fade(ctx, t, 0.035, vol * 0.45, 0.001)).connect(out)
  src.start(t); body.start(t); body.stop(t + 0.05)
  return 0.06
}

/** Programa el sonido en `ctx` y devuelve cuánto dura. */
export function schedule(ctx: BaseAudioContext, s: Sound, t0: number): number {
  const master = ctx.createGain()
  master.gain.value = VOLUME
  master.connect(ctx.destination)
  if (s === 'press' || s === 'release') return click(ctx, master, t0, s === 'press' ? 0.5 : 0.24)
  let end = 0
  for (const { hz, at = 0, len, vol, to } of NOTES[s]) {
    const t = t0 + at
    // Lo que se desliza es un tono puro; las notas fijas llevan armónicos, como una campanita.
    for (const [mult, mix, short] of to ? PARTIALS.slice(0, 1) : PARTIALS) {
      const osc = ctx.createOscillator()
      osc.frequency.setValueAtTime(hz * mult, t)
      if (to) osc.frequency.exponentialRampToValueAtTime(to, t + len * 0.8)
      osc.connect(fade(ctx, t, len * short, vol * mix, 0.004)).connect(master)
      osc.start(t); osc.stop(t + len + 0.01)
    }
    end = Math.max(end, at + len)
  }
  return end + 0.05
}

const KEY = 'setto2:sounds'
let on = localStorage.getItem(KEY) !== '0'
const subs = new Set<() => void>()
const changed = (): void => { on = localStorage.getItem(KEY) !== '0'; subs.forEach((f) => f()) }
window.addEventListener('storage', (e) => { if (e.key === KEY) changed() })
export const useSounds = (): boolean => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => on)
export function setSounds(v: boolean): void { localStorage.setItem(KEY, v ? '1' : '0'); changed(); play('ok') }

let ctx: AudioContext | null = null
let idle: ReturnType<typeof setTimeout> | undefined
const last = new Map<Sound, number>()
export function play(s: Sound): void {
  // Dos iguales casi juntos suenan como uno.
  const now = performance.now()
  if (!on || now - (last.get(s) ?? -1000) < 60) return
  last.set(s, now)
  try {
    ctx ??= new AudioContext({ latencyHint: 'interactive' })
    const c = ctx
    void c.resume().then(() => {
      schedule(c, s, c.currentTime + 0.01)
      // Suelta la placa de sonido cuando no se usa.
      clearTimeout(idle)
      idle = setTimeout(() => void c.suspend(), 3000)
    }, () => undefined)
  } catch { /* sin salida de audio */ }
}

/** Clic al apretar y al soltar un botón, una pestaña o un interruptor. Las listas y el texto no suenan. */
export function clickSounds(): () => void {
  let held = false
  const down = (e: PointerEvent): void => {
    const el = e.button === 0 && (e.target as Element).closest?.('.btn, nav button, [role=tab], [role=switch], [role=menuitem], [role=option], [role=radio]')
    held = !!el && !el.hasAttribute('disabled')
    if (held) play('press')
  }
  const up = (): void => { if (held) play('release'); held = false }
  window.addEventListener('pointerdown', down, true)
  window.addEventListener('pointerup', up, true)
  return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up, true) }
}
/** «Pop» al montarse: diálogos y buscadores. */
export function usePop(): void { useEffect(() => play('pop'), []) }
