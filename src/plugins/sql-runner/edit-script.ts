/**
 * Edición de resultados (como DataGrip): de los cambios hechos en la grilla se arma un
 * script UPDATE / INSERT / DELETE identificando cada fila por su clave primaria. Al
 * aplicarlo corre en una transacción y cada UPDATE/DELETE exige tocar exactamente 1 fila.
 */
import { sqlValue } from './export'

/** Valor nuevo de una celda (null = NULL). */
export type CellValue = string | null

export interface GridEdits {
  /** fila original → columna → valor nuevo */
  updates: Map<number, Map<number, CellValue>>
  /** filas originales a eliminar */
  deleted: Set<number>
  /** filas nuevas: columna → valor (las columnas sin valor no van en el INSERT) */
  inserted: Map<number, CellValue>[]
}

export const emptyEdits = (): GridEdits => ({ updates: new Map(), deleted: new Set(), inserted: [] })

export function countEdits(e: GridEdits): number {
  let n = e.deleted.size + e.inserted.filter((r) => r.size > 0).length
  for (const [row, cols] of e.updates) if (!e.deleted.has(row) && cols.size) n += 1
  return n
}

export interface EditTarget {
  /** Tabla tal como se escribió en el FROM (dbo.accounts, [dbo].[accounts]…) */
  table: string
  columns: string[]
  types: string[]
  /** Columnas que identifican la fila: la clave primaria, o todas si la tabla no tiene */
  pk: string[]
  /** 'all' = la tabla no tiene clave primaria y la fila se identifica por todas sus columnas */
  keyMode?: 'pk' | 'all'
  /** Exigir además que lo editado siga valiendo lo que se veía (no pisar un cambio ajeno) */
  guard?: boolean
  /** Base donde está la tabla cuando la consulta empieza con USE (si no, la de la pestaña) */
  database?: string
}

/** La base del último `USE base` de la consulta (null si no hay). */
export function usedDatabase(sql: string): string | null {
  const all = [...sql.matchAll(/^\s*use\s+(?:\[([^\]]+)\]|([^\s;]+))\s*;?/gim)]
  const m = all[all.length - 1]
  return m ? (m[1] ?? m[2] ?? null) : null
}

const NAME = String.raw`(?:\[[^\]]+\]|[\w#$]+)`

/**
 * La tabla de un SELECT que se puede editar sin dudas: una sola tabla y columnas con su nombre real. Es
 * estricto a propósito: con un alias (`a AS b`) o dos tablas, el cambio podría ir a otra columna, y como
 * al aplicar se vuelve a ejecutar la consulta, no puede traer además un DELETE o un EXEC.
 */
