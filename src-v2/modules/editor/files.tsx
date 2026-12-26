import { useRef, useState } from 'react'
import { ArrowsLeftRight, Copy, Crosshair, File, FileCode, FileCSharp, FileCss, FileHtml, FileImage, FileJs, FilePdf, FileSql, FileText, FileTs, FileXls, FileZip, FolderOpen, GearSix, PencilSimple, StackSimple, TerminalWindow, X, type Icon } from '@phosphor-icons/react'
import { call, errText } from '../../lib/ipc'
import { go } from '../../lib/nav'
import { cx } from '../../ui'
import type { MenuAction } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { activeDoc, closeMany, closeTab, compare, dirName, ed, inFolders, openPath, previousDoc, renameDoc, reveal, startRename } from './docs'
import { badName, kindOf } from './names'

const ICONS: Record<string, [Icon, string]> = {
  cs: [FileCSharp, 'text-blue'], code: [FileCode, 'text-blue'], sql: [FileSql, 'text-amber'], xml: [FileCode, 'text-green'], html: [FileHtml, 'text-green'], js: [FileJs, 'text-amber'], ts: [FileTs, 'text-blue'],
  css: [FileCss, 'text-blue'], data: [GearSix, 'text-ink-3'], text: [FileText, 'text-ink-3'], image: [FileImage, 'text-green'], shell: [TerminalWindow, 'text-ink-3'], zip: [FileZip, 'text-ink-3'],
  pdf: [FilePdf, 'text-red'], sheet: [FileXls, 'text-green'], solution: [StackSimple, 'text-blue'],
}
export function FileIcon({ name, size = 15 }: { name: string; size?: number }): JSX.Element {
  const [I, tone] = ICONS[kindOf(name)] ?? [File, 'text-ink-3']
  return <I size={size} weight="fill" className={cx('shrink-0', tone)} />
}

export const copyText = (t: string, what: string): void => { navigator.clipboard.writeText(t).then(() => toast(what), toastError) }

/** Nombre que se edita en el lugar: Enter o clic afuera acepta, Esc cancela. Si no se puede, queda abierto. */
export function NameInput({ value, label, className, onDone }: { value: string; label: string; className?: string; /** null = no cambió nada */ onDone: (name: string | null) => Promise<void> | void }): JSX.Element {
  const done = useRef(false)
  const [bad, setBad] = useState(false)
  const finish = (raw: string | null, blur = false): void => {
    if (done.current) return
    const name = raw?.trim() ?? null
    const next = name === value || (blur && !name) ? null : name
    const why = next === null ? null : badName(next)
    if (why && !blur) { setBad(true); toast(why, 'error'); return }
    done.current = true
    void (async () => {
      try { await onDone(why ? null : next) } catch (e) {
        toast(errText(e), 'error')
        if (blur) await onDone(null); else { done.current = false; setBad(true) }
      }
    })()
  }
  return (
    <input autoFocus spellCheck={false} aria-label={label} aria-invalid={bad} defaultValue={value} className={cx('field px-1.5! rounded-md! text-[12.5px]!', bad && 'border-red!', className)}
      onFocus={(e) => { const dot = e.target.value.lastIndexOf('.'); e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length) }}
      onChange={() => setBad(false)} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}
      // Al pasar a otro programa la ventana pierde el foco, pero se sigue editando.
      onBlur={(e) => { if (document.hasFocus()) finish(e.target.value, true) }}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(e.currentTarget.value) } else if (e.key === 'Escape') { e.preventDefault(); finish(null) } }} />
  )
}

/** Al terminar de cambiar el nombre de un archivo abierto, se sigue escribiendo donde estabas. */
export async function finishRename(id: string, name: string | null): Promise<void> {
  const d = ed.docs.get(id)
  if (name && d) await renameDoc(d, name)
  startRename(null)
  requestAnimationFrame(() => activeDoc()?.view?.focus())
}

/** Menú de un archivo abierto: el mismo en las pestañas y en la lista. */
export function docMenu(id: string, where: 'tab' | 'open', onReveal: () => void): (MenuAction | null)[] {
  const d = ed.docs.get(id), cur = activeDoc(), p = d?.path
  const other = cur && cur.id !== id ? cur : previousDoc(id)
  return [
    ...(d ? [
      { label: 'Cambiar el nombre', icon: PencilSimple, hint: 'F2', disabled: !!d.readOnly || d.gone, onClick: () => startRename(id, where) },
      ...(p ? [{ label: 'Duplicar', icon: Copy, disabled: d.gone, onClick: () => { void call<string>('editor:copy', p, dirName(p)).then((to) => { filesChanged(); return openPath(to) }).catch(toastError) } }] : []),
      { label: other ? `Comparar con ${other.name}` : 'Comparar', icon: ArrowsLeftRight, disabled: !other, onClick: () => { if (other) compare(other.id, id) } }, null,
    ] : []),
    { label: 'Cerrar', icon: X, hint: 'Ctrl+W', onClick: () => void closeTab(id) },
    { label: 'Cerrar las demás', disabled: ed.tabs.length < 2, onClick: () => void closeMany(ed.tabs.filter((x) => x !== id)) },
    { label: 'Cerrar las de la derecha', disabled: ed.tabs.indexOf(id) === ed.tabs.length - 1, onClick: () => void closeMany(ed.tabs.slice(ed.tabs.indexOf(id) + 1)) },
    { label: 'Cerrar las guardadas', onClick: () => void closeMany(ed.tabs.filter((x) => !ed.docs.get(x)?.dirty)) },
    ...(p ? [null,
      { label: 'Copiar la ruta', onClick: () => copyText(p, 'Ruta copiada') },
      { label: 'Copiar el nombre', onClick: () => copyText(d!.name, 'Nombre copiado') },
      { label: 'Mostrar en el árbol', icon: Crosshair, disabled: !inFolders(p), onClick: () => { onReveal(); reveal(p) } },
      { label: 'Mostrar en el Explorador', icon: FolderOpen, onClick: () => { call('editor:reveal', p).catch(toastError) } },
      { label: 'Abrir una consola acá', icon: TerminalWindow, onClick: () => go('terminal', 'open-here', dirName(p)) },
    ] : []),
  ]
}

/** Setto cambió algo en el disco: el árbol se vuelve a leer. */
export const filesChanged = (): void => { window.dispatchEvent(new Event('setto:files')) }
