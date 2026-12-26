import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowsLeftRight, ClockCounterClockwise, Code, DotsThree, File, FloppyDisk, FolderOpen, FolderPlus, Funnel, GitBranch, HardDrive, Keyboard, MagnifyingGlass, Plus, SidebarSimple, TextAa, X } from '@phosphor-icons/react'
import { openSearchPanel } from '@codemirror/search'
import { formatDocument } from '../../../src/plugins/file-editor/format'
import type { EolKind, FileEncoding, HistoryEntry } from '../../../src/plugins/file-editor/types'
import { ago, plural } from '../../lib/format'
import { useActive } from '../../lib/hooks'
import { call } from '../../lib/ipc'
import { clearIntent, useNav } from '../../lib/nav'
import { play } from '../../lib/sound'
import { Button, cx, Empty, Field, IconButton, Tabs } from '../../ui'
import { Modal } from '../../ui/modal'
import { ContextMenu, Menu, Select, type MenuAction } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { CodeView } from './CodeView'
import { CompareView } from './CompareView'
import {
  activate, activeDoc, addFolder, addFolders, apply, ask, baseName, closeTab, compare, compareWith, dirName, ed, keepMine, moveTab, newDoc, openDialog, openPath, peek,
  previousDoc, reopen, replaceText, save, saveAll, setAutosave, setLang, setMeta, setWrap, start, startRename, tabName, takeTheirs, useEditor, type Doc,
} from './docs'
import { lang, LANG_OPTIONS, type LangId } from './languages'
import { docMenu, FileIcon, finishRename, NameInput } from './files'
import { filterLines, LINE_TOOLS } from './lines'
import { QuickOpen } from './QuickOpen'
import { hasSymbols } from './symbols'
import { Side, type SideTab } from './Side'

const SIDE_KEY = 'setto2:editor-side'
const ENCODINGS: { id: FileEncoding; label: string }[] = [
  { id: 'utf8', label: 'UTF-8' }, { id: 'utf8bom', label: 'UTF-8 con BOM' }, { id: 'windows1252', label: 'Windows-1252 (ANSI)' }, { id: 'utf16le', label: 'UTF-16 LE' }, { id: 'utf16be', label: 'UTF-16 BE' },
]
const EOLS: { id: EolKind; label: string; hint: string }[] = [{ id: 'crlf', label: 'CRLF', hint: 'Windows' }, { id: 'lf', label: 'LF', hint: 'Linux y Mac' }]
const SHORTCUTS: [string, string][] = [
  ['Ctrl+P', 'Abrir un archivo por su nombre'], ['Ctrl+N', 'Archivo nuevo'], ['Ctrl+O', 'Abrir…'], ['Ctrl+S', 'Guardar'], ['Ctrl+Shift+S', 'Guardar todos'], ['Ctrl+Alt+S', 'Guardar como…'],
  ['Ctrl+W', 'Cerrar la pestaña'], ['Ctrl+Shift+T', 'Volver a abrir la última cerrada'], ['Ctrl+Tab', 'Ir a la pestaña usada antes'], ['Ctrl+Shift+E', 'Mostrar u ocultar el panel'],
  ['Ctrl+Alt+C', 'Comparar con el archivo anterior'], ['F8  F7', 'Diferencia siguiente, anterior'], ['Alt+→  Alt+←', 'Pasar la diferencia de un lado al otro'],
  ['Ctrl+F  Ctrl+H', 'Buscar, reemplazar'], ['Ctrl+Shift+F', 'Buscar en las carpetas'], ['Ctrl+G', 'Ir a la línea'], ['Ctrl+R', 'Ir a un método o título'],
  ['Ctrl+F2', 'Marcar la línea'], ['F4  Shift+F4', 'Marcador siguiente, anterior'], ['F2', 'Cambiar el nombre del archivo'],
  ['Ctrl+D', 'Seleccionar la siguiente igual'], ['Ctrl+clic', 'Agregar otro cursor'], ['Alt+↑  Alt+↓', 'Mover la línea'], ['Ctrl+Shift+D', 'Duplicar la línea'], ['Ctrl+Shift+K', 'Borrar la línea'],
  ['Ctrl+L', 'Seleccionar la línea'], ['Ctrl+/', 'Comentar'], ['Shift+Alt+F', 'Ordenar el formato'], ['Alt+Z', 'Ajustar las líneas largas'],
]

