import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowsClockwise, ArrowsInLineVertical, CaretRight, Code, Copy, Database, Eye, FunctionIcon, GearFine, HardDrives, Key, Lightning, LinkSimple, ListBullets, Play, Plus, Star, Table, type Icon,
} from '@phosphor-icons/react'
import type { SqlProfile } from '../../../src/plugins/connections/sql'
import { createToAlter, execScript, fullName, OBJECT_GROUPS, parseChildren, parseObjects, quoteName, selectTopScript, tableScript, type SqlColumn, type SqlObject } from '../../../src/plugins/sql-runner/sql-meta'
import { favoritesFor, isFavorite, recentFor, recordRecent, sameObject, toggleFavorite, useObjectPrefs, type ObjectRef } from '../../../src/plugins/sql-runner/object-prefs'
import type { QueryResult } from '../../../src/plugins/sql-runner/types'
import { call, errText } from '../../lib/ipc'
import { cx, IconButton, SearchInput } from '../../ui'
import { ContextMenu, type MenuAction } from '../../ui/popover'
import { ConnDot, profileColor } from './ConnColor'
import { toast, toastError } from '../../ui/toast'

const ICON: Record<string, Icon> = { tables: Table, views: Eye, procs: GearFine, functions: FunctionIcon, triggers: Lightning, synonyms: LinkSimple }
const SYSTEM = new Set(['master', 'model', 'msdb', 'tempdb'])
const MAX = 150
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
const firstLine = (s?: string): string => (s ?? '').split('\n')[0] ?? ''

export interface Script { title: string; sql: string; run: boolean; database: string }
interface Loaded { objects: SqlObject[]; error?: string }
interface Tree { open: string[]; data: Record<string, Loaded>; cols: Record<string, SqlColumn[] | string>; current: string | null }
/** Lo abierto y lo leído de cada servidor: ocultar el panel o cambiar de pestaña no lo pierde. */
const memory = new Map<string, Tree>()

/**
 * El servidor como árbol: bases → tipos de objeto → objetos → columnas. La base en uso queda marcada y su
 * nombre fijo arriba al bajar. Clic en una tabla: primeras 100 filas; en el resto: su código.
 */
