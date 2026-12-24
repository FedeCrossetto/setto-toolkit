import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Copy, Equals, GitDiff, Stop } from '@phosphor-icons/react'
import type { SqlProfile } from '../../../src/plugins/connections/sql'
import { toTsv, type CompareRow } from '../../../src/plugins/sql-runner/sql-text'
import type { QueryResult, QuerySet } from '../../../src/plugins/sql-runner/types'
import { call, errText } from '../../lib/ipc'
import { Button, Chip, cx, Empty, SearchInput, Tabs } from '../../ui'
import { Modal } from '../../ui/modal'
import { Select } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { savedAccent } from './Accent'
import { compareByName, withoutUse, type Aligned } from './align'
import { ConnDot, profileColor } from './ConnColor'

const MAX = 20_000
/** Filas que se dibujan: con más, conviene filtrar (copiar las trae todas). */
const SHOWN = 300
type Filter = 'all' | CompareRow['status']
interface Side { id: string; database: string }
/** Con qué se comparó la última vez, para no volver a elegirlo. */
let last: Side | null = null
const num = (n: number): string => n.toLocaleString('es-AR')

/** La misma consulta en otra base: qué filas cambian, cuáles sobran y cuáles faltan. Las dos corren en modo lectura. */
export function Compare({ open, onClose, profiles, from, sql, view, set, keys }: {
  open: boolean; onClose: () => void; profiles: SqlProfile[]; from: Side; sql: string
  /** Qué resultado de la consulta se compara, y sus columnas */
  view: number; set: QuerySet; keys: string[]
}): JSX.Element {
  const [to, setTo] = useState<Side>(() => (last && !(last.id === from.id && last.database === from.database) && profiles.some((p) => p.id === last!.id) ? last : { id: profiles.find((p) => p.id !== from.id)?.id ?? from.id, database: '' }))
  const [dbs, setDbs] = useState<Record<string, string[]>>({})
  const [key, setKey] = useState<string[]>(keys.length ? keys : set.columns.slice(0, 1))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pair, setPair] = useState<{ a: QuerySet; b: QuerySet; names: [string, string] } | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const runs = useRef<string[]>([])
  const nameOf = (s: Side): string => { const p = profiles.find((x) => x.id === s.id); return [p?.name, s.database || p?.database].filter(Boolean).join(' · ') }
  const other = profiles.find((p) => p.id === to.id)

  // Las bases de cada servidor se leen al elegirlo.
  useEffect(() => {
    let on = true
    const id = to.id
    if (id) call<QueryResult>('sql:meta', { profileId: id, kind: 'databases' }).then((r) => { if (on && r.ok) setDbs((d) => ({ ...d, [id]: (r.sets[0]?.rows ?? []).map((x) => x[0] ?? '').filter(Boolean) })) }, () => undefined)
    return () => { on = false }
  }, [to.id])
  const pick = (s: Side): void => { setTo(s); setPair(null); setError(null) }

  const start = async (): Promise<void> => {
    if (busy) return
    const real = (s: Side): string => `${s.id}|${(s.database || profiles.find((p) => p.id === s.id)?.database || '').toLowerCase()}`
    if (real(from) === real(to)) { setError('Es la misma base. Elegí otra para comparar.'); return }
    last = to
    setBusy(true); setError(null); setPair(null); setFilter('all'); setQ('')
    const ids = [crypto.randomUUID(), crypto.randomUUID()]
    runs.current = ids
    try {
      const got = await Promise.all([from, to].map((s, i) => call<QueryResult>('sql:query', { runId: ids[i], profileId: s.id, database: s.database, sql: withoutUse(sql), readOnly: true, maxRows: MAX })))
      if (runs.current !== ids) return
      const sets = got.map((r, i) => {
        const name = nameOf(i ? to : from)
        if (!r.ok) throw new Error(r.cancelled ? '' : `${name}: ${r.error ?? 'no se pudo ejecutar.'}`)
        const x = r.sets[view]
        if (!x) throw new Error(`${name}: la consulta no devolvió ese resultado.`)
        if (x.total > x.rows.length) throw new Error(`${name} devolvió ${num(x.total)} filas y se comparan hasta ${num(MAX)}. Acotá la consulta con un WHERE.`)
        return x
      })
      setPair({ a: sets[0]!, b: sets[1]!, names: [nameOf(from), nameOf(to)] })
    } catch (e) { if (runs.current === ids) setError(errText(e) || null) } finally { if (runs.current === ids) setBusy(false) }
  }
  const stop = (): void => { for (const id of runs.current) call('sql:cancel', id).catch(toastError) }
  const close = (): void => { if (busy) stop(); runs.current = []; setBusy(false); onClose() }

  const { res, why } = useMemo((): { res: Aligned | null; why: string | null } => {
    if (!pair) return { res: null, why: null }
    try { return { res: compareByName(pair.a, pair.b, key), why: null } } catch (e) { return { res: null, why: errText(e).replace(' en A.', ` en ${pair.names[0]}.`).replace(' en B.', ` en ${pair.names[1]}.`) } }
  }, [pair, key])
  const count = (s: CompareRow['status']): number => res?.rows.filter((r) => r.status === s).length ?? 0
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (res?.rows ?? []).filter((r) => (filter === 'all' || r.status === filter) && (!t || [...r.key, ...(r.a ?? []), ...(r.b ?? [])].some((v) => (v ?? 'null').toLowerCase().includes(t))))
  }, [res, filter, q])
  const copy = (): void => {
    if (!res || !pair) return
    const k = res.keyCount, rest = res.columns.slice(k), [a, b] = pair.names
    const label = { diff: 'Distinta', 'only-a': `Sólo en ${a}`, 'only-b': `Sólo en ${b}` }
    navigator.clipboard.writeText(toTsv([...res.columns.slice(0, k), 'Estado', ...rest.flatMap((c) => [`${c} (${a})`, `${c} (${b})`])],
      shown.map((r) => [...r.key, label[r.status], ...rest.flatMap((_, i) => [r.a ? r.a[k + i] ?? null : '', r.b ? r.b[k + i] ?? null : ''])]))).then(() => toast('Diferencias copiadas para Excel'), toastError)
  }
  const cellText = (v: string | null | undefined): JSX.Element => (v === null || v === undefined ? <i className="text-ink-3">NULL</i> : v === '' ? <i className="text-ink-3">vacío</i> : <>{v.slice(0, 160)}</>)
  const message = error ?? why

  return (
    <Modal open={open} onClose={close} width={980} title="Comparar con otra base" subtitle="La misma consulta en los dos lados, en modo lectura.">
      <div data-accent={savedAccent()} className="flex flex-col gap-3 h-[64vh]">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-well min-w-0"><ConnDot color={profileColor(profiles.find((p) => p.id === from.id))} /><span className="truncate font-medium">{nameOf(from)}</span></span>
          <ArrowRight size={14} className="text-ink-3 shrink-0" />
          <Select label="Conexión para comparar" value={to.id} className="max-w-60" options={profiles.map((p) => ({ id: p.id, label: p.name, dot: <ConnDot color={profileColor(p)} />, hint: [p.server, p.database].filter(Boolean).join(' · ') }))} onChange={(id) => pick({ id, database: '' })} />
          <Select label="Base para comparar" value={to.database} className="max-w-52" options={[{ id: '', label: other?.database || 'Base de la conexión' }, ...[...new Set([...(dbs[to.id] ?? []), ...(to.database ? [to.database] : [])])].filter((d) => d !== other?.database).map((d) => ({ id: d, label: d }))]} onChange={(database) => pick({ ...to, database })} />
          <span className="flex-1" />
          {busy ? <Button icon={Stop} onClick={stop}>Cancelar</Button> : <Button variant="primary" icon={GitDiff} onClick={() => void start()}>Comparar</Button>}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap max-h-[68px] overflow-y-auto">
          <span className="text-ink-3 mr-0.5" title="Las filas que coinciden en estas columnas se comparan entre sí">Identificar cada fila por</span>
          {set.columns.map((c, i) => { const on = key.includes(c); return <button key={i} type="button" aria-pressed={on} disabled={!c} onClick={() => setKey((k) => (on ? k.filter((x) => x !== c) : [...k, c]))} className={cx('h-6 px-2 rounded-md text-[12px] transition-colors', on ? 'bg-ink text-card font-medium' : 'bg-well text-ink-2 hover:text-ink')}>{c || '(sin nombre)'}</button> })}
        </div>
        {res && (
          <div className="flex items-center gap-2 flex-wrap">
            <Tabs<Filter> label="Qué filas mostrar" value={filter} onChange={setFilter} items={[{ id: 'all', label: 'Todas', count: res.rows.length }, { id: 'diff', label: 'Distintas', count: count('diff') }, { id: 'only-a', label: 'Faltan allá', count: count('only-a') }, { id: 'only-b', label: 'Faltan acá', count: count('only-b') }]} />
            <span className="text-ink-3 tabular-nums">{num(res.same)} iguales</span>
            <span className="flex-1" />
            <SearchInput value={q} onChange={setQ} placeholder="Filtrar…" className="w-44" />
            <Button icon={Copy} disabled={!shown.length} onClick={copy}>Copiar para Excel</Button>
          </div>
        )}
        {res && (res.onlyA.length > 0 || res.onlyB.length > 0) && <p className="text-[12px] text-ink-3">No se comparan, porque están en un solo lado: {[...res.onlyA, ...res.onlyB].slice(0, 12).join(', ')}{res.onlyA.length + res.onlyB.length > 12 && '…'}</p>}
        <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-line">
          {message ? <p role="alert" className="p-4 text-red whitespace-pre-wrap break-words">{message}</p>
            : busy ? <Empty icon={GitDiff} title="Comparando…" text="La consulta está corriendo en los dos lados." />
            : !res ? <Empty icon={GitDiff} title="Elegí con qué comparar" text="Vas a ver sólo lo que cambia, dato por dato." />
            : !res.rows.length ? <Empty icon={Equals} title="Son iguales" text={`Las ${num(res.same)} filas coinciden en las dos bases.`} />
            : <>
              {shown.slice(0, SHOWN).map((r, i) => (
                <div key={i} className="flex items-start gap-3 px-3 py-1.5 border-b border-line text-[12.5px] selectable">
                  <span className="w-52 shrink-0 font-medium break-words leading-5">{r.key.map((v, j) => <span key={j}>{j > 0 && <span className="text-ink-3"> · </span>}{v || '(vacío)'}</span>)}</span>
                  {r.status === 'diff' ? <span className="flex-1 min-w-0 flex flex-col gap-0.5">{r.changed.map((c) => (
                    <span key={c} className="flex items-baseline gap-2 leading-5"><span className="w-40 shrink-0 truncate text-ink-3" title={res.columns[c]}>{res.columns[c]}</span><span className="min-w-0 break-words">{cellText(r.a![c])}</span><ArrowRight size={11} className="self-center shrink-0 text-ink-3" /><span className="min-w-0 break-words font-medium text-accent">{cellText(r.b![c])}</span></span>
                  ))}</span> : <span className="flex-1 min-w-0 flex items-baseline gap-2"><Chip tone="amber">{r.status === 'only-a' ? 'Falta allá' : 'Falta acá'}</Chip><span className="truncate text-ink-2">{(r.a ?? r.b)!.slice(res.keyCount, res.keyCount + 6).map((v) => v ?? 'NULL').join(' · ')}</span></span>}
                </div>
              ))}
              {shown.length > SHOWN && <p className="px-3 py-2.5 text-ink-3">{num(shown.length - SHOWN)} más. Filtrá para verlas, o copialas todas para Excel.</p>}
              {!shown.length && <p className="px-3 py-8 text-center text-ink-3">Nada coincide.</p>}
            </>}
        </div>
      </div>
    </Modal>
  )
}
