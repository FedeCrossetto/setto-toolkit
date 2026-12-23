/**
 * Lo que muestra Gastos en la v2 (puro, sin React ni IPC): qué falta pagar en un mes y la grilla
 * del año. Los pendientes del mes en curso se calculan, no se guardan: recién se escribe algo
 * cuando el usuario marca un pago.
 */
import { buildPendientes, currentMes, lastKnownMonto, monthsOfYear, type GastosData } from './analytics'
import { venceDate } from './reminders'
import type { PagoMensual, Servicio } from './types'

export interface DueItem {
  servicio: Servicio
  pago: PagoMensual
  /** Todavía no existe guardado: se crea al pagarlo */
  nuevo: boolean
  /** Último importe conocido; 0 si no hay ninguno */
  monto: number
  vence: Date | null
  /** Días hasta el vencimiento (negativo = vencido) */
  dias: number | null
}

const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/**
 * Lo que falta pagar en `mes`: lo guardado sin pagar y, sólo en el mes en curso, los servicios
 * activos que todavía no tienen su pago. Primero lo que vence antes.
 */
export function porPagar(
  data: GastosData, mes: string,
  opts: { hoy: Date; diasVencimiento?: Record<string, number>; omitidos?: Record<string, string[]> },
): DueItem[] {
  const servicios = new Map(data.servicios.map((s) => [s.id, s]))
  const omitidos = new Set(opts.omitidos?.[mes] ?? [])
  const pagados = data.pagos.filter((p) => p.pagado)
  const guardados = data.pagos.filter((p) => p.mes === mes && !p.pagado).map((pago) => ({ pago, nuevo: false }))
  const nuevos = mes === currentMes(opts.hoy) ? buildPendientes(data, mes).map((pago) => ({ pago, nuevo: true })) : []
  const out: DueItem[] = []
  for (const { pago, nuevo } of [...guardados, ...nuevos]) {
    const servicio = servicios.get(pago.servicioId)
    if (!servicio?.activo || (!pago.cuota && omitidos.has(servicio.id))) continue
    // Un pendiente guardado lleva el importe del día en que se creó: vale más el último pagado.
    const monto = pago.cuota ? pago.monto : lastKnownMonto(pagados, servicio.id, mes) || pago.monto
    const dia = opts.diasVencimiento?.[servicio.id]
    const texto = pago.cuota ? pago.cuota.vence : dia ? `${String(dia).padStart(2, '0')}/${mes.slice(5)}` : undefined
    const vence = texto ? venceDate(mes, texto) : null
    out.push({ servicio, pago, nuevo, monto, vence, dias: vence ? Math.round((vence.getTime() - startOfDay(opts.hoy)) / 86_400_000) : null })
  }
  return out.sort((a, b) => (a.vence?.getTime() ?? Infinity) - (b.vence?.getTime() ?? Infinity) || a.servicio.orden - b.servicio.orden || a.servicio.nombre.localeCompare(b.servicio.nombre))
}

/** Con qué se pagó la última vez ese servicio. */
export function ultimoMetodo(pagos: PagoMensual[], servicioId: string): string | undefined {
  let best: PagoMensual | undefined
  for (const p of pagos) if (p.servicioId === servicioId && p.pagado && p.metodoPago && (!best || p.mes > best.mes)) best = p
  return best?.metodoPago
}

export interface YearCell { pago: PagoMensual | null; planes: PagoMensual[][]; total: number }
export interface YearRow { servicio: Servicio; cells: YearCell[]; total: number; min: number; max: number }
export interface YearGrid { meses: string[]; grupos: { categoria: string; rows: YearRow[] }[]; totales: number[]; total: number }

/**
 * Servicios × meses. Suma sólo lo pagado. Un plan de pago va entero en el mes de la factura que
 * financia (el de su primera cuota). Los servicios de baja aparecen si se pagaron ese año.
 */
export function yearGrid(data: Pick<GastosData, 'servicios' | 'pagos'>, year: number): YearGrid {
  const meses = monthsOfYear(year)
  const facturas = new Map<string, PagoMensual>()
  const planes = new Map<string, PagoMensual[]>()
  for (const p of data.pagos) {
    if (!p.cuota) { facturas.set(`${p.servicioId}|${p.mes}`, p); continue }
    planes.set(p.cuota.plan, [...(planes.get(p.cuota.plan) ?? []), p])
  }
  const planesDe = new Map<string, PagoMensual[][]>()
  for (const list of planes.values()) {
    list.sort((a, b) => a.cuota!.n - b.cuota!.n || a.mes.localeCompare(b.mes))
    const k = `${list[0]!.servicioId}|${list[0]!.mes}`
    planesDe.set(k, [...(planesDe.get(k) ?? []), list])
  }
  const pagado = (p: PagoMensual | null): number => (p?.pagado ? p.monto : 0)
  const rows = [...data.servicios].sort((a, b) => Number(b.activo) - Number(a.activo) || a.orden - b.orden).map((servicio): YearRow => {
    const cells = meses.map((mes): YearCell => {
      const p = facturas.get(`${servicio.id}|${mes}`) ?? null
      const pago = p && (servicio.activo || p.pagado) ? p : null
      const ps = planesDe.get(`${servicio.id}|${mes}`) ?? []
      return { pago, planes: ps, total: pagado(pago) + ps.flat().reduce((t, c) => t + pagado(c), 0) }
    })
    const montos = cells.map((c) => pagado(c.pago)).filter((n) => n > 0)
    return {
      servicio, cells, total: cells.reduce((t, c) => t + c.total, 0),
      min: montos.length ? Math.min(...montos) : 0, max: montos.length ? Math.max(...montos) : 0,
    }
  }).filter((r) => r.servicio.activo || r.cells.some((c) => c.pago || c.planes.length))
  const categorias = [...new Set(rows.map((r) => r.servicio.categoria))]
  const totales = meses.map((_, i) => rows.reduce((t, r) => t + r.cells[i]!.total, 0))
  return {
    meses, totales, total: totales.reduce((a, b) => a + b, 0),
    grupos: categorias.map((categoria) => ({ categoria: categoria || 'Sin categoría', rows: rows.filter((r) => r.servicio.categoria === categoria) })),
  }
}
