import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChatText, ClockCounterClockwise, Copy, CursorText, Database, DotsThree, Gauge, GitDiff, MagicWand, PencilSimple, Play, Plus, SidebarSimple, Star, Stop, Table, WarningCircle, X, ArrowUUpLeft, CheckCircle } from '@phosphor-icons/react'
import type { SqlProfile } from '../../../src/plugins/connections/sql'
import { formatSql } from '../../../src/plugins/sql-runner/format-sql'
import { buildSqlSchema, connectionProblem, friendlyError, missingObject, type SqlSchemaTree } from '../../../src/plugins/sql-runner/sql-meta'
import { usedDatabase } from '../../../src/plugins/sql-runner/edit-script'
import { messageText, outcome } from '../../../src/plugins/sql-runner/outcome'
import { findRisks, tabTitle } from '../../../src/plugins/sql-runner/sql-text'
import { applyParams, findParams } from '../../../src/plugins/sql-runner/sql-tools'
import type { QueryFavorite, QueryResult, QueryTab, QueryTabsState } from '../../../src/plugins/sql-runner/types'
import { call, errText } from '../../lib/ipc'
import { play } from '../../lib/sound'
import { clock, ms, plural } from '../../lib/format'
import { useActive } from '../../lib/hooks'
import { clearIntent, useNav } from '../../lib/nav'
import { AccentPicker, useAccent } from './Accent'
import { at, Button, Chip, cx, Empty, IconButton, PageHeader, Switch, type Tone } from '../../ui'
import { confirm } from '../../ui/modal'
import { Menu, Select } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { CodeEditor, type Cursor, type EditorHandle } from './CodeEditor'
import { Compare } from './Compare'
import { ConnectionEditor } from './Connection'
import { CONN_RED, ConnDot, isProduction, profileColor } from './ConnColor'
import { dropEdits, findEditable, pendingEdits, type Editable } from './edits'
import { Explorer, type Script } from './Explorer'
import { Grid } from './Grid'
import { History } from './History'
import { ParamBar } from './ParamBar'
import type { SaveContext } from './Changes'
import { takeStats, Times } from './Times'
import type { StatsSummary } from '../../../src/plugins/sql-runner/sql-tools'

interface Run { id: string; running: boolean; startedAt: number; result: QueryResult | null; view: number | 'messages'; sql: string; locate?: string[]; text: string; readOnly: boolean; where: string; endedAt?: number
  /** De dónde salió: lo que se edite vuelve ahí aunque después se elija otra conexión en la pestaña */
  from: { profileId: string; name: string; server: string; risky: boolean; color: string | null; database: string }
  edit?: Editable
  /** Hasta cuántas filas se trajeron por resultado */
  max: number; stats?: StatsSummary | null }

const envTone = (tag: string): Tone => (isProduction(tag) ? 'red' : 'neutral')
const fresh = (n: number, profileId: string | null): QueryTab => ({ id: crypto.randomUUID(), title: `Consulta ${n}`, sql: '', profileId, database: '', readOnly: true, updatedAt: Date.now() })
const PANEL_KEY = 'setto2:sql-explorer'
const WIDTH_KEY = 'setto2:sql-panel-width'
const PANEL_W = 256
const SPLIT_KEY = 'setto2:sql-split'
const ROWS_KEY = 'setto2:sql-rows'
const ROWS = [1000, 5000, 20_000]
const rowsLabel = (n: number): string => `Hasta ${n.toLocaleString('es-AR')} filas`
/** Para volver a ejecutar sin preguntar: sólo si no puede cambiar nada. */
const writes = (sql: string): boolean => /\b(insert|update|delete|merge|exec(ute)?|drop|alter|create|truncate|into|next\s+value)\b/i.test(sql.replace(/'(?:[^']|'')*'|\/\*[\s\S]*?\*\/|--[^\n]*/g, ' '))

