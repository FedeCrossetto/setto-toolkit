import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowsClockwise, CaretRight, Eye, FunctionIcon, GearFine, Lightning, LinkSimple, Table, type Icon } from '@phosphor-icons/react'
import { createToAlter, fullName, OBJECT_GROUPS, parseObjects, selectTopScript, type SqlObject } from '../../../src/plugins/sql-runner/sql-meta'
import type { QueryResult } from '../../../src/plugins/sql-runner/types'
import { call, errText } from '../../lib/ipc'
import { cx, IconButton, SearchInput } from '../../ui'

const ICON: Record<string, Icon> = { tables: Table, views: Eye, procs: GearFine, functions: FunctionIcon, triggers: Lightning, synonyms: LinkSimple }
const MAX = 150

/** Tablas, vistas y procedimientos de la base. Clic en una tabla: primeras 100 filas; en el resto: su código. */
export function Explorer({ profileId, database, onOpen }: { profileId: string; database: string; onOpen: (s: { title: string; sql: string; run: boolean }) => void }): JSX.Element {
  const [objects, setObjects] = useState<SqlObject[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [openGroups, setOpenGroups] = useState<string[]>(['tables'])
  const load = useCallback(() => {
    let alive = true
    setObjects(null); setError('')
    call<QueryResult>('sql:meta', { profileId, database, kind: 'objects' })
      .then((r) => { if (alive) { if (r.ok) setObjects(parseObjects(r)); else setError((r.error ?? '').split('\n')[0] || 'No se pudo leer la base') } }, (e) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [profileId, database])
  useEffect(load, [load])

  const groups = useMemo(() => {
    const t = q.trim().toLowerCase()
    return OBJECT_GROUPS.map((g) => ({ ...g, items: (objects ?? []).filter((o) => g.types.includes(o.type) && (!t || `${o.schema}.${o.name}`.toLowerCase().includes(t))) })).filter((g) => g.items.length)
  }, [objects, q])

  const open = async (o: SqlObject): Promise<void> => {
    if (o.type === 'U' || o.type === 'V') { onOpen({ title: o.name, sql: selectTopScript(o), run: true }); return }
    let sql = `-- ${fullName(o)}: no se pudo leer el código. Puede estar cifrado o faltarte permiso.\n`
    try {
      const r = await call<QueryResult>('sql:meta', { profileId, database, kind: 'definition', objectId: o.id })
      const [def, syn] = (r.ok && r.sets[0]?.rows[0]) || []
      if (o.type === 'SN' && syn) sql = `CREATE SYNONYM ${fullName(o)} FOR ${syn}\n`
      else if (def) sql = createToAlter(def)
    } catch { /* queda el aviso */ }
    onOpen({ title: o.name, sql, run: false })
  }

  return (
    <div className="h-full flex flex-col gap-2">
      <div className="flex gap-1">
        <SearchInput value={q} onChange={setQ} placeholder="Buscar objetos…" className="flex-1" />
        <IconButton icon={ArrowsClockwise} label="Volver a leer la base" className="h-8! w-8!" onClick={load} />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto -mr-1.5 pr-1.5">
        {error && <p className="px-1 py-3 text-red break-words">{error}</p>}
        {!objects && !error && <p className="px-1 py-3 text-ink-3">Leyendo la base…</p>}
        {objects && !groups.length && <p className="px-1 py-3 text-ink-3">{q ? 'Ningún objeto coincide.' : 'Esta base no tiene objetos.'}</p>}
        {groups.map((g) => {
          const on = !!q.trim() || openGroups.includes(g.id)
          const I = ICON[g.id] ?? Table
          return (
            <div key={g.id}>
              <button type="button" aria-expanded={on} onClick={() => setOpenGroups((s) => (s.includes(g.id) ? s.filter((x) => x !== g.id) : [...s, g.id]))}
                className="w-full flex items-center gap-1.5 h-7 px-1 rounded-md text-ink-2 font-medium hover:bg-hover">
                <CaretRight size={11} className={cx('text-ink-3 transition-transform duration-200', on && 'rotate-90')} />
                <span className="flex-1 text-left">{g.label}</span><span className="text-[11.5px] font-normal text-ink-3 tabular-nums">{g.items.length}</span>
              </button>
              {on && g.items.slice(0, MAX).map((o) => (
                <button key={o.id} type="button" onClick={() => void open(o)} title={`${o.schema}.${o.name}${o.rows !== null ? ` · ${o.rows.toLocaleString('es-AR')} filas` : ''}`}
                  className="w-full flex items-center gap-2 h-7 pl-5 pr-1 rounded-md text-left text-[12.5px] text-ink-2 hover:bg-hover hover:text-ink">
                  <I size={13} className="text-ink-3 shrink-0" /><span className="truncate">{o.schema === 'dbo' ? '' : `${o.schema}.`}{o.name}</span>
                </button>
              ))}
              {on && g.items.length > MAX && <p className="pl-5 py-1 text-[11.5px] text-ink-3">{(g.items.length - MAX).toLocaleString('es-AR')} más. Buscá por nombre para verlos.</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