const saveNow = (d: Doc): void => { void save(d).then((ok) => { if (ok) play('ok') }) }

export function Editor(): JSX.Element {
  useEditor()
  const active = useActive()
  const { intents } = useNav()
  const [ready, setReady] = useState(ed.ready)
  const [side, setSide] = useState<{ on: boolean; tab: SideTab }>(() => { const s = localStorage.getItem(SIDE_KEY); return { on: s !== '0', tab: s === 'open' || s === 'search' ? s : 'folders' } })
  const [searchFocus, setSearchFocus] = useState(0)
  const [quick, setQuick] = useState<string | null>(null)
  const [filtering, setFiltering] = useState<Doc | null>(null)
  const [help, setHelp] = useState(false)
  const [picking, setPicking] = useState(false)
  const [history, setHistory] = useState<Doc | null>(null)
  const [closing, setClosing] = useState<{ d: Doc; resolve: (r: 'save' | 'discard' | 'cancel') => void } | null>(null)
  const [drag, setDrag] = useState(false)
  useEffect(() => { void start().then(() => setReady(true)) }, [])
  useEffect(() => { ask.close = (d) => new Promise((resolve) => setClosing({ d, resolve })); return () => { ask.close = () => Promise.resolve('cancel') } }, [])
  useEffect(() => localStorage.setItem(SIDE_KEY, side.on ? side.tab : '0'), [side])

  const d = activeDoc()
  const cmp = ed.compares.get(ed.active ?? '')
  // Comparando, el panel se guarda solo: los dos archivos necesitan el ancho.
  const [sideCmp, setSideCmp] = useState(false)
  const sideOn = cmp ? sideCmp : side.on
  const toggleSide = useCallback((): void => { if (ed.compares.has(ed.active ?? '')) setSideCmp((v) => !v); else setSide((s) => ({ ...s, on: !s.on })) }, [])
  /** El archivo sobre el que actúan los atajos: en una comparación, el lado donde está el cursor. */
  const target = useCallback((): Doc | undefined => {
    const c = ed.compares.get(ed.active ?? '')
    if (!c) return activeDoc()
    const a = ed.docs.get(c.a)
    return a?.view?.hasFocus ? a : ed.docs.get(c.b)
  }, [])
  const format = useCallback((x: Doc | undefined): void => {
    if (!x || x.readOnly) return
    const f = lang(x.lang).format
    const r = f ? formatDocument(x.state.doc.toString(), f) : { ok: false as const, error: `No hay formato automático para ${lang(x.lang).label}` }
    if (r.ok) replaceText(x, r.text, true); else toast(r.error, 'error')
  }, [])
  const line = (n: number): void => { const x = target(); if (x?.path) void openPath(x.path, { line: n, stay: !!ed.compares.get(ed.active ?? '') }); else if (x) { const l = x.state.doc.line(Math.max(1, Math.min(n, x.state.doc.lines))); apply(x, { selection: { anchor: l.from }, scrollIntoView: true }) } }
  const startCompare = useCallback((): void => {
    const cur = activeDoc()
    const other = cur && previousDoc(cur.id)
    if (cur && other) compare(other.id, cur.id); else setPicking(true)
  }, [])
  const find = useCallback((): void => { setSide({ on: true, tab: 'search' }); setSideCmp(true); setSearchFocus((n) => n + 1) }, [])

  // ── Atajos ──
  useEffect(() => {
    if (!active) return
    let cycle: { list: string[]; i: number } | null = null
    const down = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase()
      const dialog = !!document.querySelector('[role=dialog]')
      // Ctrl+W, Ctrl+R y compañía cierran o recargan la ventana si nadie los toma.
      if (mod && !e.altKey && ['w', 'r'].includes(k)) e.preventDefault()
      if (dialog) return
      const run = ((): (() => void) | null => {
        // En el árbol, F2 es para la fila elegida.
        if (e.key === 'F2' && !mod && !e.altKey && !e.shiftKey) return (e.target as HTMLElement).closest?.('[data-node]') ? null : () => { const x = target(); if (x && !x.readOnly && !x.gone) startRename(x.id) }
        if (e.key === 'Tab' && e.ctrlKey) return () => {
          cycle ??= { list: [...ed.recent, ...ed.tabs.filter((t) => !ed.recent.includes(t))], i: 0 }
          if (cycle.list.length < 2) return
          cycle.i = (cycle.i + (e.shiftKey ? -1 : 1) + cycle.list.length) % cycle.list.length
          peek(cycle.list[cycle.i]!)
        }
        if (e.altKey && mod && !e.shiftKey) return k === 'c' ? startCompare : k === 's' ? () => { const x = target(); if (x) void save(x, { as: true }).then((ok) => { if (ok) toast('Archivo guardado') }) } : null
        if (e.altKey && !mod) return e.shiftKey && e.code === 'KeyF' ? () => format(target()) : !e.shiftKey && k === 'z' ? () => { const x = activeDoc(); if (x) setWrap(x, !x.wrap) } : null
        if (!mod || e.altKey) return null
        if (e.shiftKey) return k === 's' ? () => void saveAll() : k === 't' ? reopen : k === 'f' ? find : k === 'e' ? toggleSide : null
        if (e.key === 'PageDown' || e.key === 'PageUp') return () => { const i = ed.tabs.indexOf(ed.active ?? ''), n = ed.tabs.length; if (n) activate(ed.tabs[(i + (e.key === 'PageDown' ? 1 : -1) + n) % n]!) }
        if (k === 'f' || k === 'h') return (e.target as HTMLElement).closest?.('.cm-editor') ? null : () => { const v = target()?.view; if (v) openSearchPanel(v) }
        return ({
          n: () => void newDoc(), t: () => void newDoc(), o: () => { openDialog().catch(toastError) }, p: () => setQuick(''), r: () => setQuick('@'),
          w: () => { if (ed.active) void closeTab(ed.active) },
          s: () => { const x = target(); if (x) saveNow(x) },
        } as Record<string, () => void>)[k] ?? null
      })()
      if (run) { e.preventDefault(); e.stopPropagation(); run() }
    }
    const up = (e: KeyboardEvent): void => { if (e.key === 'Control' && cycle) { cycle = null; if (ed.active) activate(ed.active) } }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true) }
  }, [active, find, format, startCompare, target, toggleSide])

  // ── Pedidos de otros lados (Ctrl+K, Inicio, portapapeles) ──
  const intent = intents.editor
  useEffect(() => {
    if (!intent || !ready) return
    clearIntent('editor')
    const p = intent.payload as { path?: string; name?: string; content?: string; id?: string } | string | undefined
    if (intent.action === 'open' && typeof p === 'string') void openPath(p)
    else if (intent.action === 'activate' && typeof p === 'string') activate(p)
    else if (intent.action === 'new') newDoc()
    else if (intent.action === 'quick') setQuick('')
    else if (intent.action === 'compare') startCompare()
    else if (intent.action === 'open-text' && p && typeof p === 'object') newDoc(p.content ?? '', p.name)
  }, [intent, ready, startCompare])
  // Al volver al editor, seguir escribiendo donde estaba.
  useEffect(() => { if (active) requestAnimationFrame(() => { if (!document.querySelector('[role=dialog]')) target()?.view?.focus() }) }, [active, target])

  const drop = async (e: React.DragEvent): Promise<void> => {
    e.preventDefault(); setDrag(false)
    for (const f of [...e.dataTransfer.files]) {
      const path = window.api.pathForFile(f)
      if (!path) continue
      // Una carpeta no se puede leer como archivo: se agrega al panel.
      const isDir = await call('editor:list-dir', path).then(() => true, () => false)
      if (isDir) { addFolder(path); setSide({ on: true, tab: 'folders' }) } else await openPath(path)
    }
  }

  const answer = (r: 'save' | 'discard' | 'cancel'): void => { closing?.resolve(r); setClosing(null) }
  return (
    <div className="h-full p-3 flex gap-3" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false) }} onDropCapture={(e) => { if (e.dataTransfer.types.includes('Files')) { e.stopPropagation(); drop(e).catch(toastError) } }}>
      {sideOn && <Side tab={side.tab} onTab={(tab) => { setSide({ on: true, tab }); if (tab === 'search') setSearchFocus((n) => n + 1) }} searchFocus={searchFocus} />}
      <div className={cx('card flex-1 min-w-0 flex flex-col overflow-hidden transition-shadow', drag && 'ring-2 ring-blue/50')}>
        <div className="flex items-center gap-1 h-11 px-1.5 border-b border-line shrink-0">
          <IconButton icon={SidebarSimple} label={sideOn ? 'Ocultar el panel (Ctrl+Shift+E)' : 'Mostrar el panel (Ctrl+Shift+E)'} onClick={toggleSide} />
          <TabBar onReveal={() => setSide({ on: true, tab: 'folders' })} />
          <IconButton icon={Plus} label="Archivo nuevo (Ctrl+N)" onClick={() => newDoc()} />
          <span className="flex-1" />
          {d && <CompareMenu d={d} onPick={() => setPicking(true)} onHistory={() => setHistory(d)} />}
          <Menu items={[
            { label: 'Abrir…', icon: FolderOpen, hint: 'Ctrl+O', onClick: () => { openDialog().catch(toastError) } },
            { label: 'Abrir por nombre', icon: MagnifyingGlass, hint: 'Ctrl+P', onClick: () => setQuick('') },
            { label: 'Ir a un método o título', hint: 'Ctrl+R', disabled: !d || !hasSymbols(d.lang), onClick: () => setQuick('@') },
            { label: 'Agregar carpeta', icon: FolderPlus, onClick: () => { addFolders().then(() => setSide({ on: true, tab: 'folders' }), toastError) } },
            null,
            { label: 'Guardar', icon: FloppyDisk, hint: 'Ctrl+S', disabled: !target(), onClick: () => { const x = target(); if (x) saveNow(x) } },
            { label: 'Guardar como…', hint: 'Ctrl+Alt+S', disabled: !target(), onClick: () => { const x = target(); if (x) void save(x, { as: true }) } },
            { label: 'Versiones anteriores', icon: ClockCounterClockwise, disabled: !d?.path, onClick: () => setHistory(d!) },
            null,
            { label: 'Ordenar el formato', icon: TextAa, hint: 'Shift+Alt+F', disabled: !d || !!d.readOnly || !lang(d.lang).format, onClick: () => format(d) },
            ...(d && !d.readOnly ? LINE_TOOLS.map((t) => ({ label: t.label, onClick: () => lines(d, t.run) })) : []),
            { label: 'Filtrar líneas…', icon: Funnel, disabled: !d, onClick: () => setFiltering(d!) },
            null,
            { label: ed.autosave ? 'Apagar el guardado automático' : 'Prender el guardado automático', onClick: () => setAutosave(!ed.autosave) },
            { label: 'Atajos de teclado', icon: Keyboard, onClick: () => setHelp(true) },
          ]} trigger={(p) => <IconButton {...p} icon={DotsThree} size={18} label="Más opciones" />} />
        </div>
        {d && <Notice d={d} />}
        <div className="flex-1 min-h-0">
          {cmp ? <CompareView c={cmp} /> : d ? <CodeView key={d.id} doc={d} focus={active} className="fade" actions={[null,
            { label: 'Buscar en las carpetas', hint: 'Ctrl+Shift+F', onClick: find },
            { label: 'Ir a un método o título', hint: 'Ctrl+R', disabled: !hasSymbols(d.lang), onClick: () => setQuick('@') },
            { label: 'Ordenar el formato', hint: 'Shift+Alt+F', disabled: !!d.readOnly || !lang(d.lang).format, onClick: () => format(d) }]} /> : ready && (
            <Empty icon={Code} title="Abrí un archivo o una carpeta" text="También podés arrastrarlos hasta acá. Con dos archivos abiertos, Ctrl+Alt+C los compara.">
              <Button icon={FolderPlus} onClick={() => { addFolders().then(() => setSide({ on: true, tab: 'folders' }), toastError) }}>Agregar carpeta</Button>
              <Button icon={ArrowsLeftRight} onClick={() => setPicking(true)}>Comparar archivos</Button>
              <Button variant="primary" icon={FolderOpen} onClick={() => { openDialog().catch(toastError) }}>Abrir archivo</Button>
            </Empty>
          )}
        </div>
        {d && <Status d={d} />}
      </div>

      <QuickOpen open={quick} doc={target()} onClose={() => setQuick(null)} onLine={line} />
      <FilterDialog key={filtering?.id ?? ''} doc={filtering} onClose={() => setFiltering(null)} />
      <PickDialog open={picking} onClose={() => setPicking(false)} />
      <History doc={history} onClose={() => setHistory(null)} />
      <Modal open={!!closing} onClose={() => answer('cancel')} title={`¿Guardar los cambios de ${closing?.d.name ?? ''}?`} subtitle="Si no los guardás, se pierden." width={420}
        footer={<><Button onClick={() => answer('cancel')}>Cancelar</Button><Button variant="danger" onClick={() => answer('discard')}>No guardar</Button><Button variant="primary" autoFocus onClick={() => answer('save')}>Guardar</Button></>} />
      <Modal open={help} onClose={() => setHelp(false)} title="Atajos del editor" width={680}>
        <dl className="grid grid-cols-2 gap-x-8">
          {SHORTCUTS.map(([keys, what]) => <div key={keys} className="flex items-center gap-3 min-h-8.25 border-b border-line"><dt className="flex-1 text-ink-2">{what}</dt><dd className="flex gap-1">{keys.split('  ').map((x) => <span key={x} className="kbd">{x}</span>)}</dd></div>)}
        </dl>
      </Modal>
    </div>
  )
}

