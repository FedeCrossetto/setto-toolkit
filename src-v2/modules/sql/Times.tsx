import { useRef, useState } from 'react'
import { CheckCircle } from '@phosphor-icons/react'
import type { QueryResult } from '../../../src/plugins/sql-runner/types'
import { parseStats, type StatsSummary } from '../../../src/plugins/sql-runner/sql-tools'
import { ms } from '../../lib/format'
import { Popover } from '../../ui/popover'
import { savedAccent } from './Accent'

const NOISE = /(?:SQL Server (?:Execution Times|parse and compile time)|Tiempos de ejecuci[oó]n de SQL Server|Tiempo de an[aá]lisis y compilaci[oó]n)/i
/** Separa lo que informó SET STATISTICS del resto de los mensajes, para no llenar la pestaña Mensajes. */
export function takeStats(r: QueryResult): { result: QueryResult; stats: StatsSummary | null } {
  const stats = parseStats(r.messages)
  return stats ? { stats, result: { ...r, messages: r.messages.filter((m) => !NOISE.test(m) && parseStats([m]) === null) } } : { stats, result: r }
}

const n = (v: number): string => v.toLocaleString('es-AR')
const size = (b: number): string => (b < 1024 ? `${b} B` : b < 1048576 ? `${n(Math.round(b / 1024))} KB` : `${n(Math.round(b / 104857.6) / 10)} MB`)

/** Cuánto tardó. Un clic abre en qué se fue el tiempo. */
export function Times({ result, stats, at }: { result: QueryResult; stats: StatsSummary | null; at?: string }): JSX.Element {
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const t = result.time
  const server = t ? Math.min(result.ms, t.server) : 0, connect = t ? Math.min(result.ms - server, t.connect) : 0
  const rows: [string, number][] = t ? [['Conectar', connect], ['Esperar al servidor', server], ['Traer y preparar las filas', Math.max(0, result.ms - connect - server)]] : []
  const line = 'flex items-baseline gap-4 leading-6'
  return (
    <>
      <button ref={btn} type="button" aria-expanded={open} aria-label={`Tardó ${ms(result.ms)}. Ver el detalle`} title={`Terminó${at ? ` a las ${at}` : ''}. Clic para ver en qué se fue el tiempo.`} onClick={() => setOpen((v) => !v)}
        className="btn btn-ghost shrink-0 h-7! px-1.5! gap-1! text-[12px]! font-normal! text-ink-3 tabular-nums"><CheckCircle size={13} weight="fill" className="text-green" />{ms(result.ms)}</button>
      {open && (
        <Popover anchor={btn} align="end" width={272} onClose={() => setOpen(false)}>
          <div data-accent={savedAccent()} className="px-2.5 py-2 text-[12.5px] text-ink-2">
            {rows.map(([label, v]) => (
              <div key={label} className="mb-1.5">
                <p className={line}><span className="flex-1">{label}</span><span className="text-ink tabular-nums">{ms(v)}</span></p>
                <span aria-hidden className="block h-1 rounded-full bg-well overflow-hidden"><span className="block h-full rounded-full bg-accent" style={{ width: `${result.ms ? (v / result.ms) * 100 : 0}%` }} /></span>
              </div>
            ))}
            {t && <p className={line}><span className="flex-1">Datos recibidos</span><span className="text-ink tabular-nums">{size(t.bytes)}</span></p>}
            {stats ? (
              <div className="mt-1.5 pt-1.5 border-t border-line">
                <p className={line}><span className="flex-1">Procesador del servidor</span><span className="text-ink tabular-nums">{ms(stats.cpuMs)}</span></p>
                <p className={line}><span className="flex-1">Páginas leídas</span><span className="text-ink tabular-nums">{n(stats.logicalReads)}</span></p>
                {stats.tables.filter((x) => x.logical > 0).slice(0, 6).map((x) => <p key={x.table} className={`${line} pl-3 text-[12px] text-ink-3`}><span className="flex-1 min-w-0 truncate">{x.table}</span><span className="tabular-nums">{n(x.logical)}</span></p>)}
              </div>
            ) : <p className="mt-1.5 pt-1.5 border-t border-line text-[11.5px] leading-[1.5] text-ink-3">Para ver las páginas leídas de cada tabla, activá «Medir lecturas» en el menú de la consulta.</p>}
          </div>
        </Popover>
      )}
    </>
  )
}
