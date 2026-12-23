import { useSyncExternalStore } from 'react'
import type { GastosData } from '../../../src/plugins/gastos/analytics'
import { registerGastosWriter, notifyGastosChanged, type WriteOutcome } from '../../../src/plugins/gastos/direct-write'
import { friendlyGastosError } from '../../../src/plugins/gastos/format'
import { loadLocalState, writeCache, writeLastSynced, writePendingWrites, writePrefs } from '../../../src/plugins/gastos/local-store'
import { applyWrite, applyWrites, classifyWriteError, dropSuperseded, enqueue, flushQueue, missingTableFromError, settleQueue } from '../../../src/plugins/gastos/sync-queue'
import type { Gasto, GastosLoadResult, GastosPrefs, PagoMensual, PendingWrite, Servicio } from '../../../src/plugins/gastos/types'
import { call } from '../../lib/ipc'
import { dismiss, toast, toastError } from '../../ui/toast'

/**
 * Datos de Gastos. La nube (Supabase) manda; acá hay una copia que se ve al instante y una cola con
 * lo que todavía no subió. Vive fuera de React: sigue sincronizando aunque se cambie de módulo.
 */
interface State {
  data: GastosData
  prefs: GastosPrefs
  /** Ya se leyó lo guardado en este equipo (o llegó algo de la nube) */
  ready: boolean
  sync: 'ok' | 'busy' | 'pending' | 'error'
  /** Último problema al hablar con la nube */
  error: string | null
  /** No hay conexión configurada: todo queda en este equipo */
  local: boolean
  pending: number
  missing: string[]
}

let s: State = { data: { servicios: [], pagos: [], gastos: [] }, prefs: {}, ready: false, sync: 'busy', error: null, local: false, pending: 0, missing: [] }
const subs = new Set<() => void>()
const set = (p: Partial<State>): void => { s = { ...s, ...p }; subs.forEach((f) => f()) }

let queue: PendingWrite[] = []
let version: string | null = null
let busy = false
let refetch = false
/** Escrituras hechas mientras se trae todo: se vuelven a aplicar encima para que no se pierdan. */
let recent: PendingWrite[] = []
const flying = new Set<PendingWrite>()
let timer: ReturnType<typeof setTimeout> | undefined
let lastFocus = 0

const setData = (data: GastosData): void => { set({ data }); writeCache(data) }
const setQueue = (q: PendingWrite[]): void => { queue = q; void writePendingWrites(q); set({ pending: q.length }) }
const setVersion = (v: string | null): void => { version = v; writeLastSynced(v) }
const addMissing = (t: string): void => { if (!s.missing.includes(t)) set({ missing: [...s.missing, t] }) }

export function setPrefs(p: GastosPrefs): void { set({ prefs: { ...s.prefs, ...p } }); writePrefs(p); notifyGastosChanged() }

async function push(): Promise<void> {
  if (!queue.length) return
  const r = await flushQueue([...queue], (w) => call(w.channel, ...w.args))
  r.missing.forEach(addMissing)
  // Sólo sale de la cola lo que ya se resolvió: lo que se sumó mientras tanto queda.
  setQueue(settleQueue(queue, r))
  if (r.rejected[0]) {
    refetch = true
    toastError(`La nube rechazó ${r.rejected.length === 1 ? 'un cambio' : `${r.rejected.length} cambios`} y se descartó: ${friendlyGastosError(r.rejected[0].error)}`)
  }
  if (r.error) throw r.error
}

async function pull(): Promise<void> {
  recent = [...flying]
  const [res, remote] = await Promise.all([call<GastosLoadResult>('gastos:load'), call<string | null>('gastos:remote-version-get').catch(() => null)])
  const missing = res.missingTables ?? []
  // De una tabla que no existe en la nube, lo de este equipo es lo único que hay.
  const pick = <K extends keyof GastosData>(k: K): GastosData[K] => (missing.includes(k) ? s.data[k] : res[k])
  const base: GastosData = { servicios: [...pick('servicios')].sort((a, b) => a.orden - b.orden), pagos: pick('pagos'), gastos: pick('gastos') }
  set({ missing })
  setData(applyWrites(base, [...queue, ...recent]))
  setVersion(remote)
}

