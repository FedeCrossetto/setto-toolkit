import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowsClockwise, ArrowsInLineVertical, ArrowsLeftRight, CaretRight, ClipboardText, Copy, CopySimple, FilePlus, Folder, FolderOpen, FolderPlus, PencilSimple, Scissors, TerminalWindow, Trash, X, type Icon } from '@phosphor-icons/react'
import type { FileTreeNode } from '../../../src/plugins/file-editor/types'
import { useDebounced } from '../../lib/hooks'
import { call, errText } from '../../lib/ipc'
import { go } from '../../lib/nav'
import { Button, cx } from '../../ui'
import { confirm } from '../../ui/modal'
import { ContextMenu, type MenuAction } from '../../ui/popover'
import { toastError } from '../../ui/toast'
import { activeDoc, addFolders, baseName, compare, dirName, ed, moved, openPath, removeFolder, reveal, samePath } from './docs'
import { copyText, FileIcon, NameInput } from './files'

const OPEN_KEY = 'setto2:editor-dirs'
const loadOpen = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]') as string[]) } catch { return new Set() } }
type Mark = 'M' | 'A' | 'D'
interface Creating { dir: string; isDir: boolean }
interface Tree {
  opened: Set<string>; toggle: (p: string, on?: boolean) => void; tick: number; menu: (e: React.MouseEvent, n: FileTreeNode, root: boolean) => void
  renaming: string | null; rename: (n: FileTreeNode, name: string | null) => Promise<void>
  creating: Creating | null; create: (name: string | null) => Promise<void>; start: (dir: string, isDir: boolean) => void
  marks: Record<string, Mark>; touched: Set<string>; cut: string | null
  over: string | null; setOver: (p: string | null) => void; drop: (dir: string, copy: boolean) => void; drag: (p: string | null) => void
  collapse: (root: string) => void; refresh: () => void
}
const within = (dir: string, p: string): boolean => samePath(dir, p) || p.toLowerCase().startsWith(dir.toLowerCase().replace(/\\?$/, '\\'))
/** Archivo o carpeta elegidos para pegar en otro lado. */
let clip: { path: string; cut: boolean } | null = null

