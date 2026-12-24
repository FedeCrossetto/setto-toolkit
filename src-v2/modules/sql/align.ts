import { compareSets, type CompareResult } from '../../../src/plugins/sql-runner/sql-text'
import type { QuerySet } from '../../../src/plugins/sql-runner/types'

/** Primer `USE base` incluido, la consulta diría siempre la misma base: se vacía sin mover las líneas. */
export const withoutUse = (sql: string): string => sql.replace(/^([^\S\n]*)use\s+(?:\[[^\]\n]+\]|[^\s;]+)[^\S\n]*;?/gim, '$1')

export interface Aligned extends CompareResult { /** Columnas que están en un solo lado: no se comparan */ onlyA: string[]; onlyB: string[] }

/**
 * Compara dos resultados por nombre de columna, aunque el orden cambie o una base tenga columnas de más.
 * `keys` son las columnas que identifican la fila.
 */
export function compareByName(a: QuerySet, b: QuerySet, keys: string[]): Aligned {
  const low = (s: string): string => s.toLowerCase()
  for (const s of [a, b]) if (new Set(s.columns.map(low)).size !== s.columns.length) throw new Error('Hay columnas repetidas o sin nombre. Ponele un alias distinto a cada una.')
  const inB = new Set(b.columns.map(low)), inA = new Set(a.columns.map(low)), key = new Set(keys.map(low))
  const common = a.columns.filter((c) => inB.has(low(c)))
  if (!common.length) throw new Error('Los dos resultados no tienen ninguna columna en común.')
  const lost = keys.filter((k) => !common.some((c) => low(c) === low(k)))
  if (!keys.length || lost.length) throw new Error(keys.length ? `La columna ${lost[0]} no está en los dos lados. Elegí otra para identificar las filas.` : 'Elegí al menos una columna para identificar las filas.')
  const cols = [...common.filter((c) => key.has(low(c))), ...common.filter((c) => !key.has(low(c)))]
  const pick = (s: QuerySet): { columns: string[]; rows: (string | null)[][]; total: number } => {
    const at = cols.map((c) => s.columns.findIndex((x) => low(x) === low(c)))
    return { columns: cols, total: s.total, rows: s.rows.map((r) => at.map((i) => r[i] ?? null)) }
  }
  return { ...compareSets(pick(a), pick(b), key.size), onlyA: a.columns.filter((c) => !inB.has(low(c))), onlyB: b.columns.filter((c) => !inA.has(low(c))) }
}
