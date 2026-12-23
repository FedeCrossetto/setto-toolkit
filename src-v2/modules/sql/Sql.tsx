import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ClockCounterClockwise, Database, DotsThree, MagicWand, PencilSimple, Play, Plus, SidebarSimple, Star, Stop, Trash, WarningCircle, X, ArrowUUpLeft, CheckCircle } from '@phosphor-icons/react'
import type { SqlProfile } from '../../../src/plugins/connections/sql'
import { formatSql } from '../../../src/plugins/sql-runner/format-sql'
import { buildSqlSchema, connectionProblem, friendlyError, missingObject, type SqlSchemaTree } from '../../../src/plugins/sql-runner/sql-meta'
import { usedDatabase } from '../../../src/plugins/sql-runner/edit-script'
import { messageText, outcome } from '../../../src/plugins/sql-runner/outcome'
import { findRisks, tabTitle } from '../../../src/plugins/sql-runner/sql-text'
import { applyParams, findParams } from '../../../src/plugins/sql-runner/sql-tools'
import type { QueryFavorite, QueryHistoryEntry, QueryResult, QueryTab, QueryTabsState } from '../../../src/plugins/sql-runner/types'
import { call, errText } from '../../lib/ipc'
import { play } from '../../lib/sound'
import { ago, clock, ms, plural } from '../../lib/format'
import { useActive } from '../../lib/hooks'
import { clearIntent, useNav } from '../../lib/nav'
import { at, Button, Chip, cx, Empty, Field, IconButton, PageHeader, SearchInput, Switch, type Tone } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { Menu, Select } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { CodeEditor, type EditorHandle } from './CodeEditor'
import { ConnectionEditor } from './Connection'
import { Explorer } from './Explorer'
import { Grid } from './Grid'

interface Run { id: string; running: boolean; startedAt: number; result: QueryResult | null; view: number | 'messages'; sql: string; locate?: string[]; text: string; readOnly: boolean; where: string; endedAt?: number }

