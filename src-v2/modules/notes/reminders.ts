import { useEffect, useState } from 'react'
import { call } from '../../lib/ipc'

/** Recordatorios de notas, uno por nota. Se guardan en esta computadora. */
export interface Reminder { noteId: string; title: string; at: number }

const KEY = 'notes:reminders'
const EVENT = 'setto2:reminders'

function read(): Reminder[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((r): r is Reminder => !!r && typeof r.noteId === 'string' && typeof r.at === 'number') : []
  } catch { return [] }
}
/** `null` lo quita. */
export function setReminder(noteId: string, r: Omit<Reminder, 'noteId'> | null): void {
  const rest = read().filter((x) => x.noteId !== noteId)
  localStorage.setItem(KEY, JSON.stringify(r ? [...rest, { ...r, noteId }] : rest))
  window.dispatchEvent(new Event(EVENT))
}
export function useReminder(noteId: string | undefined): Reminder | undefined {
  const [list, setList] = useState(read)
  useEffect(() => {
    const f = (): void => setList(read())
    window.addEventListener(EVENT, f)
    return () => window.removeEventListener(EVENT, f)
  }, [])
  return list.find((r) => r.noteId === noteId)
}

/** Va una sola vez, en la app: avisa los vencidos. Al hacer clic en el aviso se abre la nota. */
export function useReminderAlarm(): void {
  useEffect(() => {
    const check = async (): Promise<void> => {
      const due = read().filter((r) => r.at <= Date.now())
      // Se borran antes de avisar: si el aviso falla, no se repite cada 20 segundos.
      due.forEach((r) => setReminder(r.noteId, null))
      if (!due.length || await call<string | null>('settings:get', 'app.notifications') === '0') return
      for (const r of due) await call('app:notify', { title: `Recordatorio: ${r.title}`, body: 'Clic para abrir la nota', action: { pluginId: 'notes', action: 'open', payload: r.noteId } })
    }
    const run = (): void => { check().catch(() => undefined) }
    run()
    const t = setInterval(run, 20_000)
    return () => clearInterval(t)
  }, [])
}

const at = (d: Date, days: number, h: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h)
export function presets(now = new Date()): { label: string; at: Date }[] {
  const monday = ((8 - now.getDay()) % 7) || 7
  return [
    { label: 'En una hora', at: new Date(now.getTime() + 3_600_000) },
    ...(now.getHours() < 19 ? [{ label: 'Hoy a las 20:00', at: at(now, 0, 20) }] : []),
    { label: 'Mañana a las 9:00', at: at(now, 1, 9) },
    { label: 'El lunes a las 9:00', at: at(now, monday, 9) },
  ]
}
export function when(t: number): string {
  const d = new Date(t), now = new Date()
  const time = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return `Hoy ${time}`
  if (d.toDateString() === at(now, 1, 0).toDateString()) return `Mañana ${time}`
  return `${d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })} ${time}`
}