export function Folders(): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const dragged = useRef<string | null>(null)
  const [opened, setOpened] = useState(loadOpen)
  const [tick, setTick] = useState(0)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuAction | null)[] } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [creating, setCreating] = useState<Creating | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [cut, setCut] = useState<string | null>(null)
  const [marks, setMarks] = useState<Record<string, Mark>>({})
  const refresh = (): void => setTick((n) => n + 1)
  useEffect(() => {
    window.addEventListener('focus', refresh); window.addEventListener('setto:files', refresh)
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('setto:files', refresh) }
  }, [])
  useEffect(() => localStorage.setItem(OPEN_KEY, JSON.stringify([...opened].slice(-300))), [opened])
  const toggle = (p: string, on?: boolean): void => setOpened((s) => { const n = new Set(s); if (on ?? !n.has(p)) n.add(p); else n.delete(p); return n })
  const focusRow = (p: string): void => {
    // La fila puede tardar en aparecer: su carpeta se está leyendo.
    let left = 40
    const was = document.activeElement
    const go = (): void => {
      const el = [...box.current?.querySelectorAll<HTMLElement>('[data-node]') ?? []].find((x) => samePath(x.dataset['node']!, p))
      if (el) {
        el.scrollIntoView({ block: 'nearest' })
        // Si mientras tanto fuiste a otro lado, no te saca de ahí.
        const now = document.activeElement
        if (!now || now === document.body || now === was || now.hasAttribute('data-node')) el.focus({ preventScroll: true })
      } else if (left--) setTimeout(go, 50)
    }
    requestAnimationFrame(go)
  }

  // ── Git: lo cambiado y lo nuevo de las carpetas a la vista ──
  const shown = useMemo(() => [...opened].filter((d) => ed.folders.some((f) => within(f, d))), [opened, ed.folders])
  const saved = [...ed.docs.values()].filter((d) => d.path && !d.dirty).length
  const key = useDebounced(`${shown.join('|')}#${tick}#${saved}`, 500)
  useEffect(() => {
    if (!shown.length) { setMarks({}); return }
    let alive = true
    call<Record<string, Mark>>('editor:git-status', shown).then((m) => { if (alive) setMarks(m) }, () => undefined)
    return () => { alive = false }
  }, [key])
  const touched = useMemo(() => {
    const s = new Set<string>()
    for (const p of Object.keys(marks)) for (let d = dirName(p); d !== dirName(d) && !s.has(d); d = dirName(d)) s.add(d)
    return s
  }, [marks])

  // ── Mostrar un archivo en el árbol ──
  const wanted = ed.reveal
  useEffect(() => {
    if (!wanted) return
    reveal(null)
    const root = ed.folders.filter((f) => within(f, wanted)).sort((a, b) => b.length - a.length)[0]
    if (!root) return
    setOpened((s) => { const n = new Set(s); for (let d = dirName(wanted); d.length >= root.length; d = dirName(d)) { n.add(d); if (samePath(d, root)) { n.add(root); break } } return n })
    focusRow(wanted)
  }, [wanted])

  // ── Acciones ──
  const move = async (from: string, to: string): Promise<void> => {
    await call('editor:rename', from, to)
    setOpened((s) => new Set([...s].map((p) => (within(from, p) ? to + p.slice(from.length) : p))))
    if (clip && within(from, clip.path)) { clip = null; setCut(null) }
    moved(from, to); refresh(); focusRow(to)
  }
  const rename = async (n: FileTreeNode, name: string | null): Promise<void> => {
    if (name) await move(n.path, `${dirName(n.path)}\\${name}`); else focusRow(n.path)
    setRenaming(null)
  }
  const start = (dir: string, isDir: boolean): void => { toggle(dir, true); setCreating({ dir, isDir }) }
  const create = async (name: string | null): Promise<void> => {
    if (name && creating) {
      const p = `${creating.dir}\\${name}`
      await call(creating.isDir ? 'editor:create-dir' : 'editor:create-file', p)
      refresh()
      if (creating.isDir) focusRow(p); else await openPath(p)
    }
    setCreating(null)
  }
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
  const copyTo = async (from: string, dir: string): Promise<string> => { const to = await call<string>('editor:copy', from, dir); toggle(dir, true); refresh(); focusRow(to); return to }
  const take = (p: string, isCut: boolean): void => { clip = { path: p, cut: isCut }; setCut(isCut ? p : null) }
  const paste = (dir: string): void => {
    if (!clip) return
    const { path, cut: isCut } = clip
    if (!isCut) { copyTo(path, dir).catch(toastError); return }
    if (samePath(dirName(path), dir)) return
    toggle(dir, true); move(path, `${dir}\\${baseName(path)}`).then(() => { clip = null; setCut(null) }).catch(toastError)
  }
  const drop = (dir: string, copy: boolean): void => {
    const from = dragged.current
    dragged.current = null; setOver(null)
    if (!from || (!copy && samePath(dirName(from), dir)) || within(from, dir)) return
    if (copy) { copyTo(from, dir).catch(toastError); return }
    void confirm({ title: `¿Mover ${baseName(from)}?`, message: `Pasa a la carpeta ${baseName(dir)}.`, confirmLabel: 'Mover' }).then((ok) => { if (ok) { toggle(dir, true); move(from, `${dir}\\${baseName(from)}`).catch(toastError) } })
  }

  const onMenu = (e: React.MouseEvent, n: FileTreeNode, root: boolean): void => {
    e.preventDefault()
    const dir = n.isDir ? n.path : dirName(n.path), cur = activeDoc()
    const base = ed.folders.filter((f) => within(f, n.path)).sort((a, b) => b.length - a.length)[0] ?? dir
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: 'Nuevo archivo', icon: FilePlus, onClick: () => start(dir, false) }, { label: 'Nueva carpeta', icon: FolderPlus, onClick: () => start(dir, true) }, null,
      ...(root ? [] : [
        { label: 'Cambiar el nombre', icon: PencilSimple, hint: 'F2', onClick: () => setRenaming(n.path) },
        { label: 'Duplicar', icon: CopySimple, onClick: () => { copyTo(n.path, dirName(n.path)).catch(toastError) } },
        { label: 'Cortar', icon: Scissors, hint: 'Ctrl+X', onClick: () => take(n.path, true) },
        { label: 'Copiar', icon: Copy, hint: 'Ctrl+C', onClick: () => take(n.path, false) },
      ]),
      { label: clip ? `Pegar ${baseName(clip.path)}` : 'Pegar', icon: ClipboardText, hint: 'Ctrl+V', disabled: !clip, onClick: () => paste(dir) }, null,
      ...(!n.isDir && cur && !(cur.path && samePath(cur.path, n.path)) ? [{ label: `Comparar con ${cur.name}`, icon: ArrowsLeftRight, onClick: () => { void openPath(n.path, { stay: true }).then((d) => { if (d) compare(cur.id, d.id) }) } }] : []),
      { label: 'Copiar la ruta', onClick: () => copyText(n.path, 'Ruta copiada') },
      ...(root ? [] : [{ label: 'Copiar la ruta desde la carpeta', onClick: () => copyText(n.path.slice(base.length).replace(/^\\/, ''), 'Ruta copiada') }]),
      { label: 'Mostrar en el Explorador', icon: FolderOpen, onClick: () => { call('editor:reveal', n.path).catch(toastError) } },
      { label: 'Abrir una consola acá', icon: TerminalWindow, onClick: () => go('terminal', 'open-here', dir) }, null,
      root ? { label: 'Quitar de la lista', icon: X, onClick: () => removeFolder(n.path) } : { label: 'Borrar', icon: Trash, hint: 'Supr', danger: true, onClick: () => void remove(n) },
    ] })
  }

  /** Teclado sobre la fila que tiene el foco. */
  const onKey = (e: React.KeyboardEvent): void => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-node]')
    if (!el || e.target !== el) return
    const path = el.dataset['node']!, isDir = el.dataset['dir'] === '1', root = el.dataset['root'] === '1', n = { name: baseName(path), path, isDir }
    const rows = [...box.current!.querySelectorAll<HTMLElement>('[data-node]')], i = rows.indexOf(el), on = opened.has(path)
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase()
    const run = ((): (() => void) | null | undefined => {
      if (mod) return e.altKey || e.shiftKey ? null : k === 'c' && !root ? () => take(path, false) : k === 'x' && !root ? () => take(path, true) : k === 'v' && clip ? () => paste(isDir ? path : dirName(path)) : null
      if (e.altKey) return null
      return ({
        arrowdown: () => rows[i + 1]?.focus(), arrowup: () => rows[i - 1]?.focus(), home: () => rows[0]?.focus(), end: () => rows.at(-1)?.focus(),
        arrowright: () => { if (isDir && !on) toggle(path, true); else if (isDir) rows[i + 1]?.focus() },
        arrowleft: () => { if (isDir && on) toggle(path, false); else rows.find((r) => samePath(r.dataset['node']!, dirName(path)))?.focus() },
        f2: root ? undefined : () => setRenaming(path), delete: root ? undefined : () => void remove(n),
        escape: cut ? () => { clip = null; setCut(null) } : undefined,
      } as Record<string, (() => void) | undefined>)[k]
    })()
    if (run) { e.preventDefault(); e.stopPropagation(); run() }
  }

  const tree: Tree = {
    opened, toggle, tick, menu: onMenu, renaming, rename, creating, create, start, marks, touched, cut, over, setOver, drop, refresh, drag: (p) => { dragged.current = p; if (!p) setOver(null) },
    collapse: (r) => setOpened((s) => new Set([...s].filter((p) => samePath(p, r) || !within(r, p)))),
  }
  return (
    <>
      <div ref={box} role="tree" aria-label="Carpetas" onKeyDown={onKey}>
        {ed.folders.map((f) => <Node key={f} n={{ name: baseName(f) || f, path: f, isDir: true }} depth={0} t={tree} root />)}
      </div>
      <Button icon={FolderPlus} className={cx('w-full', ed.folders.length ? 'mt-2 btn-ghost! justify-start! px-2!' : 'mt-1')} onClick={() => { addFolders().catch(toastError) }}>Agregar carpeta</Button>
      {!ed.folders.length && <p className="px-2 pt-3 text-center text-[12px] text-ink-3">Con una carpeta abierta podés buscar en todos sus archivos y abrirlos con Ctrl+P.</p>}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </>
  )
}

