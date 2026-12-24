import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowsLeftRight, CaretRight, Copy, File, FilePlus, Folder, FolderOpen, FolderPlus, PencilSimple, TerminalWindow, Trash, X } from '@phosphor-icons/react'
import type { FileTreeNode, FindFound, FindRequest, FindResult, FindSummary, ReplaceInFilesResponse } from '../../../src/plugins/file-editor/types'
import { plural } from '../../lib/format'
import { useDebounced } from '../../lib/hooks'
import { call, errText } from '../../lib/ipc'
import { go } from '../../lib/nav'
import { Button, cx, Field, SearchInput, Tabs } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { ContextMenu, type MenuAction } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { activate, activeDoc, addFolders, baseName, closeTab, compare, dirName, ed, moved, openPath, removeFolder, samePath, tabName, useEditor } from './docs'

export type SideTab = 'open' | 'folders' | 'search'

export function Side({ tab, onTab, searchFocus }: { tab: SideTab; onTab: (t: SideTab) => void; searchFocus: number }): JSX.Element {
  useEditor()
  return (
    <aside className="w-[252px] shrink-0 flex flex-col min-h-0 gap-2">
      <Tabs value={tab} onChange={onTab} label="Panel del editor" items={[{ id: 'open', label: 'Abiertos' }, { id: 'folders', label: 'Carpetas' }, { id: 'search', label: 'Buscar' }]} />
      <div className="flex-1 min-h-0 overflow-y-auto -mr-1 pr-1">
        {tab === 'open' && <Open />}
        <div hidden={tab !== 'folders'}><Folders /></div>
        <div hidden={tab !== 'search'}><Search focus={searchFocus} /></div>
      </div>
    </aside>
  )
}

const ROW = 'w-full flex items-center gap-1.5 h-7 px-2 rounded-[7px] text-left transition-colors'
const rowTone = (on: boolean): string => (on ? 'bg-card border border-line text-ink' : 'border border-transparent text-ink-2 hover:bg-line/60 hover:text-ink')

function Open(): JSX.Element {
  const docs = ed.tabs.filter((id) => ed.docs.has(id) || ed.compares.has(id))
  return (
    <>
      {docs.map((id) => {
        const d = ed.docs.get(id)
        return (
          <div key={id} className="hover-row relative">
            <button type="button" title={d?.path ?? tabName(id)} onClick={() => activate(id)} className={cx(ROW, 'pr-7', rowTone(ed.active === id))}>
              {d ? <File size={14} className="shrink-0 text-ink-3" /> : <ArrowsLeftRight size={14} className="shrink-0 text-ink-3" />}
              <span className="truncate">{tabName(id)}</span>
              {d?.dirty && <span aria-label="Sin guardar" className="line-info absolute right-2.5 w-1.5 h-1.5 rounded-full bg-ink-3" />}
            </button>
            <button type="button" aria-label={`Cerrar ${tabName(id)}`} onClick={() => void closeTab(id)} className="row-actions absolute right-1 top-1 grid place-items-center w-5 h-5 rounded text-ink-3 hover:text-ink"><X size={11} /></button>
          </div>
        )
      })}
      {!docs.length && <p className="px-2 py-6 text-center text-ink-3">No hay archivos abiertos</p>}
    </>
  )
}

// ── Carpetas ─────────────────────────────────────────────────────────────────

const OPEN_KEY = 'setto2:editor-dirs'
const loadOpen = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]') as string[]) } catch { return new Set() } }
interface Tree { opened: Set<string>; toggle: (p: string) => void; tick: number; menu: (e: React.MouseEvent, n: FileTreeNode, root: boolean) => void }
interface Naming { title: string; label: string; value: string; run: (name: string) => Promise<void> }