export function Sql(): JSX.Element {
  const active = useActive()
  const { intents } = useNav()
  const [profiles, setProfiles] = useState<SqlProfile[] | null>(null)
  const [st, setSt] = useState<QueryTabsState | null>(null)
  const [runs, setRuns] = useState<Record<string, Run>>({})
  const [databases, setDatabases] = useState<string[]>([])
  const [schema, setSchema] = useState<SqlSchemaTree>({})
  const [favs, setFavs] = useState<QueryFavorite[]>([])
  const [panel, setPanel] = useState(() => localStorage.getItem(PANEL_KEY) !== '0')
  const [split, setSplit] = useState(() => Number(localStorage.getItem(SPLIT_KEY)) || 42)
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || PANEL_W)
  const [rows, setRows] = useState(() => { const n = Number(localStorage.getItem(ROWS_KEY)); return ROWS.includes(n) ? n : ROWS[0]! })
  const keepRows = (n: number): void => { setRows(n); localStorage.setItem(ROWS_KEY, String(n)) }
  const [side, setSide] = useState<'objects' | 'history'>('objects')
  const [conn, setConn] = useState<{ profile: SqlProfile | null; problem?: string } | null>(null)
  /** Parámetros que pidió la última ejecución (una selección puede tener más que la consulta entera). */
  const [ask, setAsk] = useState<{ tab: string; sql: string; names: string[] } | null>(null)
  const paramBox = useRef<HTMLDivElement>(null)
  const [accent, setAccent] = useAccent()
  const editor = useRef<EditorHandle | null>(null)
  const cursor = useRef<((c: Cursor) => void) | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const autorun = useRef<string | null>(null)

  // ── Carga y guardado automático ──
  const loadProfiles = useCallback(() => { call<SqlProfile[]>('sql:list').then(setProfiles, (e) => { setProfiles([]); toastError(e) }) }, [])
  useEffect(() => {
    call<QueryTabsState | null>('sql:tabs-get').then((s) => {
      if (s?.tabs?.length) setSt({ tabs: s.tabs, activeId: s.activeId ?? s.tabs[0]!.id, closed: s.closed ?? [] })
      else { const t = fresh(1, null); setSt({ tabs: [t], activeId: t.id, closed: [] }) }
    }, toastError)   // Sin leerlas no se muestra el editor: guardar encima perdería las pestañas.
    call<QueryFavorite[]>('sql:favs-get').then(setFavs, () => undefined)
  }, [])
  useEffect(() => { if (active) loadProfiles() }, [active, loadProfiles])
  const latest = useRef(st)
  latest.current = st
  const dirty = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flush = useCallback(() => {
    if (!dirty.current) return
    clearTimeout(dirty.current); dirty.current = null
    if (latest.current) call('sql:tabs-save', latest.current).catch(() => toast('No se pudieron guardar las consultas', 'error'))
  }, [])
  const update = useCallback((fn: (s: QueryTabsState) => QueryTabsState) => {
    setSt((s) => (s ? fn(s) : s))
    if (dirty.current) clearTimeout(dirty.current)
    dirty.current = setTimeout(flush, 400)
  }, [flush])
  useEffect(() => { window.addEventListener('beforeunload', flush); return () => window.removeEventListener('beforeunload', flush) }, [flush])

  const tab = st?.tabs.find((t) => t.id === st.activeId) ?? st?.tabs[0] ?? null
  const current = profiles?.find((p) => p.id === tab?.profileId) ?? (tab?.profileId ? null : profiles?.[0]) ?? null
  const profile = current
  const database = tab ? tab.database.trim() || profile?.database || '' : ''
  const run = tab ? runs[tab.id] : undefined
  const result = run?.result ?? null

  const patch = useCallback((id: string, p: Partial<QueryTab>) => update((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...p, updatedAt: Date.now() } : t)) })), [update])
  const add = useCallback((init: Partial<QueryTab> = {}) => update((s) => {
    const cur = s.tabs.find((t) => t.id === s.activeId)
    const t: QueryTab = { ...fresh(s.tabs.length + 1, cur?.profileId ?? null), ...(init.profileId === undefined ? { database: cur?.database ?? '' } : {}), ...init }
    if (init.sql && !init.title) t.title = tabTitle(init.sql, `Consulta ${s.tabs.length + 1}`)
    return { ...s, tabs: [...s.tabs, t], activeId: t.id }
  }), [update])
  /** Con datos editados sin guardar, pregunta antes de perderlos. */
  const mayLose = async (r: Run | undefined, action: string): Promise<boolean> => {
    const n = pendingEdits(r?.id)
    if (n && !await confirm({ title: '¿Descartar los cambios sin guardar?', message: `En el resultado ${n === 1 ? 'hay un cambio que todavía no se guardó' : `hay ${n} cambios que todavía no se guardaron`} en la base.`, confirmLabel: action, danger: true })) return false
    if (r) dropEdits(r.id)
    return true
  }
  const close = async (id: string): Promise<void> => {
    if (!await mayLose(runs[id], 'Descartar y cerrar')) return
    if (runs[id]?.running) void call('sql:cancel', runs[id].id).catch(() => undefined)
    update((s) => {
      const i = s.tabs.findIndex((t) => t.id === id)
      const t = s.tabs[i]
      if (!t) return s
      const rest = s.tabs.filter((x) => x.id !== id)
      const closed = t.sql.trim() ? [t, ...s.closed.filter((x) => x.id !== id)].slice(0, 30) : s.closed
      if (!rest.length) { const n = fresh(1, t.profileId); return { tabs: [n], activeId: n.id, closed } }
      return { tabs: rest, closed, activeId: s.activeId === id ? rest[Math.max(0, i - 1)]!.id : s.activeId }
    })
  }
  const reopen = useCallback(() => update((s) => {
    const [t, ...closed] = s.closed
    return t ? { tabs: [...s.tabs, t], activeId: t.id, closed } : s
  }), [update])

  // Pedidos de otras pantallas (Inicio, Ctrl+K, Portapapeles).
  const ready = !!st
  useEffect(() => {
    const it = intents.sql
    if (!it || !ready) return
    const p = (it.payload ?? {}) as Partial<QueryFavorite>
    if (it.action === 'open-query') {
      const same = latest.current?.tabs.find((t) => t.id === p.id)
      if (same) update((s) => ({ ...s, activeId: same.id }))
      else add({ sql: p.sql ?? '', title: p.title || undefined, profileId: p.profileId ?? null, database: p.database ?? '' })
    } else if (it.action === 'open-sql') add({ sql: p.sql ?? '' })
    clearIntent('sql')
  }, [intents.sql, ready, add, update])

  // Bases del servidor y autocompletado.
  const pid = profile?.id
  const [reads, setReads] = useState(0)
  useEffect(() => { setDatabases([]) }, [pid])
  useEffect(() => {
    if (!pid) return
    let alive = true
    call<QueryResult>('sql:meta', { profileId: pid, kind: 'databases' }).then((r) => { if (alive && r.ok) setDatabases((r.sets[0]?.rows ?? []).map((x) => x[0] ?? '').filter(Boolean)) }, () => undefined)
    return () => { alive = false }
  }, [pid, reads])
  useEffect(() => {
    setSchema({})
    if (!pid) return
    let alive = true
    call<QueryResult>('sql:meta', { profileId: pid, database, kind: 'completion' }).then((r) => { if (alive && r.ok) setSchema(buildSqlSchema(r.sets[0]?.rows ?? [])) }, () => undefined)
    return () => { alive = false }
  }, [pid, database])

  // ── Ejecutar: lo seleccionado o, si no hay selección, todo ──
  /** `again`: repite esa ejecución tal cual, en la misma base (después de guardar datos editados). */
  const execute = async (again?: Run, max = again?.max ?? rows): Promise<void> => {
    if (!tab || run?.running) return
    const profile = again ? profiles?.find((p) => p.id === again.from.profileId) : current
    if (!profile) { if (!again) setConn({ profile: null }); return }
    const base = again ? again.from.database : tab.database, database = base.trim() || profile.database || ''
    const sel = again ? undefined : editor.current?.selection()
    const partial = !!sel?.text.trim()
    let text = again ? again.text : partial ? sel!.text : tab.sql
    if (!text.trim()) return
    const names = again ? [] : findParams(text)
    if (names.length) {
      const typing = paramBox.current?.contains(document.activeElement)   // Enter o F5 ahí: vacío es un texto vacío
      const first = names.find((n) => tab.params?.[n] === undefined)
      if (first && !typing) {
        setAsk({ tab: tab.id, sql: tab.sql, names })
        requestAnimationFrame(() => paramBox.current?.querySelector<HTMLInputElement>(`[data-param="${first}"]`)?.focus())
        return
      }
      const vals = Object.fromEntries(names.map((n) => [n, tab.params?.[n] ?? '']))
      if (first) patch(tab.id, { params: { ...tab.params, ...vals } })
      text = applyParams(text, vals)
    }
    const where = [profile.name, database].filter(Boolean).join(' · ')
    if (!tab.readOnly) {
      const risks = findRisks(text)
      if (risks.length && !await confirm({ title: `¿Ejecutar ${risks.map((r) => r.label).join(' y ')}?`, message: `Los cambios se aplican de verdad en ${where}.`, confirmLabel: 'Ejecutar', danger: true })) return
    }
    if (!await mayLose(run, 'Descartar y ejecutar')) return
    const id = crypto.randomUUID()
    const startedAt = Date.now(), measure = !!tab.stats
    setRuns((r) => ({ ...r, [tab.id]: { id, max, running: true, startedAt, result: null, view: 0, sql: tab.sql, text, readOnly: tab.readOnly, where: usedDatabase(text) || database, from: { profileId: profile.id, name: profile.name, server: `${profile.server}|${profile.user}`, risky: isProduction(profile.tag ?? '') || profileColor(profile) === CONN_RED, color: profileColor(profile), database } } }))
    let res: QueryResult
    try { res = await call<QueryResult>('sql:query', { runId: id, profileId: profile.id, database: base, sql: measure ? `SET STATISTICS IO, TIME ON\nGO\n${text}` : text, readOnly: tab.readOnly, maxRows: max }) }
    catch (e) { res = { ok: false, error: errText(e), sets: [], messages: [], ms: Date.now() - startedAt } }
    if (measure && typeof res.line === 'number') res.line = Math.max(1, res.line - 2)
    const { result: clean, stats } = measure ? takeStats(res) : { result: res, stats: null }
    res = clean
    if (partial && typeof res.line === 'number') res.line += sel!.line - 1
    setRuns((r) => (r[tab.id]?.id === id ? { ...r, [tab.id]: { ...r[tab.id]!, running: false, result: res, stats, endedAt: Date.now(), view: res.ok && res.sets.length ? 0 : 'messages' } } : r))
    if (res.ok && res.sets.length) {
      findEditable(text, res, profile.id, database).catch((e): Editable => ({ target: null, blocker: errText(e) }))
        .then((edit) => setRuns((r) => (r[tab.id]?.id === id ? { ...r, [tab.id]: { ...r[tab.id]!, edit } } : r)))
    }
    // Las que tardan avisan al terminar: seguro ya estabas mirando otra cosa.
    if (Date.now() - startedAt > 3000) play(res.ok ? 'done' : 'error')
    const problem = connectionProblem(res)
    if (problem) { const f = friendlyError(res.error, problem); setConn({ profile, problem: `${f.title}. ${f.hint}` }) }
    const missing = missingObject(res)
    if (missing && !usedDatabase(text)) {
      call<QueryResult>('sql:meta', { profileId: profile.id, database: base, kind: 'locate', table: missing }).then((m) => {
        const cur = m.sets[0]?.rows[0]?.[0]
        const found = (m.sets[1]?.rows ?? []).map((x) => x[0] ?? '').filter((d) => d && d !== cur)
        if (m.ok && found.length) setRuns((r) => (r[tab.id]?.id === id ? { ...r, [tab.id]: { ...r[tab.id]!, locate: found } } : r))
      }, () => undefined)
    }
    if (!tab.named && tab.sql.trim()) patch(tab.id, { title: tabTitle(tab.sql, tab.title) })
  }
  const exec = useRef(execute)
  exec.current = execute
  useEffect(() => { if (tab && profile && autorun.current === tab.id) { autorun.current = null; void exec.current() } }, [tab, profile])
  useEffect(() => {
    if (!active) return
    const key = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return
      if (e.key === 'F5') { e.preventDefault(); void exec.current() }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 't') { e.preventDefault(); reopen() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [active, reopen])

  const reviewFor = (r: Run): SaveContext => ({
    where: `${r.from.name} · ${r.edit?.target?.database || r.from.database || 'base por defecto'}`, risky: r.from.risky, color: r.from.color,
    readOnly: tab?.readOnly ?? true,
    run: async (sql, dry) => {
      const p = (await call<SqlProfile[]>('sql:list')).find((x) => x.id === r.from.profileId)
      if (!p || `${p.server}|${p.user}` !== r.from.server) throw new Error('La conexión cambió desde que ejecutaste la consulta. Volvé a ejecutarla antes de guardar.')
      return call<QueryResult>('sql:query', { runId: crypto.randomUUID(), profileId: p.id, database: r.edit!.target!.database || r.from.database, sql, readOnly: dry })
    },
    refresh: async (fresh) => {
      const id = tab!.id
      const res = await call<QueryResult>('sql:query', { runId: crypto.randomUUID(), profileId: r.from.profileId, database: r.from.database, sql: r.text, readOnly: r.readOnly, maxRows: r.max }).catch(() => null)
      const next = res?.ok ? res.sets[0] : null
      if (!res || !next || next.columns.join('\n') !== r.result?.sets[0]?.columns.join('\n')) return null
      setRuns((x) => (x[id]?.id === r.id ? { ...x, [id]: { ...x[id]!, ...(fresh && { id: crypto.randomUUID() }), result: res, endedAt: Date.now() } } : x))
      return next
    },
    rerun: () => void exec.current(r),
  })
  const showPanel = (v: boolean): void => { setPanel(v); localStorage.setItem(PANEL_KEY, v ? '1' : '0') }
  const useBase = (d: string): void => { if (tab) patch(tab.id, { database: d === profile?.database ? '' : d }) }
  const openScript = (s: Script): void => {
    const id = crypto.randomUUID()
    if (s.run) autorun.current = id
    add({ id, sql: s.sql, database: s.database === profile?.database ? '' : s.database, ...(s.title && { title: s.title, named: true }) })
  }
  const isFav = !!tab?.sql.trim() && favs.some((f) => f.sql.trim() === tab.sql.trim())
  const saveFavs = (list: QueryFavorite[]): void => { setFavs(list); call('sql:favs-save', list).catch(toastError) }
  const toggleFav = (): void => {
    if (!tab?.sql.trim()) return
    if (isFav) saveFavs(favs.filter((f) => f.sql.trim() !== tab.sql.trim()))
    else { saveFavs([{ id: crypto.randomUUID(), title: tab.title, sql: tab.sql, profileId: tab.profileId, database: tab.database, createdAt: Date.now() }, ...favs]); toast('Guardada en favoritas') }
  }
  const drag = (e: React.PointerEvent): void => {
    e.preventDefault()
    const box = body.current!.getBoundingClientRect()
    let v = split
    const move = (ev: PointerEvent): void => { v = Math.min(80, Math.max(18, ((ev.clientY - box.top) / box.height) * 100)); setSplit(v) }
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); localStorage.setItem(SPLIT_KEY, String(v)) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const keepWidth = (w: number): void => { const v = Math.round(Math.min(520, Math.max(190, w))); setWidth(v); localStorage.setItem(WIDTH_KEY, String(v)) }
  const dragPanel = (e: React.PointerEvent): void => {
    e.preventDefault()
    const x0 = e.clientX, w0 = width
    const move = (ev: PointerEvent): void => keepWidth(w0 + ev.clientX - x0)
    const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const dbOptions = useMemo(() => [
    { id: '', label: profile?.database || 'Base de la conexión' },
    ...[...new Set([...databases, ...(tab?.database ? [tab.database] : [])])].filter((d) => d !== profile?.database).map((d) => ({ id: d, label: d })),
  ], [databases, profile?.database, tab?.database])

  const ownParams = useMemo(() => (tab?.sql.includes('@') ? findParams(tab.sql) : []), [tab?.sql])
  const asked = ask && ask.tab === tab?.id && ask.sql === tab.sql ? ask : null
  const paramNames = [...new Set([...ownParams, ...(asked?.names ?? [])])]

  if (!st || !tab || !profiles) return <div className="p-5"><PageHeader title="Consultas SQL" subtitle="Cargando…" /></div>
  const color = profileColor(profile)
  const errorLine = result && !result.ok && typeof result.line === 'number' && run?.sql === tab.sql ? result.line : null

  return (
    <div data-accent={accent} className="h-full flex flex-col gap-3 p-5">
      <PageHeader title="Consultas SQL" subtitle={profile ? [profile.server, database].filter(Boolean).join(' · ') : 'Elegí una conexión para empezar.'}>
        <label className="flex items-center gap-2 mr-1 text-ink-2" title="Con lectura activada, lo que ejecutes se deshace al terminar: no cambia nada en la base.">
          {tab.readOnly ? 'Solo lectura' : <span className="text-amber font-medium">Aplica cambios</span>}
          <Switch label="Solo lectura" on={tab.readOnly} onChange={(readOnly) => patch(tab.id, { readOnly })} />
        </label>
        <Select label="Conexión" icon={Database} placeholder="Elegí una conexión" value={profile?.id ?? null} className="max-w-64"
          options={profiles.map((p) => ({ id: p.id, label: p.name, dot: <ConnDot color={profileColor(p)} />, hint: [p.server, p.database].filter(Boolean).join(' · '), badge: p.tag ? <Chip tone={envTone(p.tag)}>{p.tag}</Chip> : undefined }))}
          onChange={(id) => patch(tab.id, { profileId: id, database: '' })}
          footer={(done) => (
            <div className="flex">
              <Button variant="ghost" icon={Plus} className="flex-1 justify-start!" onClick={() => { done(); setConn({ profile: null }) }}>Nueva conexión</Button>
              {profile && <IconButton icon={PencilSimple} label={`Editar ${profile.name}`} className="h-8! w-8!" onClick={() => { done(); setConn({ profile }) }} />}
            </div>
          )} />
        {profile && <Select label="Base de datos" value={tab.database === profile.database ? '' : tab.database} options={dbOptions} onChange={(d) => patch(tab.id, { database: d })} className="max-w-48" />}
        {run?.running
          ? <Button icon={Stop} onClick={() => { call('sql:cancel', run.id).catch(toastError) }}>Cancelar <Clock from={run.startedAt} /></Button>
          : <Button variant="run" icon={Play} title="F5 · con texto seleccionado ejecuta sólo eso" aria-keyshortcuts="F5" disabled={!tab.sql.trim()} onClick={() => void execute()}>Ejecutar<span aria-hidden className="ml-0.5 text-[11px] font-medium opacity-65">F5</span></Button>}
      </PageHeader>

      <div className="flex-1 min-h-0 flex">
        {panel && (profile || side === 'history') && (<>
          <aside aria-label={side === 'history' ? 'Historial y favoritas' : 'Objetos de la base'} className="rise card p-2.5 shrink-0 flex flex-col gap-2" style={{ ...at(2), width }}>
            <div role="tablist" aria-label="Panel lateral" className="flex p-0.5 rounded-[9px] bg-well shrink-0">
              {([['objects', 'Objetos'], ['history', 'Historial']] as const).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={side === id} onClick={() => setSide(id)} className={cx('flex-1 h-7 rounded-[7px] text-[12.5px] font-medium transition-colors', side === id ? 'bg-card text-accent shadow-card' : 'text-ink-3 hover:text-ink')}>{label}</button>
              ))}
            </div>
            <div className="flex-1 min-h-0">
              {side === 'history' ? <History favs={favs} profiles={profiles} stamp={run?.endedAt} onRemoveFav={(id) => saveFavs(favs.filter((f) => f.id !== id))} onPick={(q) => add(q)} />
                : profile && <Explorer key={`${profile.id}|${profile.server}|${profile.user}`} profile={profile} database={database} databases={databases} onUse={useBase} onOpen={openScript} onReload={() => setReads((n) => n + 1)} />}
            </div>
          </aside>
          <div role="separator" aria-orientation="vertical" aria-label="Cambiar el ancho del panel" aria-valuenow={width} tabIndex={0} title="Arrastrá para cambiar el ancho. Doble clic: el normal." onPointerDown={dragPanel} onDoubleClick={() => keepWidth(PANEL_W)}
            onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); keepWidth(width + (e.key === 'ArrowLeft' ? -16 : 16)) } }}
            className="group w-3 shrink-0 grid place-items-center cursor-col-resize outline-none"><span className="h-9 w-1 rounded-full bg-line-strong opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity" /></div>
        </>)}
        <div ref={body} className="flex-1 min-w-0 flex flex-col">
          <section className="rise card relative flex flex-col min-h-0" style={{ ...at(3), flexBasis: `${split}%`, flexShrink: 0, flexGrow: 0 }}>
            {color && <span aria-hidden data-conn-color className="fade absolute top-0 inset-x-3 h-[3px] rounded-b-full" style={{ background: color }} />}
            <div className="flex items-center gap-1 h-11 pl-2 pr-2 border-b border-line shrink-0">
              <IconButton icon={SidebarSimple} label={panel ? 'Ocultar los objetos' : 'Mostrar los objetos'} onClick={() => showPanel(!panel)} />
              <div role="tablist" aria-label="Consultas abiertas" className="flex items-center gap-1 min-w-0 overflow-x-auto [scrollbar-width:none]">
                {st.tabs.map((t) => <QueryTabButton key={t.id} tab={t} color={profileColor(profiles.find((p) => p.id === (t.profileId ?? profiles[0]?.id)))} on={t.id === tab.id} running={!!runs[t.id]?.running}
                  onPick={() => update((s) => ({ ...s, activeId: t.id }))} onClose={() => void close(t.id)} onRename={(title) => patch(t.id, { title, named: true })} />)}
              </div>
              <IconButton icon={Plus} label="Nueva consulta" onClick={() => add()} />
              <span className="flex-1" />
              <IconButton icon={Star} on={isFav} label={isFav ? 'Quitar de favoritas' : 'Guardar en favoritas'} disabled={!tab.sql.trim()} onClick={toggleFav} />
              <IconButton icon={ClockCounterClockwise} label="Historial y favoritas" on={panel && side === 'history'} onClick={() => { const off = panel && side === 'history'; setSide(off ? 'objects' : 'history'); if (!panel) showPanel(true) }} />
              <AccentPicker value={accent} onChange={setAccent} />
              <Menu trigger={(p) => <button type="button" aria-label="Más opciones de la consulta" className="btn btn-ghost btn-icon" {...p}><DotsThree size={16} weight="bold" /></button>} items={[
                { label: 'Ordenar el SQL', icon: MagicWand, disabled: !tab.sql.trim(), onClick: () => patch(tab.id, { sql: formatSql(tab.sql) }) },
                { label: tab.stats ? 'Dejar de medir lecturas' : 'Medir lecturas', icon: Gauge, onClick: () => { patch(tab.id, { stats: !tab.stats }); toast(tab.stats ? 'Ya no se miden las lecturas' : 'Al ejecutar, el tiempo del resultado muestra las páginas leídas de cada tabla') } },
                { label: 'Reabrir la última cerrada', icon: ArrowUUpLeft, hint: 'Ctrl+Shift+T', disabled: !st.closed.length, onClick: reopen },
              ]} />
            </div>
            <div className="flex-1 min-h-0">
              <CodeEditor docKey={tab.id} value={tab.sql} onChange={(sql) => { if (latest.current?.tabs.find((t) => t.id === tab.id)?.sql !== sql) patch(tab.id, { sql }) }} schema={schema} error={errorLine} onRun={() => void exec.current()} onCursor={(c) => cursor.current?.(c)} handle={editor} />
            </div>
            {paramNames.length > 0 && <ParamBar box={paramBox} names={paramNames} values={tab.params ?? {}} missing={asked?.names ?? []} onChange={(n, v) => patch(tab.id, { params: { ...tab.params, [n]: v } })} onRun={() => void exec.current()} />}
            <EditorStatus handle={cursor} color={color} name={profile?.name ?? ''} server={profile?.server ?? ''} database={database} rows={rows} onRows={keepRows} />
          </section>
          <div role="separator" aria-orientation="horizontal" aria-label="Cambiar el alto del editor" onPointerDown={drag} className="group h-3 shrink-0 grid place-items-center cursor-row-resize"><span className="w-9 h-1 rounded-full bg-line-strong opacity-0 group-hover:opacity-100 transition-opacity" /></div>
          <section className="rise card relative overflow-hidden p-3 flex-1 min-h-0 flex flex-col" style={at(5)}>
            {run?.running && <span aria-hidden className="working" />}
            {!profiles.length ? (
              <Empty icon={Database} title="Todavía no hay conexiones" text="Agregá tu primer SQL Server para empezar a consultar."><Button variant="primary" icon={Plus} onClick={() => setConn({ profile: null })}>Nueva conexión</Button></Empty>
            ) : run?.running ? (
              <Working from={run.startedAt} />
            ) : !result || !run ? (
              <Empty icon={Play} title="Los resultados aparecen acá" text="Escribí una consulta y presioná F5. Si seleccionás una parte, se ejecuta sólo eso." />
            ) : (
              <Results key={run.id} run={run} result={result} name={tab.title} review={reviewFor(run)} profiles={profiles} onMore={!writes(run.text) ? (n) => void execute(run, n) : undefined} onLine={(n) => editor.current?.goTo(n)} onView={(view) => setRuns((r) => ({ ...r, [tab.id]: { ...run, view } }))}
                onDatabase={(d) => { patch(tab.id, { database: d }); setTimeout(() => void exec.current(), 0) }} />
            )}
          </section>
        </div>
      </div>

      <ConnectionEditor open={!!conn} profile={conn?.profile ?? null} problem={conn?.problem} onClose={() => setConn(null)} onDeleted={loadProfiles}
        onSaved={(p) => { loadProfiles(); if (!conn?.profile) patch(tab.id, { profileId: p.id, database: '' }) }} />
    </div>
  )
}