// ── Pestañas ─────────────────────────────────────────────────────────────────

function TabBar({ onReveal }: { onReveal: () => void }): JSX.Element {
  const bar = useRef<HTMLDivElement>(null)
  const dragged = useRef<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuAction | null)[] } | null>(null)
  useEffect(() => { bar.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [ed.active])
  const names = ed.tabs.map(tabName)
  const onMenu = (e: React.MouseEvent, id: string): void => {
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, items: docMenu(id, 'tab', onReveal) })
  }
  return (
    <div ref={bar} role="tablist" aria-label="Archivos abiertos" onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY }} className="flex items-center gap-0.5 min-w-0 overflow-x-auto [&::-webkit-scrollbar]:hidden">
      {ed.tabs.map((id, i) => {
        const d = ed.docs.get(id), on = id === ed.active, name = names[i]!
        if (ed.renaming?.id === id && ed.renaming.where === 'tab') return <NameInput key={id} value={name} label="Nombre nuevo" className="h-7.5! w-48! shrink-0" onDone={(v) => finishRename(id, v)} />
        const twin = d?.path && names.indexOf(name) !== names.lastIndexOf(name) ? baseName(dirName(d.path)) : ''
        return (
          <div key={id} role="tab" aria-selected={on} tabIndex={-1} title={d?.path ?? name} draggable
            onDragStart={(e) => { dragged.current = id; e.dataTransfer.effectAllowed = 'move' }} onDragEnter={() => { if (dragged.current) moveTab(dragged.current, id) }} onDragOver={(e) => { if (dragged.current) e.preventDefault() }} onDragEnd={() => { dragged.current = null }}
            onPointerDown={(e) => { if (e.button === 0 && !(e.target as HTMLElement).closest('button')) activate(id) }} onDoubleClick={() => { if (d && !d.readOnly && !d.gone) startRename(id) }} onAuxClick={(e) => { if (e.button === 1) void closeTab(id) }} onContextMenu={(e) => onMenu(e, id)}
            className={cx('hover-row relative flex items-center gap-1.5 h-7.5 pl-2.5 pr-7 rounded-lg border max-w-56 shrink-0 text-[12.5px] transition-colors', on ? 'bg-well border-line text-ink' : 'border-transparent text-ink-3 hover:text-ink hover:bg-hover')}>
            {d ? <FileIcon name={d.name} size={14} /> : <ArrowsLeftRight size={12} className="shrink-0" />}
            <span className={cx('truncate', d?.gone && 'line-through')}>{name}</span>
            {twin && <span className="truncate text-[11.5px] text-ink-3">{twin}</span>}
            {d?.dirty && <span aria-label="Sin guardar" className="line-info absolute right-3 w-1.5 h-1.5 rounded-full bg-ink-2" />}
            <button type="button" tabIndex={-1} aria-label={`Cerrar ${name}`} onClick={() => void closeTab(id)} className={cx('absolute right-1.5 grid place-items-center w-[18px] h-[18px] rounded text-ink-3 hover:text-ink hover:bg-line', (!on || d?.dirty) && 'row-actions')}><X size={10} /></button>
          </div>
        )
      })}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

