import { useEffect, useSyncExternalStore } from 'react'

/**
 * Sonidos de la interfaz, hechos con Web Audio (sin archivos). El carácter sale del video que
 * pasó el usuario: clic seco al apretar y al soltar, un «pop» que sube cuando algo aparece y
 * una campanita de dos notas cuando algo salió bien.
 * Sólo acompañan lo que el usuario acaba de hacer o estaba esperando; lo automático no suena.
 */
export type Sound = 'press' | 'release' | 'pop' | 'copy' | 'ok' | 'done' | 'remove' | 'undo' | 'error' | 'summon' | 'shutter'

/** Nota: frecuencia, cuándo entra, cuánto dura, volumen y, si se desliza, hasta qué frecuencia. */
interface Note { hz: number; at?: number; len: number; vol: number; to?: number }
const bell = (hz: number, at: number, vol = 0.5): Note => ({ hz, at, len: 0.34, vol })
const NOTES: Record<Exclude<Sound, 'press' | 'release'>, Note[]> = {
  // La ventanita de pegar: tres golpes suaves de madera, casi juntos, sobre un soplo.
  summon: [{ hz: 392, len: 0.26, vol: 0.42 }, { hz: 587.33, at: 0.05, len: 0.28, vol: 0.4 }, { hz: 783.99, at: 0.1, len: 0.36, vol: 0.36 }],
  // Recorte de pantalla: el doble chasquido de una cámara y una nota de madera al cerrar.
  shutter: [{ hz: 1046.5, at: 0.085, len: 0.22, vol: 0.26 }],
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
/** Madera (marimba): el armónico queda lejos y se apaga enseguida, sin brillo de campana. */
const WOOD = [[1, 1, 1], [3.93, 0.16, 0.22]] as const
/** Volumen general. «Medio» se oye por encima de un video de fondo; el original era «Bajo». */
export const VOLUMES = [{ id: 'low', label: 'Bajo', gain: 0.13 }, { id: 'mid', label: 'Medio', gain: 0.34 }, { id: 'high', label: 'Alto', gain: 0.7 }] as const
export type Volume = (typeof VOLUMES)[number]['id']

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

/** Soplo: aire que se abre de grave a agudo y se va. */
function breath(ctx: BaseAudioContext, out: AudioNode, t: number): void {
  const len = 0.24, b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate), d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource(), band = ctx.createBiquadFilter()
  src.buffer = b
  band.type = 'bandpass'; band.Q.value = 0.9
  band.frequency.setValueAtTime(420, t); band.frequency.exponentialRampToValueAtTime(2600, t + 0.18)
  src.connect(band).connect(fade(ctx, t, len, 0.2, 0.08)).connect(out)
  src.start(t)
}

/** Programa el sonido en `ctx` y devuelve cuánto dura. */
export function schedule(ctx: BaseAudioContext, s: Sound, t0: number, gain = 0.34): number {
  const master = ctx.createGain()
  master.gain.value = gain
  master.connect(ctx.destination)
  if (s === 'press' || s === 'release') return click(ctx, master, t0, s === 'press' ? 0.5 : 0.24)
  if (s === 'summon') breath(ctx, master, t0)
  if (s === 'shutter') { click(ctx, master, t0, 0.5); click(ctx, master, t0 + 0.075, 0.38) }
  let end = 0
  for (const { hz, at = 0, len, vol, to } of NOTES[s]) {
    const t = t0 + at
    // Lo que se desliza es un tono puro; las notas fijas llevan armónicos, como una campanita.
    for (const [mult, mix, short] of s === 'summon' || s === 'shutter' ? WOOD : to ? PARTIALS.slice(0, 1) : PARTIALS) {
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

const KEY = 'setto2:sounds', VOLUME_KEY = 'setto2:volume'
const readVolume = (): Volume => VOLUMES.find((v) => v.id === localStorage.getItem(VOLUME_KEY))?.id ?? 'mid'
let on = localStorage.getItem(KEY) !== '0'
let volume = readVolume()
const subs = new Set<() => void>()
const changed = (): void => { on = localStorage.getItem(KEY) !== '0'; volume = readVolume(); subs.forEach((f) => f()) }
window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === VOLUME_KEY) changed() })
const subscribe = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useSounds = (): boolean => useSyncExternalStore(subscribe, () => on)
export const useVolume = (): Volume => useSyncExternalStore(subscribe, () => volume)
export function setVolume(v: Volume): void { localStorage.setItem(VOLUME_KEY, v); changed(); play('done') }
export function setSounds(v: boolean): void { localStorage.setItem(KEY, v ? '1' : '0'); changed(); play('ok') }

let ctx: AudioContext | null = null
let idle: ReturnType<typeof setTimeout> | undefined
/**
 * El audio por monitor (HDMI, DisplayPort) se duerme en silencio y tarda en despertar: un clic de
 * 15 ms se pierde entero. Mientras se usa la app queda abierto, con un ruido que no se oye (−80 dB)
 * porque algunos monitores también se duermen si la señal es cero. Sin uso, se suelta.
 */
const AWAKE_MS = 45_000
function awake(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    const src = ctx.createBufferSource(), g = ctx.createGain()
    src.buffer = noiseOf(ctx); src.loop = true
    g.gain.value = 0.0001
    src.connect(g).connect(ctx.destination)
    src.start()
  }
  const c = ctx
  clearTimeout(idle)
  idle = setTimeout(() => void c.suspend(), AWAKE_MS)
  return c
}
let seen = -Infinity
const active = (): void => {
  const now = performance.now()
  if (!on || now - seen < 1000) return
  seen = now
  try { void awake().resume().catch(() => undefined) } catch { /* sin salida de audio */ }
}
for (const e of ['pointermove', 'keydown', 'focus']) window.addEventListener(e, active, { passive: true, capture: true })

const last = new Map<Sound, number>()
export function play(s: Sound): void {
  // Dos iguales casi juntos suenan como uno.
  const now = performance.now()
  if (!on || now - (last.get(s) ?? -1000) < 60) return
  last.set(s, now)
  try {
    const c = awake()
    void c.resume().then(() => { schedule(c, s, c.currentTime + 0.01, VOLUMES.find((v) => v.id === volume)!.gain) }, () => undefined)
  } catch { /* sin salida de audio */ }
}

/** Clic al apretar y al soltar un botón, una pestaña o un interruptor. Las listas, el texto y los módulos de la barra lateral no suenan. */
export function clickSounds(): () => void {
  let held = false
  const down = (e: PointerEvent): void => {
    const el = e.button === 0 && (e.target as Element).closest?.('.btn, main nav button, [role=tab], [role=switch], [role=menuitem], [role=option], [role=radio]')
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