/** Pie del editor: dónde corre la consulta y qué parte se va a ejecutar. Lleva su propio estado para que mover el cursor no redibuje los resultados. */
function EditorStatus({ handle, color, name, server, database, rows, onRows }: { rows: number; onRows: (n: number) => void; color: string | null; name: string; handle: React.MutableRefObject<((c: Cursor) => void) | null>; server: string; database: string }): JSX.Element {
  const [c, setC] = useState<Cursor>({ line: 1, col: 1, selected: 0 })
  useEffect(() => { handle.current = setC; return () => { handle.current = null } }, [handle])
  return (
    <footer className="flex items-center gap-1.5 h-7 px-3 border-t border-line rounded-b-[inherit] shrink-0 text-[11.5px] text-ink-3" style={color ? { background: `color-mix(in srgb, ${color} 10%, var(--card))` } : undefined}>
      {server && <>{color ? <><ConnDot color={color} /><span className="font-medium text-ink shrink-0">{name}</span><span aria-hidden>·</span></> : <Database size={12} weight="fill" className="text-accent shrink-0" />}<span className="truncate"><span className="font-medium text-ink-2">{database || 'Base por defecto'}</span> en {server}</span></>}
      <span className="flex-1" />
      {c.selected > 0 && <span className="fade flex items-center gap-1 font-medium text-accent shrink-0"><CursorText size={12} />F5 ejecuta sólo lo seleccionado ({plural(c.selected, 'línea', 'líneas')})</span>}
      <Menu trigger={(p) => <button type="button" title="Cuántas filas traer por resultado" className="shrink-0 h-5 px-1.5 rounded-md hover:bg-hover hover:text-ink tabular-nums" {...p}>{rowsLabel(rows)}</button>} items={ROWS.map((n) => ({ label: rowsLabel(n), hint: n === rows ? 'Elegido' : undefined, onClick: () => onRows(n) }))} />
      <span className="tabular-nums shrink-0 pl-2">Línea {c.line}, columna {c.col}</span>
    </footer>
  )
}