function Folders(): JSX.Element {
  const [opened, setOpened] = useState(loadOpen)
  const [tick, setTick] = useState(0)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuAction | null)[] } | null>(null)
  const [naming, setNaming] = useState<Naming | null>(null)
  useEffect(() => { const f = (): void => setTick((n) => n + 1); window.addEventListener('focus', f); return () => window.removeEventListener('focus', f) }, [])
  useEffect(() => localStorage.setItem(OPEN_KEY, JSON.stringify([...opened].slice(-300))), [opened])
  const refresh = (): void => setTick((n) => n + 1)
  const toggle = (p: string, on?: boolean): void => setOpened((s) => { const n = new Set(s); if (on ?? !n.has(p)) n.add(p); else n.delete(p); return n })

  const create = (dir: string, isDir: boolean): void => setNaming({
    title: isDir ? 'Nueva carpeta' : 'Nuevo archivo', label: 'Nombre', value: '',
    run: async (name) => { const p = `${dir}\\${name}`; await call(isDir ? 'editor:create-dir' : 'editor:create-file', p); toggle(dir, true); refresh(); if (!isDir) await openPath(p) },
  })
  const remove = async (n: FileTreeNode): Promise<void> => {
    if (!await confirm({ title: `¿Borrar ${n.name}?`, message: n.isDir ? 'La carpeta y todo lo que tiene van a la papelera.' : 'El archivo va a la papelera.', confirmLabel: 'Borrar', danger: true })) return
    try {
      const r = await call<{ ok: boolean }>('editor:delete', n.path)
      if (!r.ok) {
        if (!await confirm({ title: 'No se pudo usar la papelera', message: `Si seguís, ${n.name} se borra para siempre.`, confirmLabel: 'Borrar para siempre', danger: true })) return
        await call('editor:delete-permanent', n.path)
      }
      refresh()
    } catch (e) { toastError(e) }
  }
  const onMenu = (e: React.MouseEvent, n: FileTreeNode, root: boolean): void => {
    e.preventDefault()
    const dir = n.isDir ? n.path : dirName(n.path), cur = activeDoc()
    setMenu({ x: e.clientX, y: e.clientY, items: [
      ...(!n.isDir && cur && !(cur.path && samePath(cur.path, n.path)) ? [{ label: `Comparar con ${cur.name}`, icon: ArrowsLeftRight, onClick: () => { void openPath(n.path, { stay: true }).then((d) => { if (d) compare(cur.id, d.id) }) } }, null] : []),
      { label: 'Nuevo archivo', icon: FilePlus, onClick: () => create(dir, false) }, { label: 'Nueva carpeta', icon: FolderPlus, onClick: () => create(dir, true) }, null,
      { label: 'Copiar la ruta', icon: Copy, onClick: () => { navigator.clipboard.writeText(n.path).then(() => toast('Ruta copiada'), toastError) } },
      { label: 'Mostrar en el Explorador', icon: FolderOpen, onClick: () => { call('editor:reveal', n.path).catch(toastError) } },
      { label: 'Abrir una consola acá', icon: TerminalWindow, onClick: () => go('terminal', 'open-here', dir) },
      ...(root ? [null, { label: 'Quitar de la lista', icon: X, onClick: () => removeFolder(n.path) }] : [
        { label: 'Cambiar el nombre', icon: PencilSimple, onClick: () => setNaming({ title: 'Cambiar el nombre', label: 'Nombre', value: n.name, run: async (name) => { const to = `${dirName(n.path)}\\${name}`; if (name === n.name) return; await call('editor:rename', n.path, to); moved(n.path, to); refresh() } }) },
        null, { label: 'Borrar', icon: Trash, danger: true, onClick: () => void remove(n) },
      ]),
    ] })
  }
  const tree: Tree = { opened, toggle, tick, menu: onMenu }
  return (
    <>
      {ed.folders.map((f) => <Node key={f} n={{ name: baseName(f) || f, path: f, isDir: true }} depth={0} t={tree} root />)}
      <Button icon={FolderPlus} className={cx('w-full', ed.folders.length ? 'mt-2 btn-ghost! justify-start! px-2!' : 'mt-1')} onClick={() => { addFolders().catch(toastError) }}>Agregar carpeta</Button>
      {!ed.folders.length && <p className="px-2 pt-3 text-center text-[12px] text-ink-3">Con una carpeta abierta podés buscar en todos sus archivos y abrirlos con Ctrl+P.</p>}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
      <NameDialog key={naming ? naming.title + naming.value : ''} naming={naming} onClose={() => setNaming(null)} />
    </>
  )
}

function Node({ n, depth, t, root = false }: { n: FileTreeNode; depth: number; t: Tree; root?: boolean }): JSX.Element {
  const on = n.isDir && t.opened.has(n.path)
  const [kids, setKids] = useState<FileTreeNode[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!on) return
    let alive = true
    call<FileTreeNode[]>('editor:list-dir', n.path).then((l) => { if (alive) { setKids(l); setError('') } }, (e: unknown) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [on, n.path, t.tick])
  const cur = activeDoc()?.path
  const pad = { paddingLeft: 8 + depth * 13 }
  return (
    <>
      <button type="button" title={n.path} aria-expanded={n.isDir ? on : undefined} style={pad} onContextMenu={(e) => t.menu(e, n, root)}
        onClick={() => { if (n.isDir) t.toggle(n.path); else void openPath(n.path) }} className={cx(ROW, rowTone(!n.isDir && !!cur && samePath(cur, n.path)), root && 'font-medium text-ink!')}>
        {n.isDir ? <CaretRight size={10} className={cx('shrink-0 text-ink-3 transition-transform', on && 'rotate-90')} /> : <span className="w-2.5 shrink-0" />}
        {n.isDir ? (on ? <FolderOpen size={14} className="shrink-0 text-ink-3" /> : <Folder size={14} className="shrink-0 text-ink-3" />) : <File size={14} className="shrink-0 text-ink-3" />}
        <span className="truncate">{n.name}</span>
      </button>
      {on && kids?.map((k) => <Node key={k.path} n={k} depth={depth + 1} t={t} />)}
      {on && error && <p style={pad} className="py-1 text-[12px] text-red">No se pudo leer: {error}</p>}
    </>
  )
}

