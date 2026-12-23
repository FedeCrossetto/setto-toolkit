import { useEffect, useState } from 'react'
import { GASTOS_CHANGED_EVENT } from '../../../src/plugins/gastos/direct-write'
import { porPagar } from '../../../src/plugins/gastos/month'
import { currentMes } from '../../../src/plugins/gastos/analytics'
import { dueReminders } from '../../../src/plugins/gastos/reminders'
import { loadGastosSnapshot } from '../../../src/plugins/gastos/summary'
import { usePoll } from '../../lib/hooks'
import { call } from '../../lib/ipc'

/** Avisos ya mostrados. Es la misma lista que usa la versión clásica: no se repiten al cambiar de una a otra. */
const KEY = 'notify:sent'
const sent = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown; return Array.isArray(v) ? v as string[] : [] } catch { return [] } }

/** Va una sola vez, en la app: avisa de vencimientos (de día, y cada uno una sola vez). */
export function useDueAlarm(): void {
  useEffect(() => {
    const check = async (): Promise<void> => {
      const now = new Date()
      if (now.getHours() < 8 || now.getHours() >= 22 || await call<string | null>('settings:get', 'app.notifications') === '0') return
      const snap = await loadGastosSnapshot()
      if (!snap) return
      const skip = new Set(snap.prefs.omitidos?.[currentMes(now)] ?? [])
      const data = { ...snap.data, servicios: snap.data.servicios.map((x) => (skip.has(x.id) ? { ...x, activo: false } : x)) }
      for (const r of dueReminders(data, snap.prefs.diasVencimiento ?? {}, now)) {
        if (sent().includes(r.key)) continue
        localStorage.setItem(KEY, JSON.stringify([...sent(), r.key].slice(-300)))
        await call('app:notify', { title: r.title, body: r.body, action: { pluginId: 'gastos', action: 'due' } })
      }
    }
    const run = (): void => { check().catch(() => undefined) }
    const first = setTimeout(run, 15_000), every = setInterval(run, 30 * 60_000)
    return () => { clearTimeout(first); clearInterval(every) }
  }, [])
}

/** Cuánto falta pagar este mes, para Inicio. `null` si no usa Gastos. */
export function useDue(): { count: number; total: number; soon: number } | null {
  const [due, setDue] = useState<{ count: number; total: number; soon: number } | null>(null)
  const load = (): void => {
    loadGastosSnapshot().then((x) => {
      if (!x) return
      const now = new Date()
      const list = porPagar(x.data, currentMes(now), { hoy: now, diasVencimiento: x.prefs.diasVencimiento, omitidos: x.prefs.omitidos })
      setDue({ count: list.length, total: list.reduce((t, i) => t + i.monto, 0), soon: list.filter((i) => i.dias !== null && i.dias <= 3).length })
    }, () => undefined)
  }
  usePoll(load, 5 * 60_000)
  useEffect(() => {
    // La copia local se escribe un instante después del cambio.
    const f = (): void => { setTimeout(load, 700) }
    window.addEventListener(GASTOS_CHANGED_EVENT, f)
    return () => window.removeEventListener(GASTOS_CHANGED_EVENT, f)
  }, [])
  return due
}