/**
 * Sube lo pendiente y trae lo nuevo. `mine`: el cambio de versión es por lo que acabamos de guardar,
 * así que no hace falta volver a traer todo.
 */
export async function sync(opts: { mine?: boolean; force?: boolean } = {}): Promise<void> {
  if (busy) return
  busy = true
  const failed = s.sync === 'error'
  set({ sync: 'busy' })
  try {
    await push()
    const remote = opts.force ? null : await call<string | null>('gastos:remote-version-get')
    if (opts.force || refetch || failed || !version || (remote !== version && !opts.mine)) { refetch = false; await pull() }
    else setVersion(remote)
    set({ sync: queue.length ? 'pending' : 'ok', error: null, local: false, ready: true })
  } catch (e) {
    set({ sync: 'error', error: friendlyGastosError(String(e)), local: /SUPABASE_NOT_CONFIGURED/.test(String(e)), ready: true })
  } finally { busy = false }
}

async function write(w: PendingWrite): Promise<WriteOutcome> {
  const before = s.data
  const after = applyWrite(before, w)
  setData(after)
  recent.push(w); flying.add(w)
  try {
    await call(w.channel, ...w.args)
    const q = dropSuperseded(queue, w)
    if (q !== queue) setQueue(q)
    clearTimeout(timer)
    timer = setTimeout(() => void sync({ mine: true }), 1500)
    return { ok: true, queued: false }
  } catch (e) {
    const kind = classifyWriteError(e), msg = friendlyGastosError(String(e))
    if (kind === 'rejected') {
      recent = recent.filter((x) => x !== w)
      if (s.data === after) setData(before)
      else refetch = true
      toastError(`No se pudo guardar: ${msg}`)
      return { ok: false, error: msg }
    }
    setQueue(enqueue(queue, w))
    if (kind === 'missing-table') { const t = missingTableFromError(e); if (t) addMissing(t); if (!busy) set({ sync: 'pending' }) }
    else if (!busy) set({ sync: 'error', error: msg, local: /SUPABASE_NOT_CONFIGURED/.test(String(e)) })
    return { ok: true, queued: true }
  } finally { flying.delete(w); notifyGastosChanged() }
}

const save = (channel: string, arg: unknown): Promise<boolean> => write({ channel, args: [arg] }).then((r) => r.ok)
export const saveServicio = (x: Servicio): Promise<boolean> => save('gastos:save-servicio', x)
export const deleteServicio = (id: string): Promise<boolean> => save('gastos:delete-servicio', id)
export const savePago = (x: PagoMensual): Promise<boolean> => save('gastos:save-pago', x)
export const savePagos = (x: PagoMensual[]): Promise<boolean> => save('gastos:save-pagos-bulk', x)
export const deletePago = (id: string): Promise<boolean> => save('gastos:delete-pago', id)
export const saveGasto = (x: Gasto): Promise<boolean> => save('gastos:save-gasto', x)
export const deleteGasto = (id: string): Promise<boolean> => save('gastos:delete-gasto', id)

let last = 0
/** Aviso de algo ya hecho, con «Deshacer». Queda sólo el último: al pagar varios seguidos no se apilan. */
export const done = (text: string, undo: () => Promise<unknown>): void => {
  dismiss(last)
  last = toast(text, 'ok', { ms: 6000, action: { label: 'Deshacer', run: () => { undo().then(() => toast('Deshecho', 'info'), toastError) } } })
}

let started = false
function start(): void {
  if (started) return
  started = true
  registerGastosWriter(write)
  window.addEventListener('focus', () => { if (Date.now() - lastFocus > 60_000) { lastFocus = Date.now(); void sync() } })
  void loadLocalState().then(({ cache, pending }) => {
    queue = pending
    version = cache.lastSynced
    set({ prefs: cache.prefs, pending: pending.length, ...(cache.data ? { data: applyWrites(cache.data, pending), ready: true } : {}) })
    return sync({ force: true })
  })
}

export const expenses = (): State => s

export function useExpenses(): State {
  return useSyncExternalStore((f) => { start(); subs.add(f); return () => { subs.delete(f) } }, () => s)
}