// ── Comparar con… ────────────────────────────────────────────────────────────

function CompareMenu({ d, onPick, onHistory }: { d: Doc; onPick: () => void; onHistory: () => void }): JSX.Element {
  const others = ed.recent.map((id) => ed.docs.get(id)).filter((x): x is Doc => !!x && x !== d).slice(0, 7)
  const disk = async (): Promise<void> => {
    const r = await call<{ content: string }>('editor:read-file', { path: d.path, tailLinesCount: -1 })
    compareWith(d, `${d.name} (en el disco)`, r.content)
  }
  const git = async (): Promise<void> => compareWith(d, `${d.name} (último commit)`, await call<string>('editor:git-head', d.path))
  return (
    <Menu items={[
      ...others.map((x, i) => ({ label: x.name, icon: File, hint: i ? undefined : 'Ctrl+Alt+C', onClick: () => compare(x.id, d.id) })),
      ...(others.length ? [null] : []),
      { label: 'Elegir archivos…', icon: FolderOpen, onClick: onPick },
      null,
      { label: 'Con lo guardado en el disco', icon: HardDrive, disabled: !d.path || !d.dirty, onClick: () => { disk().catch(toastError) } },
      { label: 'Con el último commit de git', icon: GitBranch, disabled: !d.path, onClick: () => { git().catch(toastError) } },
      { label: 'Con una versión anterior', icon: ClockCounterClockwise, disabled: !d.path, onClick: onHistory },
    ]} trigger={(p) => <Button {...p} icon={ArrowsLeftRight} className="h-7.5!">Comparar</Button>} />
  )
}

