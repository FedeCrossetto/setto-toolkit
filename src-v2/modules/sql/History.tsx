import { useEffect, useMemo, useState } from 'react'
import { Star, Trash } from '@phosphor-icons/react'
import type { SqlProfile } from '../../../src/plugins/connections/sql'
import type { QueryFavorite, QueryHistoryEntry, QueryTab } from '../../../src/plugins/sql-runner/types'
import { call } from '../../lib/ipc'
import { clock, ms, plural } from '../../lib/format'
import { cx, IconButton, SearchInput } from '../../ui'
import { toastError } from '../../ui/toast'
import { ConnDot, profileColor } from './ConnColor'

const flat = (sql: string): string => sql.replace(/\s+/g, ' ').trim()
function dayOf(t: number): string {
  const d = new Date(t), today = new Date(), days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000)
  return days === 0 ? 'Hoy' : days === 1 ? 'Ayer' : d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
}

/** Favoritas y últimas ejecutadas, en el panel lateral. Un clic abre la consulta en una pestaña. */
export function History({ favs, profiles, stamp, onRemoveFav, onPick }: {
  favs: QueryFavorite[]; profiles: SqlProfile[]
  /** Cambia al terminar cada consulta: vuelve a leer */
  stamp: number | undefined
  onRemoveFav: (id: string) => void; onPick: (q: Partial<QueryTab>) => void
}): JSX.Element {
  const [list, setList] = useState<QueryHistoryEntry[] | null>(null)
  const [q, setQ] = useState('')
  useEffect(() => { let on = true; call<QueryHistoryEntry[]>('sql:history-get').then((l) => { if (on) setList(l) }, toastError); return () => { on = false } }, [stamp])
  const t = q.trim().toLowerCase()
  const stars = favs.filter((x) => `${x.title} ${x.sql}`.toLowerCase().includes(t))
  const days = useMemo(() => {
    const out: { day: string; items: (QueryHistoryEntry & { times: number })[] }[] = []
    for (const x of (list ?? []).filter((e) => `${e.sql} ${e.profileName} ${e.database}`.toLowerCase().includes(t)).slice(0, 150)) {
      const day = dayOf(x.at)
      let g = out[out.length - 1]
      if (g?.day !== day) out.push(g = { day, items: [] })
      const last = g.items[g.items.length - 1]
      // La misma consulta repetida seguida ocupa un solo lugar.
      if (last && last.sql === x.sql && last.database === x.database && last.profileId === x.profileId && last.ok === x.ok) last.times++
      else g.items.push({ ...x, times: 1 })
    }
    return out
  }, [list, t])
  const color = (id: string | null): string | null => profileColor(profiles.find((p) => p.id === id))
  const item = 'relative block w-full rounded-[9px] px-2.5 py-2 text-left transition-colors hover:bg-hover'
  const code = 'font-mono text-[11.5px] leading-[1.5] text-ink-2 line-clamp-2 break-words'
  const head = (text: string): JSX.Element => <p className="sticky top-0 z-[1] bg-card px-2.5 pt-2 pb-1 text-[11.5px] font-medium text-ink-3 first-letter:uppercase">{text}</p>
  return (
    <div className="h-full flex flex-col min-h-0">
      <SearchInput value={q} onChange={setQ} placeholder="Buscar en las consultas…" />
      <div className="fade mt-1 flex-1 min-h-0 overflow-y-auto">
        {stars.length > 0 && head('Favoritas')}
        {stars.map((x) => (
          <div key={x.id} className="hover-row relative">
            <button type="button" className={item} onClick={() => onPick({ title: x.title, sql: x.sql, profileId: x.profileId, database: x.database })}>
              <span className="flex items-center gap-1.5 pr-6 mb-0.5"><Star size={12} weight="fill" className="text-accent shrink-0" /><span className="truncate font-medium">{x.title}</span></span>
              <span className={code}>{flat(x.sql)}</span>
            </button>
            <span className="row-actions absolute top-1 right-1"><IconButton icon={Trash} label={`Quitar ${x.title} de favoritas`} className="h-7! w-7!" onClick={() => onRemoveFav(x.id)} /></span>
          </div>
        ))}
        {days.map((g) => (
          <section key={g.day}>
            {head(g.day)}
            {g.items.map((x) => (
              <button key={x.id} type="button" title={x.error ?? x.sql.slice(0, 600)} className={item} onClick={() => onPick({ sql: x.sql, profileId: x.profileId, database: x.database })}>
                <span className={code}>{flat(x.sql)}</span>
                <span className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ink-3 tabular-nums">
                  <ConnDot color={color(x.profileId)} className="w-1.5! h-1.5!" /><span className="truncate">{x.database || x.profileName}</span>
                  <span className="shrink-0">· {clock(x.at)}{x.times > 1 && ` · ${x.times} veces`}</span>
                  <span className={cx('ml-auto shrink-0', !x.ok && 'text-red font-medium')}>{x.ok ? (x.rows ? plural(x.rows, 'fila', 'filas') : ms(x.ms)) : 'Error'}</span>
                </span>
              </button>
            ))}
          </section>
        ))}
        {list && !stars.length && !days.length && <p className="py-12 px-4 text-center text-ink-3">{q ? 'Nada coincide.' : 'Lo que ejecutes va a quedar acá.'}</p>}
      </div>
    </div>
  )
}