const envTone = (tag: string): Tone => (/prod|cliente|live/i.test(tag) ? 'red' : 'neutral')
const fresh = (n: number, profileId: string | null): QueryTab => ({ id: crypto.randomUUID(), title: `Consulta ${n}`, sql: '', profileId, database: '', readOnly: true, updatedAt: Date.now() })
const PANEL_KEY = 'setto2:sql-explorer'
const SPLIT_KEY = 'setto2:sql-split'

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
  const [history, setHistory] = useState(false)
  const [conn, setConn] = useState<{ profile: SqlProfile | null; problem?: string } | null>(null)
  const [params, setParams] = useState<{ names: string[]; values: Record<string, string>; resolve: (v: Record<string, string> | null) => void } | null>(null)
  const editor = useRef<EditorHandle | null>(null)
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
  const profile = profiles?.find((p) => p.id === tab?.profileId) ?? (tab?.profileId ? null : profiles?.[0]) ?? null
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
  const close = (id: string): void => {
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
  useEffect(() => {
    setDatabases([])
    if (!pid) return
    let alive = true
    call<QueryResult>('sql:meta', { profileId: pid, kind: 'databases' }).then((r) => { if (alive && r.ok) setDatabases((r.sets[0]?.rows ?? []).map((x) => x[0] ?? '').filter(Boolean)) }, () => undefined)
    return () => { alive = false }
  }, [pid])
  useEffect(() => {
    setSchema({})
    if (!pid) return
    let alive = true
    call<QueryResult>('sql:meta', { profileId: pid, database, kind: 'completion' }).then((r) => { if (alive && r.ok) setSchema(buildSqlSchema(r.sets[0]?.rows ?? [])) }, () => undefined)
    return () => { alive = false }
  }, [pid, database])

  // ── Ejecutar: lo seleccionado o, si no hay selección, todo ──
  const execute = async (): Promise<void> => {
    if (!tab || run?.running) return
    if (!profile) { setConn({ profile: null }); return }
    const sel = editor.current?.selection()
    const partial = !!sel?.text.trim()
    let text = partial ? sel!.text : tab.sql
    if (!text.trim()) return
    const names = findParams(text)
    if (names.length) {
      const vals = await new Promise<Record<string, string> | null>((resolve) => setParams({ names, values: Object.fromEntries(names.map((n) => [n, tab.params?.[n] ?? ''])), resolve }))
      setParams(null)
      if (!vals) return
      patch(tab.id, { params: { ...tab.params, ...vals } })
      text = applyParams(text, vals)
    }
    const where = [profile.name, database].filter(Boolean).join(' · ')
    if (!tab.readOnly) {
      const risks = findRisks(text)
      if (risks.length && !await confirm({ title: `¿Ejecutar ${risks.map((r) => r.label).join(' y ')}?`, message: `Los cambios se aplican de verdad en ${where}.`, confirmLabel: 'Ejecutar', danger: true })) return
    }
    const id = crypto.randomUUID()
    const startedAt = Date.now()
    setRuns((r) => ({ ...r, [tab.id]: { id, running: true, startedAt, result: null, view: 0, sql: tab.sql, text, readOnly: tab.readOnly, where: usedDatabase(text) || database } }))
    let res: QueryResult
    try { res = await call<QueryResult>('sql:query', { runId: id, profileId: profile.id, database: tab.database, sql: text, readOnly: tab.readOnly }) }
    catch (e) { res = { ok: false, error: errText(e), sets: [], messages: [], ms: Date.now() - startedAt } }
    if (partial && typeof res.line === 'number') res.line += sel!.line - 1
    setRuns((r) => (r[tab.id]?.id === id ? { ...r, [tab.id]: { ...r[tab.id]!, running: false, result: res, endedAt: Date.now(), view: res.ok && res.sets.length ? 0 : 'messages' } } : r))
    // Las que tardan avisan al terminar: seguro ya estabas mirando otra cosa.
    if (Date.now() - startedAt > 3000) play(res.ok ? 'done' : 'error')
    const problem = connectionProblem(res)
    if (problem) { const f = friendlyError(res.error, problem); setConn({ profile, problem: `${f.title}. ${f.hint}` }) }
    const missing = missingObject(res)
    if (missing && !usedDatabase(text)) {
      call<QueryResult>('sql:meta', { profileId: profile.id, database: tab.database, kind: 'locate', table: missing }).then((m) => {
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

  const openScript = (s: { title: string; sql: string; run: boolean }): void => {
    const id = crypto.randomUUID()
    if (s.run) autorun.current = id
    add({ id, title: s.title, named: true, sql: s.sql })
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
  const dbOptions = useMemo(() => [
    { id: '', label: profile?.database || 'Base de la conexión' },
    ...[...new Set([...databases, ...(tab?.database ? [tab.database] : [])])].filter((d) => d !== profile?.database).map((d) => ({ id: d, label: d })),
  ], [databases, profile?.database, tab?.database])

  if (!st || !tab || !profiles) return <div className="p-5"><PageHeader title="Consultas SQL" subtitle="Cargando…" /></div>
  const errorLine = result && !result.ok && typeof result.line === 'number' && run?.sql === tab.sql ? result.line : null

  return (
    <div className="h-full flex flex-col gap-3 p-5">
      <PageHeader title="Consultas SQL" subtitle={profile ? [profile.server, database].filter(Boolean).join(' · ') : 'Elegí una conexión para empezar.'}>
        <label className="flex items-center gap-2 mr-1 text-ink-2" title="Con lectura activada, lo que ejecutes se deshace al terminar: no cambia nada en la base.">
          {tab.readOnly ? 'Solo lectura' : <span className="text-amber font-medium">Aplica cambios</span>}
          <Switch label="Solo lectura" on={tab.readOnly} onChange={(readOnly) => patch(tab.id, { readOnly })} />
        </label>
        <Select label="Conexión" icon={Database} placeholder="Elegí una conexión" value={profile?.id ?? null} className="max-w-64"
          options={profiles.map((p) => ({ id: p.id, label: p.name, hint: [p.server, p.database].filter(Boolean).join(' · '), badge: p.tag ? <Chip tone={envTone(p.tag)}>{p.tag}</Chip> : undefined }))}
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
          : <Button variant="primary" icon={Play} title="F5 · con texto seleccionado ejecuta sólo eso" disabled={!tab.sql.trim()} onClick={() => void execute()}>Ejecutar</Button>}
      </PageHeader>

      <div className="flex-1 min-h-0 flex gap-3">
        {panel && profile && (
          <aside aria-label="Objetos de la base" className="rise card p-2.5 w-[248px] shrink-0" style={at(2)}>
            <Explorer key={`${profile.id}|${database}`} profileId={profile.id} database={database} onOpen={openScript} />
          </aside>
        )}
        <div ref={body} className="flex-1 min-w-0 flex flex-col">
          <section className="rise card flex flex-col min-h-0" style={{ ...at(3), flexBasis: `${split}%`, flexShrink: 0, flexGrow: 0 }}>
            <div className="flex items-center gap-1 h-11 pl-2 pr-2 border-b border-line shrink-0">
              <IconButton icon={SidebarSimple} label={panel ? 'Ocultar los objetos' : 'Mostrar los objetos'} onClick={() => { setPanel(!panel); localStorage.setItem(PANEL_KEY, panel ? '0' : '1') }} />
              <div role="tablist" aria-label="Consultas abiertas" className="flex items-center gap-1 min-w-0 overflow-x-auto [scrollbar-width:none]">
                {st.tabs.map((t) => <QueryTabButton key={t.id} tab={t} on={t.id === tab.id} running={!!runs[t.id]?.running}
                  onPick={() => update((s) => ({ ...s, activeId: t.id }))} onClose={() => close(t.id)} onRename={(title) => patch(t.id, { title, named: true })} />)}
              </div>
              <IconButton icon={Plus} label="Nueva consulta" onClick={() => add()} />
              <span className="flex-1" />
              <IconButton icon={Star} on={isFav} label={isFav ? 'Quitar de favoritas' : 'Guardar en favoritas'} disabled={!tab.sql.trim()} onClick={toggleFav} />
              <IconButton icon={ClockCounterClockwise} label="Historial y favoritas" onClick={() => setHistory(true)} />
              <Menu trigger={(p) => <button type="button" aria-label="Más opciones de la consulta" className="btn btn-ghost btn-icon" {...p}><DotsThree size={16} weight="bold" /></button>} items={[
                { label: 'Ordenar el SQL', icon: MagicWand, disabled: !tab.sql.trim(), onClick: () => patch(tab.id, { sql: formatSql(tab.sql) }) },
                { label: 'Reabrir la última cerrada', icon: ArrowUUpLeft, hint: 'Ctrl+Shift+T', disabled: !st.closed.length, onClick: reopen },
              ]} />
            </div>
            <div className="flex-1 min-h-0">
              <CodeEditor docKey={tab.id} value={tab.sql} onChange={(sql) => { if (latest.current?.tabs.find((t) => t.id === tab.id)?.sql !== sql) patch(tab.id, { sql }) }} schema={schema} error={errorLine} onRun={() => void exec.current()} handle={editor} />
            </div>
          </section>
          <div role="separator" aria-orientation="horizontal" aria-label="Cambiar el alto del editor" onPointerDown={drag} className="group h-3 shrink-0 grid place-items-center cursor-row-resize"><span className="w-9 h-1 rounded-full bg-line-strong opacity-0 group-hover:opacity-100 transition-opacity" /></div>
          <section className="rise card p-3 flex-1 min-h-0 flex flex-col" style={at(5)}>
            {!profiles.length ? (
              <Empty icon={Database} title="Todavía no hay conexiones" text="Agregá tu primer SQL Server para empezar a consultar."><Button variant="primary" icon={Plus} onClick={() => setConn({ profile: null })}>Nueva conexión</Button></Empty>
            ) : run?.running ? (
              <div className="fade h-full grid place-items-center text-ink-3"><span className="flex items-center gap-2.5"><span className="spin w-4 h-4 rounded-full border-2 border-line-strong border-t-ink" />Ejecutando… <Clock from={run.startedAt} /></span></div>
            ) : !result || !run ? (
              <Empty icon={Play} title="Los resultados aparecen acá" text="Escribí una consulta y presioná F5. Si seleccionás una parte, se ejecuta sólo eso." />
            ) : (
              <Results key={run.id} run={run} result={result} name={tab.title} onView={(view) => setRuns((r) => ({ ...r, [tab.id]: { ...run, view } }))}
                onDatabase={(d) => { patch(tab.id, { database: d }); setTimeout(() => void exec.current(), 0) }} />
            )}
          </section>
        </div>
      </div>

      <History open={history} onClose={() => setHistory(false)} favs={favs} onRemoveFav={(id) => saveFavs(favs.filter((f) => f.id !== id))} onPick={(q) => { add(q); setHistory(false) }} />
      <ConnectionEditor open={!!conn} profile={conn?.profile ?? null} problem={conn?.problem} onClose={() => setConn(null)} onDeleted={loadProfiles}
        onSaved={(p) => { loadProfiles(); if (!conn?.profile) patch(tab.id, { profileId: p.id, database: '' }) }} />
      <Params req={params} />
    </div>
  )
}

function Clock({ from }: { from: number }): JSX.Element {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 100); return () => clearInterval(t) }, [])
  return <span className="tabular-nums text-ink-3">{ms(Math.max(0, now - from))}</span>
}

function QueryTabButton({ tab, on, running, onPick, onClose, onRename }: { tab: QueryTab; on: boolean; running: boolean; onPick: () => void; onClose: () => void; onRename: (t: string) => void }): JSX.Element {
  const [name, setName] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (on) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [on])
  const done = (save: boolean): void => { if (save && name?.trim() && name.trim() !== tab.title) onRename(name.trim()); setName(null) }
  return (
    <div ref={ref} className={cx('hover-row flex items-center h-[30px] rounded-lg shrink-0 max-w-52 transition-colors', on ? 'bg-well text-ink' : 'text-ink-3 hover:text-ink')} onAuxClick={(e) => { if (e.button === 1) onClose() }}>
      {name !== null
        ? <input autoFocus value={name} aria-label="Nombre de la consulta" onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onBlur={() => done(true)} onKeyDown={(e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false) } }} className="w-36 px-2.5 bg-transparent outline-none text-[12.5px]" />
        : <button type="button" role="tab" aria-selected={on} title={`${tab.title} (doble clic para renombrar)`} onClick={onPick} onDoubleClick={() => setName(tab.title)} className="h-full pl-2.5 min-w-0 flex items-center gap-1.5 text-[12.5px] font-medium">
            {running && <span className="spin w-3 h-3 rounded-full border-[1.5px] border-line-strong border-t-ink shrink-0" />}<span className="truncate">{tab.title}</span>
          </button>}
      <button type="button" aria-label={`Cerrar ${tab.title}`} onClick={onClose} className={cx('grid place-items-center w-6 h-full shrink-0 text-ink-3 hover:text-ink', !on && 'row-actions')}><X size={11} /></button>
    </div>
  )
}