function Clock({ from }: { from: number }): JSX.Element {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 100); return () => clearInterval(t) }, [])
  return <span className="tabular-nums text-ink-3">{ms(Math.max(0, now - from))}</span>
}

function QueryTabButton({ tab, color, on, running, onPick, onClose, onRename }: { tab: QueryTab; color: string | null; on: boolean; running: boolean; onPick: () => void; onClose: () => void; onRename: (t: string) => void }): JSX.Element {
  const [name, setName] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (on) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [on])
  const done = (save: boolean): void => { if (save && name?.trim() && name.trim() !== tab.title) onRename(name.trim()); setName(null) }
  return (
    <div ref={ref} className={cx('hover-row flex items-center h-7.5 rounded-lg shrink-0 max-w-52 transition-colors', on ? 'bg-accent-soft text-accent' : 'text-ink-3 hover:text-ink hover:bg-hover')} onAuxClick={(e) => { if (e.button === 1) onClose() }}>
      {name !== null
        ? <input autoFocus value={name} aria-label="Nombre de la consulta" onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onBlur={() => done(true)} onKeyDown={(e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false) } }} className="w-36 px-2.5 bg-transparent outline-none text-[12.5px]" />
        : <button type="button" role="tab" aria-selected={on} title={`${tab.title} (doble clic para renombrar)`} onClick={onPick} onDoubleClick={() => setName(tab.title)} className="h-full pl-2.5 min-w-0 flex items-center gap-1.5 text-[12.5px] font-medium">
            {running && <span className="spin w-3 h-3 rounded-full border-[1.5px] border-line-strong border-t-accent shrink-0" />}<ConnDot color={color} className="w-1.5! h-1.5!" /><span className="truncate">{tab.title}</span>
          </button>}
      <button type="button" aria-label={`Cerrar ${tab.title}`} onClick={onClose} className={cx('grid place-items-center w-6 h-full shrink-0 text-ink-3 hover:text-ink', !on && 'row-actions')}><X size={11} /></button>
    </div>
  )
}