export function Explorer({ profile, database: wanted, databases, onUse, onOpen, onReload }: {
  profile: SqlProfile; database: string; databases: string[]; onUse: (db: string) => void; onOpen: (s: Script) => void; onReload: () => void
}): JSX.Element {
  const key = `${profile.id}|${profile.server}|${profile.user}`
  const [tree, setTree] = useState<Tree>(() => memory.get(key) ?? { open: [], data: {}, cols: {}, current: null })
  const [q, setQ] = useState('')
  // Con las mayúsculas del servidor: 'WGDB' escrito a mano y 'wgdb' son la misma.
  const database = databases.find((d) => same(d, wanted)) ?? wanted
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuAction | null)[] } | null>(null)
  const here = useRef<HTMLDivElement>(null)
  const busy = useRef(new Set<string>())
  useEffect(() => { memory.set(key, tree) }, [key, tree])

  const list = useMemo(() => {
    const all = databases.some((d) => same(d, database)) ? databases : [database, ...databases]
    return { own: all.filter((d) => !SYSTEM.has(d.toLowerCase()) || same(d, database)), system: all.filter((d) => SYSTEM.has(d.toLowerCase()) && !same(d, database)) }
  }, [databases, database])

  const isOpen = (k: string): boolean => tree.open.includes(k)
  const toggle = (k: string): void => setTree((s) => ({ ...s, open: s.open.includes(k) ? s.open.filter((x) => x !== k) : [...s.open, k] }))

  // Al cambiar de base, la nueva se abre sola y queda a la vista.
  useEffect(() => {
    setTree((s) => (s.current === database ? s : { ...s, current: database, open: [...new Set([...s.open, `db:${database}`, `g:${database}:tables`])] }))
    const t = setTimeout(() => here.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60)
    return () => clearTimeout(t)
  }, [database])

  const meta = useCallback((db: string, kind: string, objectId?: number) => call<QueryResult>('sql:meta', { profileId: profile.id, database: db, kind, objectId }), [profile.id])
  // Cada base se lee recién al abrirla.
  useEffect(() => {
    for (const k of tree.open) {
      const db = k.startsWith('db:') ? k.slice(3) : null
      if (db === null || tree.data[db] || busy.current.has(db)) continue
      busy.current.add(db)
      const put = (v: Loaded): void => { busy.current.delete(db); setTree((s) => ({ ...s, data: { ...s.data, [db]: v } })) }
      meta(db, 'objects').then((r) => put(r.ok ? { objects: parseObjects(r) } : { objects: [], error: firstLine(r.error) || 'No se pudo leer la base' }), (e) => put({ objects: [], error: errText(e) }))
    }
  }, [tree.open, tree.data, meta])

  const columnsOf = async (db: string, o: SqlObject): Promise<SqlColumn[]> => {
    const r = await meta(db, 'children', o.id)
    if (!r.ok) throw new Error(firstLine(r.error) || 'No se pudieron leer las columnas')
    return parseChildren(r).columns
  }
  const toggleColumns = (db: string, o: SqlObject): void => {
    const k = `c:${db}:${o.id}`
    toggle(k)
    if (isOpen(k) || Array.isArray(tree.cols[k])) return
    const put = (v: SqlColumn[] | string): void => setTree((s) => ({ ...s, cols: { ...s.cols, [k]: v } }))
    put('Leyendo…')
    columnsOf(db, o).then(put, (e) => put(errText(e)))
  }
  const reload = (db?: string): void => {
    setTree((s) => (db === undefined ? { ...s, data: {}, cols: {}, open: s.open.filter((k) => !k.startsWith('c:')) } : {
      ...s, open: s.open.filter((k) => !k.startsWith(`c:${db}:`)),
      data: Object.fromEntries(Object.entries(s.data).filter(([d]) => d !== db)), cols: Object.fromEntries(Object.entries(s.cols).filter(([k]) => !k.startsWith(`c:${db}:`))),
    }))
    if (db === undefined) onReload()
  }

  // Favoritas y recientes de esta base (se guardan en esta computadora).
  useObjectPrefs()
  const refOf = (db: string, o: SqlObject): Omit<ObjectRef, 'at'> => ({ profileId: profile.id, db, schema: o.schema, name: o.name, type: o.type })
  const favs = favoritesFor(profile.id, database), recent = recentFor(profile.id, database, 40).filter((r) => !favs.some((f) => sameObject(f, r))).slice(0, 5)
  const openRef = async (r: ObjectRef): Promise<void> => {
    try {
      let all = tree.data[database]?.objects
      if (!all?.length) { const m = await meta(database, 'objects'); if (!m.ok) throw new Error(firstLine(m.error)); all = parseObjects(m) }
      const o = all.find((x) => same(x.schema, r.schema) && same(x.name, r.name))
      if (!o) toast(`${r.name} ya no está en esta base`, 'info'); else if (isTable(o)) top(database, o); else await code(database, o)
    } catch (e) { toastError(e) }
  }
  const isTable = (o: SqlObject): boolean => o.type === 'U' || o.type === 'V'
  const top = (db: string, o: SqlObject): void => { recordRecent(refOf(db, o)); onOpen({ title: o.name, sql: selectTopScript(o), run: true, database: db }) }
  const code = async (db: string, o: SqlObject): Promise<void> => {
    recordRecent(refOf(db, o))
    let sql = `-- ${fullName(o)}: no se pudo leer el código. Puede estar cifrado o faltarte permiso.\n`
    try {
      const r = await meta(db, 'definition', o.id)
      const [def, syn] = (r.ok && r.sets[0]?.rows[0]) || []
      if (o.type === 'SN' && syn) sql = `CREATE SYNONYM ${fullName(o)} FOR ${syn}\n`
      else if (def) sql = createToAlter(def)
    } catch { /* queda el aviso */ }
    onOpen({ title: o.name, sql, run: false, database: db })
  }
  const withColumns = (db: string, o: SqlObject, make: (c: SqlColumn[]) => string): void => { columnsOf(db, o).then((c) => onOpen({ title: o.name, sql: make(c), run: false, database: db }), toastError) }
  const execTemplate = (db: string, o: SqlObject): void => {
    meta(db, 'children', o.id).then((r) => { if (!r.ok) throw new Error(firstLine(r.error)); onOpen({ title: o.name, sql: execScript(o, parseChildren(r).params), run: false, database: db }) }).catch(toastError)
  }
  const copy = (text: string): void => { navigator.clipboard.writeText(text).then(() => toast('Nombre copiado'), toastError) }
  const show = (e: React.MouseEvent, items: (MenuAction | null)[]): void => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items }) }
  const objectMenu = (db: string, o: SqlObject): (MenuAction | null)[] => [
    ...(isTable(o) ? [
      { label: 'Ver las primeras 100 filas', icon: Play, onClick: () => top(db, o) },
      { label: 'SELECT con sus columnas', icon: ListBullets, onClick: () => withColumns(db, o, (c) => `SELECT TOP (100)\n${c.map((x) => `    ${quoteName(x.name)}`).join(',\n')}\nFROM ${fullName(o)}\n`) },
    ] : []),
    ...(o.type === 'U' ? [{ label: 'Ver el CREATE TABLE', icon: Code, onClick: () => withColumns(db, o, (c) => tableScript(o, c)) }] : [{ label: 'Ver el código', icon: Code, onClick: () => void code(db, o) }]),
    ...(['P', 'FN', 'IF', 'TF'].includes(o.type) ? [{ label: 'Preparar para ejecutar', icon: Play, onClick: () => execTemplate(db, o) }] : []),
    null, { label: isFavorite(refOf(db, o)) ? 'Quitar de favoritas' : 'Agregar a favoritas', icon: Star, onClick: () => { toggleFavorite(refOf(db, o)) } },
    { label: 'Copiar el nombre', icon: Copy, onClick: () => copy(`${o.schema}.${o.name}`) },
  ]
  const baseMenu = (db: string): (MenuAction | null)[] => [
    { label: 'Usar esta base', icon: Database, disabled: same(db, database), onClick: () => onUse(db) },
    { label: 'Nueva consulta en esta base', icon: Plus, onClick: () => onOpen({ title: '', sql: '', run: false, database: db }) },
    null, { label: 'Volver a leer', icon: ArrowsClockwise, onClick: () => reload(db) }, { label: 'Copiar el nombre', icon: Copy, onClick: () => copy(db) },
  ]

  const t = q.trim().toLowerCase()
  const groupsOf = (db: string): { id: string; label: string; items: SqlObject[] }[] =>
    OBJECT_GROUPS.map((g) => ({ ...g, items: (tree.data[db]?.objects ?? []).filter((o) => g.types.includes(o.type) && (!t || `${o.schema}.${o.name}`.toLowerCase().includes(t))) })).filter((g) => g.items.length)
  const caret = (on: boolean): JSX.Element => <CaretRight size={10} weight="bold" className={cx('text-ink-3 shrink-0 transition-transform duration-200', on && 'rotate-90')} />

  const star = (r: Omit<ObjectRef, 'at'>): JSX.Element => {
    const on = isFavorite(r), label = on ? `Quitar ${r.name} de favoritas` : `Agregar ${r.name} a favoritas`
    return <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={() => { toggleFavorite(r) }} className={cx('grid place-items-center w-6 h-full shrink-0 hover:text-ink', on ? 'text-accent' : 'row-actions text-ink-3')}><Star size={12} weight={on ? 'fill' : 'regular'} /></button>
  }
  const quick = (title: string, list: ObjectRef[]): JSX.Element | null => (!list.length ? null : (
    <section aria-label={title} className="mb-2">
      <p className="px-1.5 pb-0.5 text-[11.5px] font-medium text-ink-3">{title}</p>
      {list.map((r) => {
        const I = ICON[OBJECT_GROUPS.find((g) => g.types.includes(r.type))?.id ?? 'tables'] ?? Table
        return (
          <div key={`${r.schema}.${r.name}`} className="hover-row flex items-center h-7 pl-1.5 rounded-md text-[12.5px] text-ink-2 hover:bg-hover hover:text-ink">
            <button type="button" title={`${r.schema}.${r.name}`} onClick={() => void openRef(r)} className="flex-1 min-w-0 h-full flex items-center gap-2 text-left"><I size={13} className="text-accent shrink-0" /><span className="truncate">{r.schema === 'dbo' ? '' : `${r.schema}.`}{r.name}</span></button>
            {star(r)}
          </div>
        )
      })}
    </section>
  ))

  const base = (db: string): JSX.Element | null => {
    const current = same(db, database), loaded = tree.data[db], groups = groupsOf(db)
    if (t && !groups.length && !db.toLowerCase().includes(t)) return null
    const on = t ? groups.length > 0 : isOpen(`db:${db}`)
    return (
      <div key={db || '·'} className={cx(current && on && 'mb-1')}>
        <div ref={current ? here : undefined} onContextMenu={(e) => show(e, baseMenu(db))} className="hover-row sticky top-0 z-[2] bg-card">
          <div className={cx('flex items-center h-8 pr-1 rounded-lg transition-colors', current ? 'bg-accent-soft' : 'hover:bg-hover')}>
            <button type="button" aria-expanded={on} aria-current={current || undefined} onClick={() => toggle(`db:${db}`)} title={current ? `${db}: la base en uso` : db} className="flex-1 min-w-0 h-full flex items-center gap-1.5 pl-1.5 text-left">
              {caret(on)}<Database size={15} weight={current ? 'fill' : 'regular'} className={cx('shrink-0', current ? 'text-accent' : 'text-ink-3')} />
              <span className={cx('truncate', current ? 'font-semibold' : 'text-ink-2')}>{db || 'Base por defecto'}</span>
            </button>
            {current ? <span className="px-1.5 text-[11px] font-medium text-accent shrink-0">En uso</span>
              : <button type="button" onClick={() => onUse(db)} aria-label={`Usar ${db}`} className="row-actions h-6 px-2 rounded-md text-[11.5px] font-medium text-accent hover:bg-accent-soft shrink-0">Usar</button>}
          </div>
        </div>
        {on && (
          <div className="fade ml-[11px] pl-1.5 border-l border-line">
            {!loaded && <p className="px-1.5 py-1.5 text-[12px] text-ink-3">Leyendo la base…</p>}
            {loaded?.error && <p className="px-1.5 py-1.5 text-[12px] text-red break-words">{loaded.error}</p>}
            {loaded && !loaded.error && !groups.length && <p className="px-1.5 py-1.5 text-[12px] text-ink-3">Sin objetos.</p>}
            {groups.map((g) => {
              const k = `g:${db}:${g.id}`, gOn = !!t || isOpen(k), I = ICON[g.id] ?? Table
              return (
                <div key={g.id}>
                  <button type="button" aria-expanded={gOn} onClick={() => toggle(k)} className="w-full flex items-center gap-1.5 h-7 px-1.5 rounded-md font-medium text-ink-2 hover:bg-hover">
                    {caret(gOn)}<I size={13} className="text-accent shrink-0" /><span className="flex-1 text-left truncate">{g.label}</span>
                    <span className="text-[11.5px] font-normal text-ink-3 tabular-nums">{g.items.length.toLocaleString('es-AR')}</span>
                  </button>
                  {gOn && g.items.slice(0, MAX).map((o) => {
                    const ck = `c:${db}:${o.id}`, cOn = isTable(o) && isOpen(ck), cols = tree.cols[ck]
                    const name = `${o.schema === 'dbo' ? '' : `${o.schema}.`}${o.name}`
                    return (
                      <div key={o.id}>
                        <div className="hover-row flex items-center h-7 pl-3 rounded-md text-[12.5px] text-ink-2 hover:bg-hover hover:text-ink" onContextMenu={(e) => show(e, objectMenu(db, o))}>
                          {isTable(o) ? <button type="button" aria-expanded={cOn} aria-label={`Columnas de ${name}`} onClick={() => toggleColumns(db, o)} className="grid place-items-center w-5 h-full shrink-0">{caret(cOn)}</button> : <span className="w-5 shrink-0" />}
                          <button type="button" onClick={() => { if (isTable(o)) top(db, o); else void code(db, o) }} title={`${o.schema}.${o.name}${o.rows !== null ? ` · ${o.rows.toLocaleString('es-AR')} filas` : ''}\nClic derecho: más opciones`} className="flex-1 min-w-0 h-full pr-1.5 text-left truncate">{name}</button>
                          {star(refOf(db, o))}
                        </div>
                        {cOn && (
                          <div className="fade ml-[21px] pl-2 border-l border-line">
                            {!Array.isArray(cols) ? <p className="py-1 text-[11.5px] text-ink-3 break-words">{cols ?? 'Leyendo…'}</p> : cols.map((c) => (
                              <p key={c.name} title={`${c.name} ${c.type}${c.nullable ? ' · acepta NULL' : ''}${c.identity ? ' · identidad' : ''}`} className="flex items-center gap-1.5 h-6 pr-1.5 text-[12px] text-ink-2 selectable">
                                {c.pk && <Key size={11} weight="fill" className="text-accent shrink-0" aria-label="Clave primaria" />}
                                <span className="flex-1 truncate">{c.name}</span><span className="max-w-[45%] truncate font-mono text-[10.5px] text-ink-3">{c.type}</span>
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {gOn && g.items.length > MAX && <p className="pl-8 py-1 text-[11.5px] text-ink-3">{(g.items.length - MAX).toLocaleString('es-AR')} más. Buscá por nombre para verlos.</p>}
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }
  const shown = [...list.own, ...(t || isOpen('system') ? list.system : [])].map((d) => ({ d, el: base(d) }))
  const own = shown.filter((x) => list.own.includes(x.d)).map((x) => x.el), system = shown.filter((x) => list.system.includes(x.d)).map((x) => x.el)
  const none = shown.every((x) => !x.el)

  return (
    <div className="h-full flex flex-col gap-2">
      <div className="flex items-center gap-1 pl-1">
        <HardDrives size={15} className="text-accent shrink-0" />
        <ConnDot color={profileColor(profile)} />
        <span className="flex-1 min-w-0 truncate font-semibold" title={profile.server}>{profile.name}</span>
        <IconButton icon={ArrowsInLineVertical} label="Colapsar todo" disabled={!tree.open.length} onClick={() => setTree((s) => ({ ...s, open: [] }))} />
        <IconButton icon={ArrowsClockwise} label="Volver a leer el servidor" onClick={() => reload()} />
      </div>
      <SearchInput value={q} onChange={setQ} placeholder="Buscar tablas, vistas, bases…" />
      <div className="flex-1 min-h-0 overflow-y-auto -mr-1.5 pr-1.5">
        {!t && quick('Favoritas', favs)}
        {!t && quick('Recientes', recent)}
        {own}
        {list.system.length > 0 && !t && (
          <button type="button" aria-expanded={isOpen('system')} onClick={() => toggle('system')} className="w-full flex items-center gap-1.5 h-8 px-1.5 rounded-lg text-ink-3 hover:bg-hover">
            {caret(isOpen('system'))}<span className="flex-1 text-left">Bases del sistema</span><span className="text-[11.5px] tabular-nums">{list.system.length}</span>
          </button>
        )}
        {system}
        {t && none && <p className="px-1.5 py-3 text-ink-3">Nada coincide en las bases abiertas.</p>}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}