function PickDialog({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element {
  const [a, setA] = useState<string | null>(null)
  const [b, setB] = useState<string | null>(null)
  useEffect(() => { if (open) { const cur = activeDoc(); setB(cur?.id ?? null); setA(cur ? previousDoc(cur.id)?.id ?? null : null) } }, [open])
  const side = (label: string, value: string | null, set: (id: string) => void): JSX.Element => (
    <div>
      <p className="mb-1.5 font-medium">{label}</p>
      <div className="flex gap-1.5">
        <Select field className="flex-1" value={value} placeholder="Elegir uno de los abiertos" label={label} onChange={set} options={[...ed.docs.values()].filter((d) => d.readOnly !== 'version').map((d) => ({ id: d.id, label: d.name, hint: d.path ? dirName(d.path) : 'Sin guardar en el disco' }))} />
        <Button className="h-8.5!" onClick={() => { openDialog(true).then(([d]) => { if (d) set(d.id) }, toastError) }}>Examinar…</Button>
      </div>
    </div>
  )
  const ok = !!a && !!b && a !== b
  return (
    <Modal open={open} onClose={onClose} title="Comparar archivos" subtitle="Los dos se pueden editar mientras los comparás." width={480} onSubmit={() => { if (ok) { onClose(); compare(a, b) } }}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" disabled={!ok}>Comparar</Button></>}>
      <div className="flex flex-col gap-3.5">{side('Izquierda', a, setA)}{side('Derecha', b, setB)}</div>
    </Modal>
  )
}

// ── Versiones anteriores ─────────────────────────────────────────────────────

function History({ doc, onClose }: { doc: Doc | null; onClose: () => void }): JSX.Element {
  const [list, setList] = useState<HistoryEntry[] | null>(null)
  useEffect(() => {
    setList(null)
    if (doc?.path) call<HistoryEntry[]>('editor:history-list', doc.path, doc.state.doc.toString()).then(setList, (e) => { toastError(e); setList([]) })
  }, [doc])
  const open = async (h: HistoryEntry): Promise<void> => {
    const r = await call<{ content: string }>('editor:history-read', doc!.path, h.id)
    onClose()
    compareWith(doc!, `${doc!.name} (${ago(h.ts).toLowerCase()})`, r.content)
  }
  return (
    <Modal open={!!doc} onClose={onClose} title="Versiones anteriores" subtitle={doc ? `${doc.name}. Elegí una para compararla con la de ahora.` : ''} width={460}>
      <div className="max-h-[46vh] overflow-y-auto -mx-1">
        {list?.map((h) => (
          <button key={h.id} type="button" onClick={() => { open(h).catch(toastError) }} className="w-full flex items-center gap-3 h-10 px-2 rounded-lg text-left hover:bg-hover transition-colors">
            <span className="flex-1">{ago(h.ts)}</span>
            <span className="text-[12px] text-ink-3 tabular-nums">{h.added || h.removed ? [h.added && `${plural(h.added, 'línea agregada', 'líneas agregadas')}`, h.removed && `${plural(h.removed, 'quitada', 'quitadas')}`].filter(Boolean).join(', ') : 'Igual a la de ahora'}</span>
          </button>
        ))}
        {list && !list.length && <p className="py-8 text-center text-ink-3">Setto guarda una versión cada vez que grabás el archivo. Todavía no hay ninguna.</p>}
      </div>
    </Modal>
  )
}

// ── Avisos y barra de estado ─────────────────────────────────────────────────

function Notice({ d }: { d: Doc }): JSX.Element | null {
  const text = d.conflict ? 'Otro programa cambió este archivo mientras lo editabas.' : d.gone ? 'El archivo ya no está en el disco. Si guardás, se vuelve a crear.'
    : d.readOnly === 'binary' ? 'Parece un archivo binario: se muestra sólo para leer.' : d.readOnly === 'huge' ? 'Es muy grande: se muestra sólo el final, para leer.' : ''
  if (!text) return null
  return (
    <div role="alert" className="fade flex items-center gap-1.5 min-h-10 px-3 border-b border-line bg-amber-soft text-amber text-[12.5px] shrink-0">
      <span className="flex-1">{text}</span>
      {d.conflict && <>
        <Button className="h-7!" onClick={() => compareWith(d, `${d.name} (en el disco)`, d.conflict!.text)}>Comparar</Button>
        <Button className="h-7!" onClick={() => takeTheirs(d)}>Usar el del disco</Button>
        <Button className="h-7!" onClick={() => keepMine(d)}>Quedarme con el mío</Button>
      </>}
    </div>
  )
}

const BAR = 'h-6! px-1.5! bg-transparent! border-transparent! shadow-none! text-[12px]! font-normal! text-ink-3! hover:text-ink!'
function Status({ d }: { d: Doc }): JSX.Element {
  const s = d.state, r = s.selection.main, line = s.doc.lineAt(r.head)
  const picked = s.selection.ranges.reduce((n, x) => n + x.to - x.from, 0)
  return (
    <div className="flex items-center gap-0.5 h-8 px-2.5 border-t border-line text-[12px] text-ink-3 tabular-nums shrink-0">
      <span className="truncate">Línea {line.number} de {s.doc.lines.toLocaleString('es-AR')}, columna {r.head - line.from + 1}
        {s.selection.ranges.length > 1 ? ` · ${s.selection.ranges.length} cursores` : ''}{picked ? ` · ${plural(picked, 'carácter seleccionado', 'caracteres seleccionados')}` : ''}</span>
      <span className="flex-1" />
      <span className="px-1.5 whitespace-nowrap">{d.saving ? 'Guardando…' : d.dirty ? 'Sin guardar' : d.path && !d.readOnly ? 'Guardado' : ''}</span>
      <button type="button" aria-pressed={d.wrap} title="Alt+Z" onClick={() => setWrap(d, !d.wrap)} className={cx('btn', BAR, d.wrap && 'text-ink!')}>Ajustar líneas</button>
      <Select value={d.eol} label="Fin de línea" options={EOLS} className={BAR} onChange={(v) => { if (!d.readOnly) setMeta(d, { eol: v as EolKind }) }} />
      <Select value={d.encoding} label="Codificación" options={ENCODINGS} className={BAR} onChange={(v) => { if (!d.readOnly) setMeta(d, { encoding: v as FileEncoding }) }} />
      <Select value={d.lang} label="Lenguaje" options={LANG_OPTIONS} className={BAR} onChange={(v) => setLang(d, v as LangId)} />
    </div>
  )
}

// ── Líneas ───────────────────────────────────────────────────────────────────

/** Las líneas filtradas van a una pestaña nueva: el archivo no se toca. */
function FilterDialog({ doc, onClose }: { doc: Doc | null; onClose: () => void }): JSX.Element {
  const [text, setText] = useState(''), [keep, setKeep] = useState(true)
  const all = useMemo(() => doc?.state.doc.toString().split('\n') ?? [], [doc])
  const out = useMemo(() => (text.trim() ? filterLines(all, text, keep) : []), [all, text, keep])
  const run = (): void => { if (!doc || !out.length) return; onClose(); const x = newDoc(out.join('\n'), `${doc.name.replace(/(\.[^.]*)?$/, (e) => ` (filtrado)${e}`)}`); setLang(x, doc.lang) }
  return (
    <Modal open={!!doc} onClose={onClose} title="Filtrar líneas" subtitle="El resultado se abre en una pestaña nueva; el archivo no se toca." width={440} onSubmit={run}
      footer={<><span role="status" className="flex-1 text-[12.5px] text-ink-3">{text.trim() ? `${plural(out.length, 'línea', 'líneas')} de ${all.length.toLocaleString('es-AR')}` : ''}</span><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" disabled={!out.length}>Abrir</Button></>}>
      <Tabs value={keep ? 'with' : 'without'} onChange={(v) => setKeep(v === 'with')} label="Qué líneas dejar" items={[{ id: 'with', label: 'Las que contienen' }, { id: 'without', label: 'Las que no contienen' }]} />
      <div className="mt-3"><Field label="Texto" hint="Para buscar varios, separalos con |"><input className="field" autoFocus placeholder="error | timeout" value={text} onChange={(e) => setText(e.target.value)} /></Field></div>
    </Modal>
  )
}

/** Aplica a las líneas elegidas, o a todo el archivo si no hay nada seleccionado. */
function lines(d: Doc, run: (l: string[]) => string[]): void {
  const { doc, selection } = d.state, r = selection.main
  const from = r.empty ? 0 : doc.lineAt(r.from).from, to = r.empty ? doc.length : doc.lineAt(r.to).to
  apply(d, { changes: { from, to, insert: run(doc.sliceString(from, to).split('\n')).join('\n') } })
}