function Results({ run, result, name, onView, onDatabase }: { run: Run; result: QueryResult; name: string; onView: (v: Run['view']) => void; onDatabase: (d: string) => void }): JSX.Element {
  const set = run.view === 'messages' ? null : result.sets[run.view]
  const err = result.ok ? null : friendlyError(result.error, connectionProblem(result))
  const out = result.ok ? outcome(result, run.text, run.readOnly) : null
  return (
    <div className="fade h-full flex flex-col min-h-0 gap-2.5">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Resultados" className="inline-flex p-0.5 rounded-[9px] bg-well min-w-0 overflow-x-auto [scrollbar-width:none]">
          {[...result.sets.map((_, i) => i), 'messages' as const].map((v) => (
            <button key={v} type="button" role="tab" aria-selected={run.view === v} onClick={() => onView(v)}
              className={cx('h-7 px-3 rounded-[7px] text-[12.5px] font-medium shrink-0 transition-colors border', run.view === v ? 'bg-card border-line shadow-card text-ink' : 'border-transparent text-ink-3 hover:text-ink')}>
              {v === 'messages' ? 'Mensajes' : result.sets.length > 1 ? `Resultado ${v + 1}` : 'Resultado'}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <Chip tone={out?.short ? (out.tone === 'ok' ? 'green' : 'amber') : result.ok || result.cancelled ? 'neutral' : 'red'} dot={!!out?.short || (!result.ok && !result.cancelled)}>{result.ok ? (out?.short ? `${out.short} · ${ms(result.ms)}` : `Listo en ${ms(result.ms)}`) : result.cancelled ? 'Cancelada' : 'Con error'}</Chip>
      </div>
      <div className="flex-1 min-h-0">
        {set ? <Grid key={String(run.view)} set={set} name={name} /> : (
          <div className="h-full overflow-y-auto selectable">
            {out && (
              <div role="status" className={cx('rise rounded-[10px] px-3.5 py-3 mb-2.5', out.tone === 'ok' ? 'bg-green-soft' : 'bg-amber-soft')}>
                <p className={cx('flex items-center gap-2 text-[13.5px] font-semibold', out.tone === 'ok' ? 'text-green' : 'text-amber')}>{out.tone === 'ok' ? <CheckCircle size={18} weight="fill" className="shrink-0" /> : <WarningCircle size={18} weight="fill" className="shrink-0" />}{out.title}</p>
                {out.detail && <p className="mt-1 pl-[26px]">{out.detail}</p>}
                <p className="mt-1 pl-[26px] text-[12px] text-ink-2 tabular-nums">{[run.where, run.endedAt && clock(run.endedAt), ms(result.ms)].filter(Boolean).join(' · ')}</p>
              </div>
            )}
            {err && !result.cancelled && (
              <div className="rounded-[10px] bg-red-soft px-3.5 py-3 mb-2.5">
                <p className="flex items-center gap-2 font-medium text-red"><WarningCircle size={16} />{err.title}{typeof result.line === 'number' && <span className="font-normal">en la línea {result.line}</span>}</p>
                <p className="mt-1.5 font-mono text-[12px] whitespace-pre-wrap break-words">{result.error}</p>
                {run.locate && (
                  <div className="mt-3 flex items-center gap-2 flex-wrap"><span className="text-ink-2">Ese objeto está en otra base. Ejecutar en:</span>
                    {run.locate.slice(0, 6).map((d) => <Button key={d} className="h-7!" onClick={() => onDatabase(d)}>{d}</Button>)}
                  </div>
                )}
              </div>
            )}
            {result.messages.length > 0 && <pre className="font-mono text-[12px] leading-[1.7] whitespace-pre-wrap break-words px-1 text-ink-2">{result.messages.map(messageText).join('\n')}</pre>}
          </div>
        )}
      </div>
    </div>
  )
}

function Params({ req }: { req: { names: string[]; values: Record<string, string>; resolve: (v: Record<string, string> | null) => void } | null }): JSX.Element {
  const [last, setLast] = useState(req)
  const [vals, setVals] = useState<Record<string, string>>({})
  useEffect(() => { if (req) { setLast(req); setVals(req.values) } }, [req])
  const r = req ?? last
  return (
    <Modal open={!!req} onClose={() => req?.resolve(null)} title="Valores de la consulta" subtitle="Escribí NULL para dejar uno sin valor." width={400} onSubmit={() => req?.resolve(vals)}
      footer={<><Button onClick={() => req?.resolve(null)}>Cancelar</Button><Button variant="primary" type="submit" icon={Play}>Ejecutar</Button></>}>
      <div className="flex flex-col gap-3">{r?.names.map((n) => <Field key={n} label={`@${n}`}><input className="field font-mono" value={vals[n] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [n]: e.target.value }))} /></Field>)}</div>
    </Modal>
  )
}

