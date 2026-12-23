import { describe, expect, it } from 'vitest'
import type { GastosData } from './analytics'
import { porPagar, ultimoMetodo, yearGrid } from './month'
import type { PagoMensual, Servicio } from './types'

const svc = (id: string, extra: Partial<Servicio> = {}): Servicio => ({ id, nombre: id, emoji: 'zap', categoria: 'Casa', activo: true, orden: 1, ...extra })
const pago = (servicioId: string, mes: string, monto: number, extra: Partial<PagoMensual> = {}): PagoMensual =>
  ({ id: `${servicioId}-${mes}`, servicioId, mes, monto, pagado: true, ...extra })
const hoy = new Date(2026, 11, 23)

describe('porPagar', () => {
  const data: GastosData = {
    servicios: [svc('luz'), svc('gas', { orden: 2 }), svc('agua', { orden: 3 }), svc('vieja', { activo: false })],
    pagos: [
      pago('luz', '2026-11', 100), pago('gas', '2026-11', 50), pago('gas', '2026-12', 40, { pagado: false }), pago('agua', '2026-12', 9),
      pago('vieja', '2026-12', 5, { pagado: false }),
      { id: 'pl-2', servicioId: 'agua', mes: '2026-12', monto: 33, pagado: false, cuota: { plan: 'pl', n: 2, de: 3, vence: '20/12' } },
    ],
    gastos: [],
  }
  it('junta lo guardado y lo que falta crear, con el último importe pagado', () => {
    const r = porPagar(data, '2026-12', { hoy, diasVencimiento: { gas: 24 } })
    expect(r.map((x) => [x.pago.id, x.nuevo, x.monto, x.dias])).toEqual([
      ['pl-2', false, 33, -3], ['gas-2026-12', false, 50, 1], ['luz-2026-12', true, 100, null],
    ])
  })
  it('no inventa pendientes en otros meses', () => {
    expect(porPagar(data, '2026-10', { hoy })).toEqual([])
    expect(porPagar(data, '2027-01', { hoy })).toEqual([])
  })
  it('respeta lo omitido del mes, pero no las cuotas', () => {
    expect(porPagar(data, '2026-12', { hoy, omitidos: { '2026-12': ['luz', 'agua'] } }).map((x) => x.pago.id)).toEqual(['pl-2', 'gas-2026-12'])
  })
})

it('ultimoMetodo toma el del pago más nuevo', () => {
  expect(ultimoMetodo([pago('luz', '2026-01', 1, { metodoPago: 'MP' }), pago('luz', '2026-03', 1, { metodoPago: 'HB' }), pago('luz', '2026-04', 1)], 'luz')).toBe('HB')
})

describe('yearGrid', () => {
  it('suma lo pagado y pone el plan entero en el mes de su primera cuota', () => {
    const c = (n: number, mes: string, pagado: boolean): PagoMensual => ({ id: `p${n}`, servicioId: 'luz', mes, monto: 10, pagado, cuota: { plan: 'p', n, de: 2 } })
    const g = yearGrid({
      servicios: [svc('luz'), svc('vieja', { activo: false }), svc('nunca', { activo: false })],
      pagos: [pago('luz', '2026-01', 100), pago('luz', '2026-02', 300), pago('luz', '2026-03', 5, { pagado: false }), pago('vieja', '2026-01', 7), c(2, '2027-01', true), c(1, '2026-12', true)],
    }, 2026)
    expect(g.grupos.flatMap((x) => x.rows.map((r) => r.servicio.id))).toEqual(['luz', 'vieja'])
    expect(g.totales).toEqual([107, 300, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20])
    expect(g.total).toBe(427)
    const luz = g.grupos[0]!.rows[0]!
    expect([luz.min, luz.max, luz.cells[11]!.planes[0]!.length]).toEqual([100, 300, 2])
  })
})