export function editSource(sql: string): { table: string; database?: string } | { problem: string } {
  // Textos y comentarios afuera: adentro puede haber cualquier palabra.
  let s = sql.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === "'" ? "''" : ' ')).trim()
  let used: string | undefined
  for (let prev = ''; prev !== s;) { prev = s; used = new RegExp(`^use\\s+(${NAME})`, 'i').exec(s)?.[1] ?? used; s = s.replace(new RegExp(String.raw`^(?:use\s+${NAME}|set\s+nocount\s+on|go)\s*(?:;|\n|$)\s*`, 'i'), '').replace(/(?:;|\n\s*go)\s*$/i, '').trim() }
  const m = new RegExp(String.raw`^select\s+(?:top\s*(?:\(\s*\d+\s*\)|\d+)\s+)?([\s\S]+?)\s+from\s+(${NAME}(?:\.${NAME})*)([\s\S]*)$`, 'i').exec(s)
  if (!m) return { problem: 'Para editar, usá un SELECT simple sobre una sola tabla.' }
  const [, list, name, rest] = m as unknown as [string, string, string, string]
  const column = new RegExp(String.raw`^(?:${NAME}\.)*(?:\*|${NAME})$`)
  if (!list.split(',').every((c) => column.test(c.trim()))) return { problem: 'Para editar, el SELECT tiene que traer las columnas con su nombre, sin alias ni cálculos.' }
  let flat = rest
  for (let prev = ''; prev !== flat;) { prev = flat; flat = flat.replace(/\([^()]*\)/g, ' ~ ') }
  const oneTable = /^\s*(?:(?:as\s+)?(?!(?:where|order|with|option)\b)[\w$#]+|(?:as\s+)?\[[^\]]+\])?\s*(?:with\s+~|~)?\s*(?:$|(?:where|order\s+by|option)\b)/i
  const isFunction = /^\s*\((?!\s*nolock\s*\))/i.test(rest)
  if (isFunction || !oneTable.test(flat) || /;|\b(?:select|insert|update|delete|merge|exec|execute|drop|truncate|alter|create|declare|set|into|join|union|intersect|except|group|having|apply|for|go)\b/i.test(flat)) return { problem: 'Para editar, consultá una sola tabla, sin JOIN, GROUP BY ni otras sentencias.' }
  const bare = (n: string): string => n.replace(/^\[|\]$/g, '')
  const parts = name.match(new RegExp(NAME, 'g'))!
  if (parts.length > 3) return { problem: 'No se editan tablas de otro servidor.' }
  return parts.length === 3 ? { table: parts.slice(1).join('.'), database: bare(parts[0]!) } : { table: name, ...(used && { database: bare(used) }) }
}

/** Tipos que se pueden comparar tal como se muestran (sin redondeos ni recortes). */
const EXACT = /^(int|bigint|smallint|tinyint|bit|decimal|numeric|money|smallmoney|char|nchar|varchar|nvarchar|uniqueidentifier)$/i

/** Tipos que SQL Server no puede comparar con `=` (no sirven para identificar la fila). */
const NOT_COMPARABLE = /^(text|ntext|image|xml|geography|geometry|hierarchyid|sql_variant|timestamp|rowversion)$/i

const q = (name: string): string => `[${name.replace(/]/g, ']]')}]`
export function quoteTable(table: string): string {
  if (table.includes('[')) return table
  return table.split('.').map(q).join('.')
}

/** Por qué no se puede editar este resultado (null = se puede). */
export function editBlocker(sql: string, setCount: number, columns: string[], pk: string[] | null, tableColumns?: string[]): string | null {
  if (setCount !== 1) return 'Para editar, la consulta tiene que devolver un solo resultado.'
  if (/\b(join|union|group\s+by|distinct|intersect|except)\b/i.test(sql)) return 'Para editar, consultá una sola tabla (sin JOIN, UNION, GROUP BY ni DISTINCT).'
  if (pk === null) return 'No se encontró la tabla del FROM.'
  const lower = columns.map((c) => c.toLowerCase())
  const missing = pk.filter((k) => !lower.includes(k.toLowerCase()))
  if (missing.length) return `Incluí la clave primaria en el SELECT (${missing.join(', ')}) para poder editar.`
  if (new Set(lower).size !== lower.length) return 'Hay columnas repetidas en el resultado.'
  if (tableColumns) {
    const cols = new Set(tableColumns.map((c) => c.toLowerCase()))
    const extra = columns.filter((c) => !cols.has(c.toLowerCase()))
    if (extra.length) return `La consulta trae columnas que no son de la tabla (${extra.slice(0, 3).join(', ')}): sacalas o usá sus nombres reales.`
  }
  return null
}

/**
 * Valor para el script. Los saltos de línea van como NCHAR: al enviar un script se normalizan, y una línea
 * del texto que diga GO lo partiría en dos. El CAST evita que la suma se corte a los 4000 caracteres.
 */
function literal(v: CellValue, type: string | undefined): string {
  if (v === null || !/[\r\n]/.test(v)) return sqlValue(v, type)
  return `CAST(N'' AS nvarchar(max)) + ${v.split(/(\r\n|\r|\n)/).filter(Boolean).map((p) => (p === '\r\n' ? 'NCHAR(13) + NCHAR(10)' : p === '\r' ? 'NCHAR(13)' : p === '\n' ? 'NCHAR(10)' : sqlValue(p, 'nvarchar'))).join(' + ')}`
}

function where(t: EditTarget, row: CellValue[]): string {
  const lower = t.columns.map((c) => c.toLowerCase())
  const keys = t.keyMode === 'all' ? t.columns : t.pk
  return keys.flatMap((k) => {
    const i = lower.indexOf(k.toLowerCase())
    const v = row[i] ?? null
    // Sin clave primaria: se saltean columnas no comparables y binarios cortados en la grilla.
    if (t.keyMode === 'all' && (NOT_COMPARABLE.test(t.types[i] ?? '') || (v !== null && v.endsWith('…')))) return []
    return [v === null ? `${q(t.columns[i]!)} IS NULL` : `${q(t.columns[i]!)} = ${literal(v, t.types[i])}`]
  }).join(' AND ')
}

const check = (what: string): string => `IF @@ROWCOUNT <> 1 BEGIN ROLLBACK; THROW 50000, N'${what.replace(/'/g, "''")}: no se encontró la fila o cambió. No se aplicó nada.', 1; END;`

/** Las sentencias, sin transacción (para mostrar o copiar). */
export function buildStatements(t: EditTarget, rows: CellValue[][], e: GridEdits): string[] {
  const table = quoteTable(t.table)
  const out: string[] = []
  for (const [r, cols] of [...e.updates].sort((a, b) => a[0] - b[0])) {
    if (e.deleted.has(r) || !cols.size) continue
    const row = rows[r]
    if (!row) continue
    const sets = [...cols].sort((a, b) => a[0] - b[0]).map(([c, v]) => `${q(t.columns[c]!)} = ${literal(v, t.types[c])}`)
    const seen = t.guard && t.keyMode !== 'all' ? [...cols.keys()].sort((a, b) => a - b).filter((c) => EXACT.test(t.types[c] ?? '') && !t.pk.some((k) => k.toLowerCase() === t.columns[c]!.toLowerCase()))
      .map((c) => ` AND ${q(t.columns[c]!)} ${row[c] == null ? 'IS NULL' : `= ${literal(row[c]!, t.types[c])}`}`).join('') : ''
    out.push(`UPDATE ${table} SET ${sets.join(', ')} WHERE ${where(t, row)}${seen};`)
  }
  for (const r of [...e.deleted].sort((a, b) => a - b)) {
    const row = rows[r]
    if (row) out.push(`DELETE FROM ${table} WHERE ${where(t, row)};`)
  }
  for (const ins of e.inserted) {
    if (!ins.size) continue
    const cols = [...ins].sort((a, b) => a[0] - b[0])
    out.push(`INSERT INTO ${table} (${cols.map(([c]) => q(t.columns[c]!)).join(', ')}) VALUES (${cols.map(([c, v]) => literal(v, t.types[c])).join(', ')});`)
  }
  return out
}

/** Script para ejecutar: transacción, y cada UPDATE/DELETE debe afectar exactamente 1 fila. */
export function buildApplyScript(t: EditTarget, rows: CellValue[][], e: GridEdits): string {
  const lines = buildStatements(t, rows, e).flatMap((s, i) => (s.startsWith('INSERT') ? [s] : [s, check(`Cambio ${i + 1}`)]))
  // DATEFORMAT: con el idioma del servidor en español, '2026-12-03' en un datetime sería 12 de marzo.
  return ['SET XACT_ABORT ON;', 'SET DATEFORMAT ymd;', 'BEGIN TRAN;', ...lines, 'COMMIT;', ''].join('\n')
}

/**
 * Los cambios inversos de algo ya guardado, para ofrecer «Deshacer». Sólo si se puede volver exactamente a lo de
 * antes: valores editados cuyo tipo se muestra completo (una fila borrada o agregada, o una fecha recortada, no).
 */
export function undoEdits(t: EditTarget, rows: CellValue[][], e: GridEdits): { rows: CellValue[][]; edits: GridEdits } | null {
  if (e.deleted.size || e.inserted.some((r) => r.size)) return null
  const back: GridEdits = emptyEdits(), after = [...rows]
  for (const [r, cols] of e.updates) {
    if (!cols.size) continue
    if ([...cols.keys()].some((c) => !EXACT.test(t.types[c] ?? ''))) return null
    after[r] = rows[r]!.map((v, c) => (cols.has(c) ? cols.get(c)! : v))
    back.updates.set(r, new Map([...cols.keys()].map((c) => [c, rows[r]![c] ?? null])))
  }
  return { rows: after, edits: back }
}

/** Clave primaria (1er resultado) de la tabla, para `sql:meta` kind 'pk'. */
export function pkSql(table: string): string {
  if (!/^[\w.[\]# -]+$/.test(table)) throw new Error('Nombre de tabla inválido')
  const t = table.replace(/'/g, "''")
  return `SELECT c.name
FROM sys.indexes i
JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE i.is_primary_key = 1 AND i.object_id = OBJECT_ID(N'${t}')
ORDER BY ic.key_ordinal;
SELECT CASE WHEN OBJECTPROPERTY(OBJECT_ID(N'${t}'), 'IsUserTable') = 1 THEN 1 ELSE 0 END AS existe;
SELECT name FROM sys.columns WHERE object_id = OBJECT_ID(N'${t}') ORDER BY column_id;`
}

export const isTextType = (t: string | undefined): boolean => /char|text|xml|sysname/i.test(t ?? '')

/**
 * Lo escrito en una celda → valor: "NULL" (sin comillas) es NULL, como en SSMS. Vacío en
 * columnas de texto es '' (texto vacío); en números, fechas, etc. o si ya era NULL, es NULL.
 */
export function cellInput(raw: string, prev: string | null, type: string | undefined): string | null {
  if (/^null$/i.test(raw.trim())) return null
  if (raw === '' && (prev === null || !isTextType(type))) return null
  return raw
}

/** Por qué un valor no sirve para esa columna (null = sirve). Frena lo que SQL Server aceptaría cambiándolo: '1,5' en un money es 15. */
export function cellProblem(v: string | null, type: string | undefined): string | null {
  const t = (type ?? '').toLowerCase()
  if (/binary|image|timestamp|rowversion|geography|geometry|hierarchyid|sql_variant/.test(t)) return 'Las columnas de este tipo no se editan acá.'
  if (v === null) return null
  if (t === 'bit') return /^[01]$/.test(v) ? null : 'Es un bit: escribí 0 o 1.'
  if (/^(int|bigint|smallint|tinyint)$/.test(t)) return /^-?\d+$/.test(v) ? null : 'Escribí un número entero.'
  if (/^(decimal|numeric|money|smallmoney|float|real)$/.test(t)) return /^-?\d+(\.\d+)?(E[+-]?\d+)?$/i.test(v) ? null : 'Escribí un número, con punto para los decimales y sin separar los miles.'
  if (/^(date|datetime|datetime2|smalldatetime|datetimeoffset)$/.test(t)) return /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?( ?[+-]\d{2}:\d{2})?)?$/.test(v) ? null : 'Escribí la fecha como 2026-12-31 o 2026-12-31 15:30.'
  if (t === 'time') return /^\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v) ? null : 'Escribí la hora como 15:30.'
  return null
}