function History({ open, onClose, favs, onRemoveFav, onPick }: { open: boolean; onClose: () => void; favs: QueryFavorite[]; onRemoveFav: (id: string) => void; onPick: (q: Partial<QueryTab>) => void }): JSX.Element {
  const [list, setList] = useState<QueryHistoryEntry[]>([])
  const [q, setQ] = useState('')
  useEffect(() => { if (open) { setQ(''); call<QueryHistoryEntry[]>('sql:history-get').then(setList, toastError) } }, [open])
  const hit = (s: string): boolean => s.toLowerCase().includes(q.trim().toLowerCase())
  const f = favs.filter((x) => hit(`${x.title} ${x.sql}`))
  const h = list.filter((x) => hit(`${x.sql} ${x.profileName} ${x.database}`)).slice(0, 100)
  const row = 'hover-row flex items-center gap-2.5 h-[46px] border-b border-line last:border-0'
  return (
    <Modal open={open} onClose={onClose} width={680} title="Historial y favoritas" subtitle={plural(list.length, 'consulta ejecutada', 'consultas ejecutadas')} footer={<Button onClick={onClose}>Cerrar</Button>}>
      <SearchInput value={q} onChange={setQ} placeholder="Buscar en las consultas…" />
      <div className="mt-3 h-[44vh] overflow-y-auto">
        {f.length > 0 && <p className="pb-1 text-[11.5px] text-ink-3">Favoritas</p>}
        {f.map((x) => (
          <div key={x.id} className={row}>
            <button type="button" className="flex-1 min-w-0 text-left" onClick={() => onPick({ title: x.title, sql: x.sql, profileId: x.profileId, database: x.database })}><span className="block truncate font-medium">{x.title}</span><span className="block truncate font-mono text-[11.5px] text-ink-3">{x.sql.replace(/\s+/g, ' ')}</span></button>
            <span className="row-actions"><IconButton icon={Trash} label="Quitar de favoritas" onClick={() => onRemoveFav(x.id)} /></span>
          </div>
        ))}
        {h.length > 0 && <p className="pt-3 pb-1 text-[11.5px] text-ink-3">Últimas ejecutadas</p>}
        {h.map((x) => (
          <button key={x.id} type="button" className={cx(row, 'w-full text-left hover:bg-hover')} onClick={() => onPick({ sql: x.sql, profileId: x.profileId, database: x.database })}>
            <span className="flex-1 min-w-0"><span className="block truncate font-mono text-[12px]">{x.sql.replace(/\s+/g, ' ')}</span><span className="block truncate text-[11.5px] text-ink-3">{[x.profileName, x.database, ago(x.at)].filter(Boolean).join(' · ')}</span></span>
            <Chip tone={x.ok ? 'neutral' : 'red'} dot={!x.ok}>{x.ok ? plural(x.rows, 'fila', 'filas') : 'Error'}</Chip>
          </button>
        ))}
        {!f.length && !h.length && <p className="py-12 text-center text-ink-3">{q ? 'Nada coincide.' : 'Todavía no ejecutaste consultas.'}</p>}
      </div>
    </Modal>
  )
}
