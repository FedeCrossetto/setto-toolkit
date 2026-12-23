import { currentMes, movimientosToCsv, type Movimiento } from '../../../src/plugins/gastos/analytics'
import { fmt, hoyDDMM, mesLong } from '../../../src/plugins/gastos/format'
import { ultimoMetodo, type DueItem } from '../../../src/plugins/gastos/month'
import type { Gasto, PagoMensual, Servicio } from '../../../src/plugins/gastos/types'
import { plural } from '../../lib/format'
import { call } from '../../lib/ipc'
import { confirm } from '../../ui/modal'
import { removeWithUndo, toast, toastError } from '../../ui/toast'
import { deleteGasto, deletePago, deleteServicio, done, expenses, savePago, savePagos, saveServicio, setPrefs } from './store'

export const money = (n: number, moneda: 'ARS' | 'USD' = 'ARS'): string => `${moneda === 'USD' ? 'US$' : '$'} ${fmt(n)}`
/** «noviembre», o «noviembre 2025» si no es de este año. */
export const mesName = (mes: string): string => {
  const [m, y] = mesLong(mes).toLowerCase().split(' ')
  return y === currentMes().slice(0, 4) ? m! : `${m} ${y}`
}
const nameOf = (servicioId: string): string => expenses().data.servicios.find((x) => x.id === servicioId)?.nombre ?? 'Pago'

export async function pay(it: DueItem, monto: number): Promise<void> {
  const pago: PagoMensual = {
    ...it.pago, monto, pagado: true, fecha: it.pago.fecha ?? hoyDDMM(),
    metodoPago: it.pago.metodoPago ?? ultimoMetodo(expenses().data.pagos, it.servicio.id),
  }
  if (await savePago(pago)) done(`${it.servicio.nombre} pagado: ${money(monto)}`, () => (it.nuevo ? deletePago(pago.id) : savePago(it.pago)))
}

/** Guarda un plan. Si nace de un pago que ya existía, su primera cuota lo reemplaza. */
export async function savePlan(cuotas: PagoMensual[], before?: PagoMensual): Promise<void> {
  if (!await savePagos(cuotas)) return
  done(`Plan en ${cuotas.length} cuotas guardado`, async () => {
    for (const c of cuotas) if (c.id !== before?.id) await deletePago(c.id)
    if (before) await savePago({ ...before, cuota: null })
  })
}

export const removePago = (p: PagoMensual): void => removeWithUndo(p.id, `Pago borrado: ${nameOf(p.servicioId)}`, () => deletePago(p.id))
export const removeGasto = (g: Gasto): void => removeWithUndo(g.id, `Gasto borrado: ${g.descripcion}`, () => deleteGasto(g.id))

export function skip(it: DueItem, mes: string): void {
  const before = expenses().prefs.omitidos ?? {}
  setPrefs({ omitidos: { ...before, [mes]: [...(before[mes] ?? []), it.servicio.id] } })
  done(`${it.servicio.nombre}: nada que pagar en ${mesName(mes)}`, async () => {
    const now = expenses().prefs.omitidos ?? {}
    setPrefs({ omitidos: { ...now, [mes]: (now[mes] ?? []).filter((x) => x !== it.servicio.id) } })
  })
}

export async function toggleServicio(x: Servicio): Promise<void> {
  if (await saveServicio({ ...x, activo: !x.activo })) done(x.activo ? `${x.nombre} dado de baja` : `${x.nombre} activo de nuevo`, () => saveServicio(x))
}

export async function removeServicio(x: Servicio): Promise<boolean> {
  const n = expenses().data.pagos.filter((p) => p.servicioId === x.id).length
  const ok = await confirm({
    title: `¿Borrar ${x.nombre}?`, confirmLabel: 'Borrar', danger: true,
    message: n ? `Se borra también su historial (${plural(n, 'pago', 'pagos')}). Si dejaste de pagarlo, conviene darlo de baja: se conserva todo.` : 'No tiene pagos cargados.',
  })
  if (ok && await deleteServicio(x.id)) toast(`${x.nombre} borrado`)
  return ok
}

export function exportCsv(movs: Movimiento[], label: string): void {
  call<{ ok: boolean }>('gastos:export-csv', { filename: `gastos-${label.toLowerCase().replace(/\s+/g, '-')}.csv`, content: movimientosToCsv(movs) })
    .then((r) => { if (r.ok) toast('Archivo guardado') }, toastError)
}
