import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { CaretDown, CaretRight, ClockCounterClockwise, Copy, FolderOpen, FolderPlus, GitBranch, MagnifyingGlass, TerminalWindow, X } from '@phosphor-icons/react'
import type { LocalRepo, RepoContext, RepoFound, RepoHit, RepoMirror, RepoSummary } from '../../../src/plugins/repo-search/local-types'
import { useDebounced } from '../../lib/hooks'
import { call, errText } from '../../lib/ipc'
import { plural } from '../../lib/format'
import { clearIntent, go, useNav } from '../../lib/nav'
import { at, Button, Chip, cx, Empty, PageHeader, SearchInput } from '../../ui'
import { ContextMenu, Popover, type MenuAction } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { openPath } from '../editor/docs'
import { nearestLine, toRegex } from './match'

type Listing = { folders: string[]; repos: LocalRepo[] }
type Status = { busy: boolean; done: number; sum: RepoSummary | null; error: string }
const IDLE: Status = { busy: false, done: 0, sum: null, error: '' }
const RECENT_KEY = 'setto2:repos:recent', FILES_KEY = 'setto2:repos:files'
const MIN = 3, LINES = 6
const loadRecent = (): string[] => { try { const l: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [] } catch { return [] } }

/** Buscar un texto en el código de todos los repos bajados y abrirlo en el editor, en esa línea. */
export function Repos(): JSX.Element {
  const { intents } = useNav()
  const input = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<Listing | null>(null)
  const [q, setQ] = useState('')
  const [files, setFiles] = useState(() => localStorage.getItem(FILES_KEY) ?? '')
  const [opt, setOpt] = useState({ matchCase: false, wholeWord: false, useRegex: false })
  const [round, setRound] = useState(0)
  const [found, setFound] = useState<RepoFound[]>([])
  const [st, setSt] = useState<Status>(IDLE)
  const [only, setOnly] = useState<string | null>(null)
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set())
  const [recent, setRecent] = useState(loadRecent)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuAction | null)[] } | null>(null)
  const [folders, setFolders] = useState(false)
  const foldersBtn = useRef<HTMLButtonElement>(null)
  const [mirror, setMirror] = useState<RepoMirror | null>(null)
  const turn = useRef(0)
  const term = useDebounced(q.trim(), 500), glob = useDebounced(files.trim(), 500)

  useEffect(() => { call<Listing>('repos:list').then(setData, (e: unknown) => { setData({ folders: [], repos: [] }); toastError(e) }) }, [])
  useEffect(() => localStorage.setItem(FILES_KEY, files), [files])
  useEffect(() => window.api.on('repos:found', (...a: unknown[]) => {
    const f = a.find((x): x is RepoFound => !!x && typeof x === 'object' && 'hits' in x)
    if (!f || f.id !== turn.current) return
    if (f.again) { setFound((l) => (l.some((x) => x.repo.path === f.repo.path) ? l.map((x) => (x.repo.path === f.repo.path ? f : x)).filter((x) => x.hits.length) : f.hits.length ? [...l, f] : l)); return }
    setSt((s) => ({ ...s, done: s.done + 1 }))
    if (f.hits.length) setFound((l) => [...l, f])
  }), [])
  useEffect(() => window.api.on('repos:mirror', (...a: unknown[]) => {
    const p = a.find((x): x is RepoMirror => !!x && typeof x === 'object' && 'total' in x)
    if (p) setMirror(p.done < p.total ? p : null)
  }), [])

  const intent = intents.repos
  useEffect(() => {
    if (!intent) return
    clearIntent('repos')
    if (typeof intent.payload === 'string') setQ(intent.payload)
    requestAnimationFrame(() => input.current?.focus())
  }, [intent])

  const ready = !!data?.repos.length
  useEffect(() => {
    const id = ++turn.current
    setFound([]); setOnly(null); setShut(new Set())
    if (!ready || term.length < MIN) { setSt(IDLE); call('repos:cancel').catch(() => undefined); return }
    setSt({ ...IDLE, busy: true })
    call<RepoSummary>('repos:search', id, { query: term, files: glob, ...opt }).then((sum) => {
      if (id !== turn.current) return
      setSt((s) => ({ ...s, busy: false, sum }))
      if (sum.hits) setRecent((l) => { const n = [term, ...l.filter((x) => x !== term)].slice(0, 8); localStorage.setItem(RECENT_KEY, JSON.stringify(n)); return n })
    }, (e: unknown) => { if (id === turn.current) setSt({ ...IDLE, error: errText(e) }) })
  }, [term, glob, opt, ready, round, data])

  const changeFolders = useCallback((dirs: string[]): void => { call<Listing>('repos:set-folders', dirs).then(setData, toastError) }, [])
  const addFolder = useCallback(async (): Promise<void> => {
    try {
      const more = await call<string[]>('editor:open-folder-dialog')
      if (more.length) changeFolders([...(data?.folders ?? []), ...more])
    } catch (e) { toastError(e) }
  }, [changeFolders, data])

  const re = useMemo(() => toRegex(term, opt), [term, opt])
  const open = useCallback(async (repo: LocalRepo, h: RepoHit): Promise<void> => {
    const path = `${repo.path}\\${h.path.replace(/\//g, '\\')}`
    go('editor')
    // Se busca en lo confirmado en git: si el archivo tiene cambios sin confirmar, la línea pudo correrse.
    const text = await call<{ content: string }>('editor:read-file', path).then((r) => r.content, () => null)
    await openPath(path, { line: text === null ? h.line : nearestLine(text, h) })
  }, [])
  const onMenu = useCallback((e: MouseEvent, repo: LocalRepo, h?: RepoHit): void => {
    e.preventDefault()
    const path = h ? `${repo.path}\\${h.path.replace(/\//g, '\\')}` : repo.path
    const dir = h ? path.slice(0, path.lastIndexOf('\\')) : path
    setMenu({ x: e.clientX, y: e.clientY, items: [
      ...(h ? [{ label: 'Copiar la línea', icon: Copy, onClick: () => { navigator.clipboard.writeText(h.text).then(() => toast('Copiado'), toastError) } }] : []),
      { label: 'Copiar la ruta', icon: Copy, onClick: () => { navigator.clipboard.writeText(path).then(() => toast('Copiado'), toastError) } },
      { label: 'Mostrar en la carpeta', icon: FolderOpen, onClick: () => { call('editor:reveal', path).catch(toastError) } },
      { label: 'Abrir una consola acá', icon: TerminalWindow, onClick: () => go('terminal', 'open-here', dir) },
    ] })
  }, [])

  /** ↓ y ↑ recorren los resultados desde la búsqueda. */
  const walk = (e: KeyboardEvent): void => {
    const on = document.activeElement as HTMLElement | null
    if (e.key === ' ' && on?.hasAttribute('data-hit')) { e.preventDefault(); (on.nextElementSibling as HTMLElement | null)?.click(); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const l = [...(area.current?.querySelectorAll<HTMLElement>('[data-hit]') ?? [])]
    const i = l.indexOf(document.activeElement as HTMLElement), next = i + (e.key === 'ArrowDown' ? 1 : -1)
    e.preventDefault()
    if (next < 0) input.current?.focus(); else l[Math.min(next, l.length - 1)]?.focus()
  }

  const total = found.reduce((n, f) => n + f.hits.length, 0)
  const shown = only ? found.filter((f) => f.repo.path === only) : found
  const failed = st.sum?.failed ?? []
  const status = st.busy ? (st.done < (data?.repos.length ?? 0) ? `Buscando… ${st.done} de ${data?.repos.length ?? 0}` : 'Mirando los cambios sin confirmar…') : st.sum && total
    ? `${st.sum.limited || found.some((f) => f.limited) ? 'Más de ' : ''}${plural(total, 'línea', 'líneas')} en ${plural(found.length, 'repo', 'repos')}` : ''
  const toggle = (k: keyof typeof opt): void => setOpt((o) => ({ ...o, [k]: !o[k] }))

  return (
    <div className="h-full flex flex-col gap-4 p-5 min-w-0">
      <PageHeader title="Repositorios" subtitle="Buscá un texto en el código de todos tus repos.">
        {mirror && <span className="fade text-[12px] text-ink-3" title="Setto guarda una copia compacta de tus repos para buscar más rápido. Se arma una vez; después sólo se actualiza.">Preparando la búsqueda rápida, {mirror.done + 1} de {mirror.total}</span>}
        {!!data?.folders.length && <Button ref={foldersBtn} icon={GitBranch} aria-expanded={folders} onClick={() => setFolders(!folders)}>{plural(data.repos.length, 'repo', 'repos')}</Button>}
      </PageHeader>

      {data && !data.folders.length ? (
        <section className="rise card flex-1 grid place-items-center" style={at(1)}>
          <Empty icon={GitBranch} title="¿Dónde están tus repos?" text="Elegí la carpeta que los contiene. Setto encuentra solo los que haya adentro."><Button variant="primary" icon={FolderPlus} onClick={() => void addFolder()}>Elegir carpeta</Button></Empty>
        </section>
      ) : (
        <section className="rise card p-3 flex-1 min-h-0 flex flex-col gap-2.5" style={at(1)} onKeyDown={walk}>
          <div className="flex items-center gap-2 shrink-0">
            <SearchInput ref={input} autoFocus className="flex-1 min-w-40" value={q} onChange={setQ} placeholder="Buscar en el código…" onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() === term) setRound((n) => n + 1) }} />
            <div className="flex p-0.5 rounded-[9px] bg-well shrink-0">
              <Toggle on={opt.matchCase} label="Distinguir mayúsculas" onClick={() => toggle('matchCase')}>Aa</Toggle>
              <Toggle on={opt.wholeWord} label="Palabra entera" onClick={() => toggle('wholeWord')}>ab|</Toggle>
              <Toggle on={opt.useRegex} label="Expresión regular" onClick={() => toggle('useRegex')}>.*</Toggle>
            </div>
            <input className="field h-8! w-44! border-line!" value={files} onChange={(e) => setFiles(e.target.value)} placeholder="Archivos: cs, sql" aria-label="Sólo en estos archivos" title="Extensiones o parte del nombre, separadas por coma. Vacío busca en todos." />
          </div>
          <div className="h-0.5 -my-1 rounded-full overflow-hidden shrink-0" aria-hidden>
            {st.busy && <div className="h-full bg-ink-3 rounded-full transition-[width] duration-300" style={{ width: `${Math.max(3, (st.done / Math.max(1, data?.repos.length ?? 1)) * 100)}%` }} />}
          </div>

          {st.error && <p role="alert" className="px-1 text-red">{st.error}</p>}
          {(status || failed.length > 0) && (
            <p className="flex items-center gap-2 px-1 text-[12px] text-ink-3 shrink-0"><span role="status">{status}</span>
              {failed.length > 0 && <span className="text-amber truncate" title={failed.map((f) => `${f.repo}: ${f.error}`).join('\n')}>No se pudo leer {failed.length === 1 ? failed[0]!.repo : plural(failed.length, 'repo', 'repos')}</span>}
            </p>
          )}

          {found.length > 0 ? (
            <div className="flex-1 min-h-0 flex gap-3">
              {found.length > 1 && (
                <nav aria-label="Repos con resultados" className="w-52 shrink-0 overflow-y-auto pr-1">
                  <RepoRow on={!only} name="Todos" n={total} onClick={() => setOnly(null)} />
                  {found.map((f) => <RepoRow key={f.repo.path} on={only === f.repo.path} name={f.repo.name} n={f.hits.length} more={f.limited} onClick={() => setOnly(only === f.repo.path ? null : f.repo.path)} />)}
                </nav>
              )}
              <div ref={area} className="flex-1 min-w-0 overflow-y-auto pr-1">
                {shown.map((f) => (
                  <RepoBlock key={f.repo.path} f={f} re={re} shut={shut.has(f.repo.path)} onOpen={open} onMenu={onMenu}
                    onToggle={() => setShut((s) => { const n = new Set(s); if (!n.delete(f.repo.path)) n.add(f.repo.path); return n })} />
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 grid place-items-center">
              {st.sum && !st.busy ? <Empty icon={MagnifyingGlass} title={`No aparece «${term}»`} text={glob ? `Busqué sólo en ${glob}. Probá en todos los archivos.` : 'Busqué en la rama que tiene cada repo, con los cambios sin confirmar.'}>{glob && <Button onClick={() => setFiles('')}>Buscar en todos</Button>}</Empty>
                : !st.busy && !st.error && data && (ready ? (recent.length
                  ? <div className="w-full max-w-md self-start pt-6 mx-auto"><p className="px-2 pb-1 text-[12px] text-ink-3">Últimas búsquedas</p>{recent.map((r) => (
                    <button key={r} type="button" onClick={() => { setQ(r); input.current?.focus() }} className="w-full flex items-center gap-2.5 h-8 px-2 rounded-lg text-left text-ink-2 hover:bg-hover hover:text-ink"><ClockCounterClockwise size={14} className="text-ink-3 shrink-0" /><span className="truncate font-mono text-[12px]">{r}</span></button>
                  ))}</div>
                  : <Empty icon={MagnifyingGlass} title="Escribí al menos 3 letras" text="Un método, una tabla, un mensaje. Con Espacio ves las líneas de alrededor." />)
                  : <Empty icon={GitBranch} title="No hay repos en esa carpeta" text="Setto mira la carpeta elegida y dos niveles más adentro."><Button icon={FolderPlus} onClick={() => void addFolder()}>Agregar otra carpeta</Button></Empty>)}
            </div>
          )}
        </section>
      )}

      {folders && data && (
        <Popover anchor={foldersBtn} onClose={() => setFolders(false)} width={400} align="end">
          <div className="p-1">
            <p className="px-2 py-1 text-[12px] text-ink-3">Carpetas donde busca</p>
            {data.folders.map((f) => (
              <div key={f} className="flex items-center gap-2 h-8 pl-2 pr-1">
                <FolderOpen size={14} className="text-ink-3 shrink-0" /><span className="flex-1 truncate" title={f}>{f}</span>
                <button type="button" aria-label={`Quitar ${f}`} title="Quitar" onClick={() => { changeFolders(data.folders.filter((x) => x !== f)); if (data.folders.length === 1) setFolders(false) }} className="grid place-items-center w-6 h-6 rounded-md text-ink-3 hover:bg-hover hover:text-ink"><X size={12} /></button>
              </div>
            ))}
            <Button variant="ghost" icon={FolderPlus} className="w-full justify-start! px-2! mt-1" onClick={() => void addFolder()}>Agregar carpeta</Button>
          </div>
        </Popover>
      )}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

function RepoRow({ on, name, n, more, onClick }: { on: boolean; name: string; n: number; more?: boolean; onClick: () => void }): JSX.Element {
  return (
    <button type="button" aria-pressed={on} title={name} onClick={onClick} className={cx('w-full flex items-center gap-2 h-7.5 px-2.5 rounded-lg text-left transition-colors', on ? 'bg-well text-ink font-medium' : 'text-ink-2 hover:bg-hover')}>
      <span className="flex-1 truncate">{name}</span><span className="text-[11.5px] text-ink-3 tabular-nums">{n}{more && '+'}</span>
    </button>
  )
}

interface BlockProps { f: RepoFound; re: RegExp | null; shut: boolean; onToggle: () => void; onOpen: (r: LocalRepo, h: RepoHit) => Promise<void>; onMenu: (e: MouseEvent, r: LocalRepo, h?: RepoHit) => void }
function RepoBlock({ f, re, shut, onToggle, onOpen, onMenu }: BlockProps): JSX.Element {
  const groups = useMemo(() => {
    const m = new Map<string, RepoHit[]>()
    for (const h of f.hits) { const l = m.get(h.path); if (l) l.push(h); else m.set(h.path, [h]) }
    return [...m]
  }, [f])
  return (
    <section aria-label={f.repo.name} className="fade pb-2 [content-visibility:auto] [contain-intrinsic-size:auto_300px]">
      <button type="button" aria-expanded={!shut} onClick={onToggle} onContextMenu={(e) => onMenu(e, f.repo)} className="sticky top-0 z-[1] w-full flex items-center gap-2 h-8 px-1.5 bg-card text-left font-semibold">
        <CaretRight size={11} className={cx('text-ink-3 transition-transform', !shut && 'rotate-90')} />{f.repo.name}
        <span className="text-[11.5px] font-normal text-ink-3">{f.limited ? `primeras ${f.hits.length} líneas` : plural(f.hits.length, 'línea', 'líneas')}</span>
      </button>
      {!shut && groups.map(([path, hits]) => <FileBlock key={path} repo={f.repo} path={path} hits={hits} re={re} onOpen={onOpen} onMenu={onMenu} />)}
    </section>
  )
}

function FileBlock({ repo, path, hits, re, onOpen, onMenu }: { repo: LocalRepo; path: string; hits: RepoHit[] } & Pick<BlockProps, 're' | 'onOpen' | 'onMenu'>): JSX.Element {
  const [all, setAll] = useState(false)
  const cut = path.lastIndexOf('/')
  return (
    <div className="mb-2 ml-1.5 rounded-[10px] border border-line overflow-hidden">
      <p title={path} className="flex items-baseline gap-2 px-3 py-1.5 bg-well"><span className="font-medium shrink-0 max-w-[70%] truncate">{path.slice(cut + 1)}</span><span className="flex-1 truncate text-[11.5px] text-ink-3">{path.slice(0, Math.max(0, cut))}</span>{hits[0]!.dirty && <Chip tone="amber">Sin confirmar</Chip>}</p>
      {(all ? hits : hits.slice(0, LINES)).map((h) => (
        <HitRow key={h.line} repo={repo} h={h} re={re} onOpen={onOpen} onMenu={onMenu} />
      ))}
      {!all && hits.length > LINES && <button type="button" onClick={() => setAll(true)} className="w-full h-7 px-3 pl-16 text-left text-[12px] text-ink-3 hover:text-ink">Ver {plural(hits.length - LINES, 'línea más', 'líneas más')}</button>}
    </div>
  )
}

const NUM = 'w-10 shrink-0 text-right text-[11.5px] tabular-nums text-ink-3'
/** Una línea encontrada; la flecha (o Espacio) muestra las de alrededor. */
function HitRow({ repo, h, re, onOpen, onMenu }: { repo: LocalRepo; h: RepoHit } & Pick<BlockProps, 're' | 'onOpen' | 'onMenu'>): JSX.Element {
  const [open, setOpen] = useState(false)
  const [ctx, setCtx] = useState<RepoContext | null>(null)
  const toggle = (): void => {
    if (open) { setOpen(false); return }
    if (ctx) { setOpen(true); return }
    call<RepoContext>('repos:context', repo.path, h).then((c) => { setCtx(c); setOpen(true) }, toastError)
  }
  // Sin la sangría que comparten todas las líneas.
  const pad = ctx ? Math.min(...ctx.lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length)) : 0
  return (
    <>
      <div className={cx('group flex items-center hover:bg-hover focus-within:bg-hover', open && 'bg-hover')}>
        <button data-hit type="button" title={h.text} onClick={() => void onOpen(repo, h)} onContextMenu={(e) => onMenu(e, repo, h)} className="flex-1 min-w-0 flex items-center gap-3 h-7 pl-3 text-left text-ink-2 group-hover:text-ink focus-visible:text-ink -outline-offset-2">
          <span className={NUM}>{h.line}</span><span className="truncate font-mono text-[12px]"><Lit text={h.text} re={re} /></span>
        </button>
        <button type="button" tabIndex={-1} aria-expanded={open} aria-label="Ver las líneas de alrededor" title="Ver las líneas de alrededor (Espacio)" onClick={toggle}
          className={cx('grid place-items-center w-7 h-7 shrink-0 text-ink-3 hover:text-ink transition-opacity group-hover:opacity-100 group-focus-within:opacity-100', !open && 'opacity-0')}><CaretDown size={12} className={cx('transition-transform', open && 'rotate-180')} /></button>
      </div>
      {open && ctx && (
        <div className="fade py-1.5 border-y border-line bg-canvas font-mono text-[12px] leading-5 text-ink-2 overflow-x-auto">
          {ctx.lines.map((l, i) => {
            const on = ctx.from + i === h.line
            return <div key={i} className={cx('flex gap-3 px-3 min-w-max', on && 'bg-well text-ink')}><span className={cx(NUM, 'select-none')}>{ctx.from + i}</span><span className="whitespace-pre">{on ? <Lit text={l.slice(pad)} re={re} /> : l.slice(pad) || ' '}</span></div>
          })}
        </div>
      )}
    </>
  )
}

function Lit({ text, re }: { text: string; re: RegExp | null }): JSX.Element {
  const m = re?.exec(text)
  if (!m?.[0]) return <>{text}</>
  return <>{text.slice(0, m.index)}<mark className="rounded-[3px] bg-amber-soft text-ink">{m[0]}</mark>{text.slice(m.index + m[0].length)}</>
}

function Toggle({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: string }): JSX.Element {
  return <button type="button" aria-pressed={on} aria-label={label} title={label} onClick={onClick} className={cx('h-7 px-2 rounded-[7px] font-mono text-[11.5px] border transition-colors', on ? 'bg-card border-line text-ink shadow-card' : 'border-transparent text-ink-3 hover:text-ink')}>{children}</button>
}
