import type { QueryResult } from './types'

/** Cómo salió una consulta que terminó sin error, para decirlo de un vistazo. */
export interface Outcome {
  tone: 'ok' | 'warn'
  title: string
  detail?: string
  /** Filas afectadas (null = la consulta no informa: sólo lee, crea objetos o usa NOCOUNT) */
  affected: number | null
  /** Versión corta para la etiqueta de al lado de las pestañas */
  short?: string
}

const AFFECTED = /^\((\d+) filas afectadas\)$/
const count = (n: number): string => `${n.toLocaleString('es-AR')} ${n === 1 ? 'fila afectada' : 'filas afectadas'}`
/** Sin comentarios ni textos entre comillas: lo que queda son instrucciones. */
const bare = (sql: string): string => sql.replace(/'(?:[^']|'')*'|\/\*[\s\S]*?\*\/|--[^\n]*/g, ' ')

export function outcome(result: QueryResult, sql: string, readOnly: boolean): Outcome {
  const counts = result.messages.map((m) => AFFECTED.exec(m)?.[1]).filter((n) => n !== undefined).map(Number)
  const affected = counts.length ? counts.reduce((a, b) => a + b, 0) : null
  const code = bare(sql)
  const some = !!affected
  if (readOnly && (some || !result.sets.length)) {
    return { tone: 'warn', affected, title: 'Fue sólo una prueba: no se guardó nada', short: 'No se guardó', detail: `${some ? `Habría cambiado ${affected!.toLocaleString('es-AR')} ${affected === 1 ? 'fila' : 'filas'}. ` : ''}Está en modo lectura, que deshace los cambios. Desactivalo para aplicarlos.` }
  }
  if (some && /\bbegin\s+tran(saction)?\b/i.test(code) && !/\bcommit\b/i.test(code)) {
    const undone = /\brollback\b/i.test(code)
    return { tone: 'warn', affected, title: undone ? 'Los cambios se deshicieron' : 'Falta el COMMIT: los cambios no quedan guardados', short: 'No se guardó', detail: `${count(affected!)}, pero ${undone ? 'la consulta termina con ROLLBACK.' : 'la transacción quedó sin confirmar.'}` }
  }
  if (affected === 0) return { tone: 'warn', affected, title: 'Se ejecutó, pero no cambió ninguna fila', short: '0 filas afectadas', detail: 'Nada coincidió con la condición. Revisá el WHERE y la base.' }
  return some
    ? { tone: 'ok', affected, title: `Se ejecutó correctamente: ${count(affected!)}`, short: count(affected!) }
    : { tone: 'ok', affected, title: 'Se ejecutó correctamente' }
}

/** El ejecutor siempre dice «filas afectadas»; con una sola queda mal. */
export const messageText = (m: string): string => { const n = AFFECTED.exec(m)?.[1]; return n === undefined ? m : `(${count(Number(n))})` }
