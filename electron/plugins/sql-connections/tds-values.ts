import valueParser from 'tedious/lib/value-parser'
import { Result } from 'tedious/lib/token/helpers'

/**
 * tedious pasa decimal y money a números de JavaScript (redondea a partir de 15 cifras) y pierde
 * la zona de datetimeoffset. Acá se leen esos tipos de los bytes, exactos y como texto; el resto lo
 * lee él. Los valores salen escritos igual que en Windows (query-runner.ts): de eso dependen la
 * grilla, exportar y editar.
 */
type ReadValue = typeof valueParser.readValue
interface ColumnType { type: { name: string }; dataLength?: number | undefined; userType?: number; scale?: number | undefined }

const parser = valueParser as { readValue: ReadValue }
const original = parser.readValue

function scaled(value: bigint, scale: number): string {
  const digits = (value < 0n ? -value : value).toString().padStart(scale + 1, '0')
  const cut = digits.length - scale
  return `${value < 0n ? '-' : ''}${digits.slice(0, cut)}${scale ? `.${digits.slice(cut)}` : ''}`
}

function decimal(b: Buffer, scale: number): string {
  let n = 0n
  for (let i = b.length - 1; i > 0; i--) n = (n << 8n) | BigInt(b[i]!)
  return scaled(b[0] === 1 ? n : -n, scale)
}

/** money viaja con la mitad alta primero. */
const money = (b: Buffer): string => scaled(b.length === 4 ? BigInt(b.readInt32LE(0)) : (BigInt(b.readInt32LE(0)) << 32n) | BigInt(b.readUInt32LE(4)), 4)

parser.readValue = ((buf, offset, metadata, options) => {
  const r = original(buf, offset, metadata, options)
  if (r.value === null) return r
  const raw = buf.subarray(offset, r.offset)
  switch (metadata.type.name) {
    case 'NumericN': case 'DecimalN': return new Result(decimal(raw.subarray(1), metadata.scale ?? 0), r.offset)
    case 'Money': case 'SmallMoney': return new Result(money(raw), r.offset)
    case 'MoneyN': return new Result(money(raw.subarray(1)), r.offset)
    case 'DateTimeOffset': return new Result(Object.assign(r.value as Date, { zone: raw.readInt16LE(raw.length - 2) }), r.offset)
    default: return r
  }
}) as ReadValue

const pad = (n: number, w = 2): string => String(Math.abs(n)).padStart(w, '0')
/** En UTC: la conexión usa `useUTC`, así la hora es la que está guardada. */
const stamp = (d: Date): string => `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.${pad(d.getUTCMilliseconds(), 3)}`

/** El valor más corto que vuelve a dar el mismo `real`: 0,1 y no 0,10000000149. */
function real(v: number): string {
  for (let p = 6; p < 9; p++) { const s = Number(v.toPrecision(p)); if (Math.fround(s) === v) return String(s) }
  return String(v)
}

export function cell(v: unknown, col: ColumnType): string | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'boolean') return v ? '1' : '0'
  if (Buffer.isBuffer(v)) return `0x${v.subarray(0, 64).toString('hex').toUpperCase()}${v.length > 64 ? '…' : ''}`
  if (typeof v === 'number') return typeName(col) === 'real' ? real(v) : String(v)
  if (v instanceof Date) {
    const { nanosecondsDelta: delta = 0, zone } = v as Date & { nanosecondsDelta?: number; zone?: number }
    if (col.type.name === 'Time') {
      const ticks = Math.floor(v.getUTCMilliseconds()) * 10_000 + Math.round(delta * 1e7)
      return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}:${pad(v.getUTCSeconds())}${ticks ? `.${pad(ticks, 7)}` : ''}`
    }
    if (zone === undefined) return stamp(v)
    return `${stamp(new Date(v.getTime() + zone * 60_000))} ${zone < 0 ? '-' : '+'}${pad(Math.trunc(zone / 60))}:${pad(zone % 60)}`
  }
  return String(v)
}

const BY_SIZE: Record<string, Record<number, string>> = {
  IntN: { 1: 'tinyint', 2: 'smallint', 4: 'int', 8: 'bigint' },
  FloatN: { 4: 'real', 8: 'float' },
  MoneyN: { 4: 'smallmoney', 8: 'money' },
  DateTimeN: { 4: 'smalldatetime', 8: 'datetime' },
}
const NAMES: Record<string, string> = { BitN: 'bit', NumericN: 'decimal', DecimalN: 'decimal', Variant: 'sql_variant', UDT: 'udt', Null: 'int' }

/** Nombre del tipo como lo muestra SQL Server. */
export function typeName(col: ColumnType): string {
  const name = col.type.name
  if (name === 'Binary' && col.userType === 80) return 'timestamp'
  return BY_SIZE[name]?.[col.dataLength ?? 0] ?? NAMES[name] ?? name.toLowerCase()
}