/** Mientras corre: la forma de una tabla latiendo. Si tarda menos de un parpadeo, no llega a verse. */
function Working({ from }: { from: number }): JSX.Element {
  return (
    <div className="late relative h-full overflow-hidden" role="status">
      <div aria-hidden className="skeleton flex flex-col">
        {Array.from({ length: 12 }, (_, r) => (
          <div key={r} className="flex items-center gap-6 h-8.5 border-b border-line" style={{ opacity: 1 - r / 12 }}>
            {[24, 120, 180, 90, 150].map((w, c) => <span key={c} className="h-2 rounded-full bg-line-strong/70" style={{ width: w * (0.65 + ((r * 7 + c * 5) % 6) / 14) }} />)}
          </div>
        ))}
      </div>
      <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-2 h-9 px-4 rounded-full border border-line-strong bg-card shadow-pop"><span className="w-2 h-2 rounded-full bg-ink" />Ejecutando… <Clock from={from} /></span>
    </div>
  )
}

function Results({ run, result, name, review, profiles, onMore, onView, onDatabase, onLine }: { profiles: SqlProfile[]; onMore?: (rows: number) => void; review: SaveContext; run: Run; result: QueryResult; name: string; onView: (v: Run['view']) => void; onDatabase: (d: string) => void; onLine: (n: number) => void }): JSX.Element {
  const set = run.view === 'messages' ? null : result.sets[run.view]
  const [compare, setCompare] = useState(false)
  const friendly = result.ok ? null : friendlyError(result.error, connectionProblem(result))
  const detail = result.error ?? 'No se pudo ejecutar.'
  // Si no es un problema conocido, el título es el mensaje del servidor: es lo que hay que leer.
  const err = friendly && (friendly.title === 'Algo falló' ? { title: detail, more: '' } : { title: friendly.title, more: detail })
  const out = result.ok ? outcome(result, run.text, run.readOnly) : null
  const lead = (
    <div role="tablist" aria-label="Resultados" className="flex items-center gap-1.5 min-w-0 mr-1.5 overflow-x-auto [scrollbar-width:none]">
      {[...result.sets.map((_, i) => i), 'messages' as const].map((v) => {
        const on = run.view === v, set = v === 'messages' ? null : result.sets[v]!, I = set ? Table : ChatText
        return (
          <button key={v} type="button" role="tab" aria-selected={on} title={set ? set.columns.slice(0, 8).join(', ') : undefined} onClick={() => onView(v)}
            className={cx('flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12.5px] shrink-0 transition-colors', on ? 'bg-accent-soft border-transparent text-accent font-semibold' : 'border-line text-ink-2 font-medium hover:bg-hover hover:text-ink')}>
            <I size={14} weight={on ? 'fill' : 'regular'} className="shrink-0" />
            {!set ? 'Mensajes' : result.sets.length > 1 ? `Resultado ${Number(v) + 1}` : 'Resultado'}
            {set && <span className={cx('px-1.5 rounded-full text-[11px] leading-[17px] font-medium tabular-nums', on ? 'bg-ink text-card' : 'bg-well text-ink-3')}>{plural(set.rows.length, 'fila', 'filas')}</span>}
          </button>
        )
      })}
    </div>
  )
  const plain = result.ok && !out?.short
  const tail = plain
    ? <Times result={result} stats={run.stats ?? null} at={run.endedAt ? clock(run.endedAt) : undefined} />
    : <span className="shrink-0"><Chip tone={out?.short ? (out.tone === 'ok' ? 'green' : 'amber') : result.cancelled ? 'neutral' : 'red'} dot={!result.cancelled}>{out?.short ? `${out.short} · ${ms(result.ms)}` : result.cancelled ? 'Cancelada' : 'Con error'}</Chip></span>
  if (set) return (
    <div className="fade h-full">
      <Grid key={String(run.view)} set={set} name={name} runId={run.id} edit={run.edit} review={review} lead={lead}
        more={onMore && ROWS.filter((n) => n > run.max).map((n) => ({ label: `Traer ${rowsLabel(n).toLowerCase()}`, onClick: () => onMore(n) }))}
        tail={<><IconButton icon={GitDiff} label="Comparar con otra base" disabled={writes(run.text)} onClick={() => setCompare(true)} />{tail}</>} />
      {compare && <Compare open onClose={() => setCompare(false)} profiles={profiles} from={{ id: run.from.profileId, database: usedDatabase(run.text) ?? run.from.database }} sql={run.text} view={Number(run.view)} set={set} keys={run.edit?.target?.keyMode === 'pk' ? run.edit.target.pk.map((k) => set.columns.find((c) => c.toLowerCase() === k.toLowerCase()) ?? k) : []} />}
    </div>
  )
  return (
    <div className="fade h-full flex flex-col min-h-0 gap-2.5">
      <div className="flex items-center gap-1.5">{lead}<span className="flex-1" />{tail}</div>
      <div className="flex-1 min-h-0 overflow-y-auto selectable">
        {out && (
          <div role="status" className="rise flex gap-3 px-1.5 py-2.5">
            <span className={cx('grid place-items-center w-9 h-9 rounded-full shrink-0', out.tone === 'ok' ? 'bg-green-soft text-green' : 'bg-amber-soft text-amber')}>{out.tone === 'ok' ? <CheckCircle size={20} weight="fill" /> : <WarningCircle size={20} weight="fill" />}</span>
            <div className="min-w-0">
              <p className="text-[15px] font-semibold leading-[1.35]">{out.title}</p>
              {out.detail && <p className="mt-0.5 text-ink-2">{out.detail}</p>}
              <p className="mt-1 text-[12px] text-ink-3 tabular-nums">{[run.where, run.endedAt && clock(run.endedAt), ms(result.ms)].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
        )}
        {err && !result.cancelled && (
          <div role="alert" className="rise flex gap-3 px-1.5 py-2.5">
            <span className="grid place-items-center w-9 h-9 rounded-full shrink-0 bg-red-soft text-red"><WarningCircle size={20} weight="fill" /></span>
            <div className="min-w-0">
              <p className="text-[15px] font-semibold leading-[1.35] whitespace-pre-wrap break-words">{err.title}</p>
              {err.more && <p className="mt-1 text-ink-2 whitespace-pre-wrap break-words">{err.more}</p>}
              <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
                {typeof result.line === 'number' && <Button icon={CursorText} onClick={() => onLine(result.line!)}>Ir a la línea {result.line}</Button>}
                <Button variant="ghost" icon={Copy} onClick={() => { navigator.clipboard.writeText(detail).then(() => toast('Error copiado'), toastError) }}>Copiar el error</Button>
              </div>
              {run.locate && (
                <div className="mt-3 flex items-center gap-1.5 flex-wrap"><span className="text-ink-2">Ese objeto está en otra base. Ejecutar en:</span>
                  {run.locate.slice(0, 6).map((d) => <Button key={d} className="h-7!" onClick={() => onDatabase(d)}>{d}</Button>)}
                </div>
              )}
            </div>
          </div>
        )}
        {result.messages.length > 0 && <pre className="mt-1 ml-[23px] pl-[25px] border-l border-line font-mono text-[12px] leading-[1.8] whitespace-pre-wrap break-words text-ink-2">{result.messages.map(messageText).join('\n')}</pre>}
      </div>
    </div>
  )
}