const ROW = 'group relative w-full flex items-center gap-1.5 h-[26px] pr-2 rounded-md text-left text-[12.5px] outline-none transition-colors'
/** Líneas finas que muestran de qué carpeta cuelga cada fila. */
const Guides = ({ depth }: { depth: number }): JSX.Element => <>{Array.from({ length: depth }, (_, i) => <span key={i} aria-hidden className="w-3 shrink-0 self-stretch border-l border-line translate-x-[13px]" />)}</>
const MARK: Record<'M' | 'A', [string, string]> = { M: ['text-amber', 'Modificado, sin confirmar en git'], A: ['text-green', 'Nuevo, todavía no está en git'] }

function Node({ n, depth, t, root = false, fresh = false }: { n: FileTreeNode; depth: number; t: Tree; root?: boolean; /** Adentro de una carpeta que git todavía no sigue. */ fresh?: boolean }): JSX.Element {
  const on = n.isDir && t.opened.has(n.path), low = n.path.toLowerCase()
  const [kids, setKids] = useState<FileTreeNode[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!on) return
    let alive = true
    call<FileTreeNode[]>('editor:list-dir', n.path).then((l) => { if (alive) { setKids(l); setError('') } }, (e: unknown) => { if (alive) setError(errText(e)) })
    return () => { alive = false }
  }, [on, n.path, t.tick])
  const cur = activeDoc()?.path, here = !n.isDir && !!cur && samePath(cur, n.path)
  const own = t.marks[low], mark = fresh || own === 'A' ? 'A' : own === 'M' ? 'M' : null
  const dir = n.isDir ? n.path : dirName(n.path), target = n.isDir && t.over === n.path
  const adding = on && t.creating && samePath(t.creating.dir, n.path) ? t.creating : null
  const icon = n.isDir ? (on ? <FolderOpen size={15} weight="fill" className="shrink-0 text-ink-2" /> : <Folder size={15} weight="fill" className="shrink-0 text-ink-3" />) : <FileIcon name={n.name} />
  return (
    <>
      {t.renaming === n.path ? (
        <div className={cx(ROW, 'pl-1.5')}><Guides depth={depth} /><span className="w-2.5 shrink-0" />{icon}<NameInput value={n.name} label="Nombre nuevo" className="flex-1 min-w-0 h-6!" onDone={(v) => t.rename(n, v)} /></div>
      ) : (
        <div className={cx('relative', root && 'hover-row sticky top-0 z-[2] bg-canvas')}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('text/setto-file')) { e.preventDefault(); e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move'; t.setOver(dir) } }}
          onDrop={(e) => { if (e.dataTransfer.types.includes('text/setto-file')) { e.preventDefault(); e.stopPropagation(); t.drop(dir, e.ctrlKey) } }}>
          <button type="button" role="treeitem" aria-level={depth + 1} aria-selected={here} aria-expanded={n.isDir ? on : undefined} data-node={n.path} data-dir={n.isDir ? '1' : undefined} data-root={root ? '1' : undefined} title={n.path}
            draggable={!root} onDragStart={(e) => { e.dataTransfer.setData('text/setto-file', '1'); e.dataTransfer.effectAllowed = 'copyMove'; t.drag(n.path) }} onDragEnd={() => t.drag(null)}
            onContextMenu={(e) => { e.currentTarget.focus(); t.menu(e, n, root) }} onClick={() => { if (n.isDir) t.toggle(n.path); else void openPath(n.path) }}
            className={cx(ROW, 'pl-1.5', here ? 'bg-well text-ink font-medium' : 'text-ink-2 hover:bg-hover hover:text-ink focus-visible:bg-hover focus-visible:text-ink', 'focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-blue/60',
              root && 'h-[30px]! font-semibold text-ink! pr-[78px]!', target && 'bg-blue-soft! text-ink!', t.cut && samePath(t.cut, n.path) && 'opacity-50')}>
            <Guides depth={depth} />
            {n.isDir ? <CaretRight size={10} weight="bold" className={cx('shrink-0 text-ink-3 transition-transform duration-150', on && 'rotate-90')} /> : <span className="w-2.5 shrink-0" />}
            {icon}
            <span className={cx('flex-1 truncate', mark && !here && MARK[mark][0])}>{n.name}</span>
            {mark && !n.isDir ? <span title={MARK[mark][1]} aria-label={MARK[mark][1]} className={cx('shrink-0 text-[10.5px] font-semibold', MARK[mark][0])}>{mark === 'A' ? 'N' : 'M'}</span>
              : n.isDir && !root && !on && (mark || t.touched.has(low)) && <span title="Tiene cambios sin confirmar" aria-label="Tiene cambios sin confirmar" className={cx('shrink-0 w-1.5 h-1.5 rounded-full', mark === 'A' ? 'bg-green' : 'bg-amber')} />}
          </button>
          {root && (
            <span className="row-actions absolute right-1 top-0.5 flex">
              <Act icon={FilePlus} label="Nuevo archivo" onClick={() => t.start(n.path, false)} /><Act icon={ArrowsInLineVertical} label="Cerrar las carpetas de adentro" onClick={() => t.collapse(n.path)} /><Act icon={ArrowsClockwise} label="Volver a leer" onClick={t.refresh} />
            </span>
          )}
        </div>
      )}
      {on && (
        <div role="group" className="tree-in">
          {adding && <div className={cx(ROW, 'pl-1.5')}><Guides depth={depth + 1} /><span className="w-2.5 shrink-0" />{adding.isDir ? <Folder size={15} weight="fill" className="shrink-0 text-ink-3" /> : <FilePlus size={15} className="shrink-0 text-ink-3" />}<NameInput value="" label={adding.isDir ? 'Nombre de la carpeta' : 'Nombre del archivo'} className="flex-1 min-w-0 h-6!" onDone={t.create} /></div>}
          {kids?.map((k) => <Node key={k.path} n={k} depth={depth + 1} t={t} fresh={mark === 'A'} />)}
          {kids && !kids.length && !adding && !error && <p className={cx(ROW, 'pl-1.5 text-ink-3')}><Guides depth={depth + 1} /><span className="pl-4">Vacía</span></p>}
          {error && <p className="pl-8 py-1 text-[12px] text-red">No se pudo leer: {error}</p>}
        </div>
      )}
    </>
  )
}
const Act = ({ icon: I, label, onClick }: { icon: Icon; label: string; onClick: () => void }): JSX.Element => <button type="button" tabIndex={-1} aria-label={label} title={label} onClick={onClick} className="grid place-items-center w-6 h-6.5 rounded text-ink-3 hover:text-ink"><I size={13} /></button>