function NameDialog({ naming, onClose }: { naming: Naming | null; onClose: () => void }): JSX.Element {
  const [name, setName] = useState(naming?.value ?? '')
  const [error, setError] = useState('')
  const run = (): void => {
    const v = name.trim()
    if (!v || /[\\/:*?"<>|]/.test(v)) { setError(v ? 'No puede tener \\ / : * ? " < > |' : 'Escribí un nombre'); return }
    naming?.run(v).then(onClose, (e: unknown) => setError(errText(e)))
  }
  return (
    <Modal open={!!naming} onClose={onClose} title={naming?.title ?? ''} width={380} onSubmit={run}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit">Aceptar</Button></>}>
      <Field label={naming?.label ?? ''} error={error}><input className="field" autoFocus value={name} onChange={(e) => { setName(e.target.value); setError('') }}
        onFocus={(e) => { const dot = e.target.value.lastIndexOf('.'); e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length) }} /></Field>
    </Modal>
  )
}

// ── Buscar en archivos ───────────────────────────────────────────────────────

function Search({ focus }: { focus: number }): JSX.Element {
  const input = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [regex, setRegex] = useState(false)
  const [matchCase, setMatchCase] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [replace, setReplace] = useState<string | null>(null)
  const [types, setTypes] = useState('')
  const [found, setFound] = useState<Map<string, FindResult[]> | null>(null)
  const [limited, setLimited] = useState(false)
  const turn = useRef(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [round, setRound] = useState(0)
  const term = useDebounced(q, 250), files = useDebounced(types, 400)
  const folders = ed.folders.join('|')
  useEffect(() => {
    if (!focus) return
    const sel = activeDoc()?.view?.state
    const text = sel ? sel.sliceDoc(sel.selection.main.from, sel.selection.main.to) : ''
    if (text && !text.includes('\n') && text.length < 200) setQ(text)
    requestAnimationFrame(() => input.current?.select())
  }, [focus])
  useEffect(() => {
    const id = ++turn.current
    if (term.length < 2 || !ed.folders.length) { setFound(null); setError(''); setBusy(false); void call('editor:search-cancel').catch(() => undefined); return }
    let alive = true, fresh = true
    setBusy(true)
    // Lo anterior queda a la vista hasta que aparece lo nuevo.
    const off = window.api.on('editor:found', (...a: unknown[]) => {
      const f = a.find((x): x is FindFound => !!x && typeof x === 'object' && 'results' in x)
      if (f?.id !== id || !alive) return
      const clean = fresh; fresh = false
      setFound((m) => new Map(clean ? [] : m).set(f.key, f.results))
    })
    call<FindSummary>('editor:search', id, { dirs: ed.folders, query: term, useRegex: regex, matchCase, wholeWord, files } satisfies FindRequest)
      .then((r) => { if (alive && !r.stale) { if (fresh) setFound(new Map()); setLimited(r.limited); setError(r.failed.length ? `No se pudo buscar en ${r.failed.join(', ')}` : ''); setBusy(false) } }, (e: unknown) => { if (alive) { setFound(null); setError(errText(e)); setBusy(false) } })
    return () => { alive = false; off() }
  }, [term, files, regex, matchCase, wholeWord, folders, round])
  const groups = useMemo(() => {
    const m = new Map<string, FindResult[]>()
    for (const part of found?.values() ?? []) for (const r of part) { const l = m.get(r.path); if (l) l.push(r); else m.set(r.path, [r]) }
    return [...m]
  }, [found])

  const runReplace = async (): Promise<void> => {
    const req = { query: term, replacement: replace ?? '', useRegex: regex, matchCase, wholeWord, paths: groups.map(([p]) => p) }
    const each = async (dryRun: boolean): Promise<ReplaceInFilesResponse[]> => {
      const out: ReplaceInFilesResponse[] = []
      for (const root of ed.folders) out.push(await call<ReplaceInFilesResponse>('editor:replace-in-files', { ...req, root, dryRun }))
      return out
    }
    const count = (l: ReplaceInFilesResponse[]): [number, number] => [l.reduce((s, r) => s + r.totalMatches, 0), l.reduce((s, r) => s + r.files.length, 0)]
    try {
      const dirty = [...ed.docs.values()].filter((d) => d.dirty && d.path && req.paths.some((p) => samePath(p, d.path!)))
      if (dirty.length) { toast(`Guardá primero ${dirty.map((d) => d.name).join(', ')}`, 'error'); return }
      const [n, files] = count(await each(true))
      if (!n) { toast('No hay nada para reemplazar', 'info'); return }
      if (!await confirm({ title: `¿Reemplazar ${plural(n, 'coincidencia', 'coincidencias')}?`, message: `${matchCase ? '' : 'Sin distinguir mayúsculas, '}«${term}» pasa a «${replace ?? ''}» en ${plural(files, 'archivo', 'archivos')}. De cada uno queda la versión anterior en su historial.`, confirmLabel: 'Reemplazar', danger: true })) return
      const done = await each(false), errors = done.flatMap((r) => r.errors)
      const written = done.reduce((s, r) => s + r.written, 0)
      if (errors[0]) toast(`${plural(errors.length, 'archivo no se pudo', 'archivos no se pudieron')} cambiar: ${errors[0].message}`, 'error')
      else toast(`${plural(written, 'archivo cambiado', 'archivos cambiados')}`)
      setRound((x) => x + 1)
    } catch (e) { toastError(e) }
  }

  if (!ed.folders.length) return <div className="px-2 pt-4 text-center text-ink-3"><p>Agregá la carpeta donde querés buscar.</p><Button icon={FolderPlus} className="mt-3" onClick={() => { addFolders().catch(toastError) }}>Agregar carpeta</Button></div>
  const total = groups.reduce((s, [, l]) => s + l.length, 0)
  return (
    <div className="flex flex-col gap-1.5">
      <SearchInput ref={input} value={q} onChange={setQ} placeholder="Buscar en las carpetas…" />
      {replace !== null && (
        <div className="flex gap-1.5">
          <input className="field h-8!" aria-label="Reemplazar por" placeholder="Reemplazar por…" autoFocus value={replace} onChange={(e) => setReplace(e.target.value)} />
          <Button disabled={!total || limited || busy || !!error || term !== q || files !== types} title={limited ? 'Son demasiados resultados: afiná la búsqueda para poder reemplazar' : undefined} onClick={() => void runReplace()}>Reemplazar</Button>
        </div>
      )}
      <input className="field h-8!" aria-label="Sólo en estos archivos" placeholder="Archivos: cs, sql" title="Extensiones o partes del nombre, separadas por comas" value={types} onChange={(e) => setTypes(e.target.value)} />
      <div className="flex items-center px-1 text-[12px] text-ink-3">
        <span role="status" className="flex-1 truncate">{busy ? (total ? `Buscando… ${total}` : 'Buscando…') : error ? '' : found ? (total ? `${limited ? 'Más de ' : ''}${plural(total, 'línea', 'líneas')} en ${plural(groups.length, 'archivo', 'archivos')}` : 'Sin resultados') : ''}</span>
        <Toggle on={matchCase} label="Distinguir mayúsculas" onClick={() => setMatchCase(!matchCase)}>Aa</Toggle>
        <Toggle on={wholeWord} label="Palabra entera" onClick={() => setWholeWord(!wholeWord)}>ab|</Toggle>
        <Toggle on={regex} label="Expresión regular" onClick={() => setRegex(!regex)}>.*</Toggle>
        <Toggle on={replace !== null} label="Reemplazar en archivos" onClick={() => { if (replace === null) setMatchCase(true); setReplace(replace === null ? '' : null) }}>a→b</Toggle>
      </div>
      {error && <p className="px-1 text-[12px] text-red">{error}</p>}
      {groups.map(([path, list]) => (
        <div key={path}>
          <p title={path} className="px-2 pt-1.5 pb-0.5 truncate"><span className="font-medium">{list[0]!.name}</span> <span className="text-[11.5px] text-ink-3">{baseName(dirName(path))}</span></p>
          {list.slice(0, 50).map((r) => (
            <button key={r.lineNumber} type="button" onClick={() => void openPath(path, { line: r.lineNumber })} title={r.lineText} className={cx(ROW, 'h-[25px]!', rowTone(false))}>
              <span className="w-8 shrink-0 text-right text-[11.5px] tabular-nums text-ink-3">{r.lineNumber}</span><span className="truncate font-mono text-[11.5px]">{r.lineText}</span>
            </button>
          ))}
          {list.length > 50 && <p className="px-2 text-[11.5px] text-ink-3">y {plural(list.length - 50, 'línea más', 'líneas más')}</p>}
        </div>
      ))}
    </div>
  )
}

function Toggle({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: string }): JSX.Element {
  return <button type="button" aria-pressed={on} aria-label={label} title={label} onClick={onClick} className={cx('h-[22px] px-1.5 rounded-md font-mono text-[11px] transition-colors', on ? 'bg-card border border-line text-ink' : 'border border-transparent hover:text-ink')}>{children}</button>
}

