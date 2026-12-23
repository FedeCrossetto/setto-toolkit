import { relativeTime } from '../../src/plugins/credentials/data'

export const ago = relativeTime
export const clock = (t: number): string => new Date(t).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
export const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('es-AR')} ${n === 1 ? one : many}`
export function ms(n: number): string {
  if (n < 1000) return `${Math.round(n)} ms`
  if (n < 60_000) return `${(n / 1000).toFixed(1)} s`
  return `${Math.floor(n / 60_000)} min ${Math.round((n % 60_000) / 1000)} s`
}
