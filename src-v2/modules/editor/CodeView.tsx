import { useEffect, useRef, useState } from 'react'
import { toggleComment } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ClipboardText, Copy, MagnifyingGlass, Scissors } from '@phosphor-icons/react'
import { cx } from '../../ui'
import { ContextMenu, type MenuAction } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import type { Doc } from './docs'
import { parts } from './setup'

/**
 * Pantalla de un archivo abierto. El estado queda en `doc`: al volver a la pestaña siguen
 * el cursor, el deshacer y el lugar donde estabas. `extra` sólo vive mientras se muestra.
 */
export function CodeView({ doc, extra, focus, onView, className, actions = [] }: {
  doc: Doc; extra?: Extension; focus: boolean; onView?: (v: EditorView | null) => void; className?: string; /** Se agregan al menú del botón derecho. */ actions?: (MenuAction | null)[]
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuAction | null)[] } | null>(null)
  useEffect(() => {
    if (extra) doc.state = doc.state.update({ effects: parts.compare.reconfigure(extra) }).state
    const v = new EditorView({ parent: host.current!, state: doc.state, scrollTo: (doc.scroll ?? undefined) as never })
    doc.view = v
    onView?.(v)
    if (focus) v.focus()
    return () => {
      onView?.(null)
      doc.scroll = v.scrollSnapshot()
      if (extra) doc.state = v.state.update({ effects: parts.compare.reconfigure([]) }).state
      doc.view = null
      v.destroy()
    }
    // `extra` y `focus` cuentan sólo al montar.
  }, [doc])
  const onMenu = (e: React.MouseEvent): void => {
    const v = doc.view
    if (!v || !(e.target as HTMLElement).closest('.cm-content, .cm-gutters')) return
    e.preventDefault()
    // Con el clic afuera de lo elegido, el cursor va a donde se hizo clic.
    const at = v.posAtCoords({ x: e.clientX, y: e.clientY })
    if (at !== null && !v.state.selection.ranges.some((r) => !r.empty && at >= r.from && at <= r.to)) v.dispatch({ selection: { anchor: at } })
    const picked = v.state.selection.ranges.filter((r) => !r.empty).map((r) => v.state.sliceDoc(r.from, r.to)).join('\n')
    const then = (f: () => void) => () => { v.focus(); f() }
    const copy = (): Promise<void> => navigator.clipboard.writeText(picked)
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: 'Cortar', icon: Scissors, hint: 'Ctrl+X', disabled: !picked || !!doc.readOnly, onClick: then(() => { copy().then(() => v.dispatch(v.state.replaceSelection(''), { userEvent: 'delete.cut' }), toastError) }) },
      { label: 'Copiar', icon: Copy, hint: 'Ctrl+C', disabled: !picked, onClick: then(() => { copy().then(() => toast('Texto copiado'), toastError) }) },
      { label: 'Pegar', icon: ClipboardText, hint: 'Ctrl+V', disabled: !!doc.readOnly, onClick: then(() => { navigator.clipboard.readText().then((t) => { if (t) v.dispatch(v.state.replaceSelection(t), { userEvent: 'input.paste', scrollIntoView: true }) }, toastError) }) },
      { label: 'Seleccionar todo', hint: 'Ctrl+A', onClick: then(() => v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } })) }, null,
      { label: 'Buscar', icon: MagnifyingGlass, hint: 'Ctrl+F', onClick: then(() => { openSearchPanel(v) }) },
      { label: 'Comentar', hint: 'Ctrl+/', disabled: !!doc.readOnly, onClick: then(() => { toggleComment(v) }) },
      ...actions,
    ] })
  }
  return <><div ref={host} onContextMenu={onMenu} className={cx('code selectable', className)} aria-label={doc.name} />{menu && <ContextMenu {...menu} onClose={() => { setMenu(null); requestAnimationFrame(() => { if (document.activeElement === document.body) doc.view?.focus() }) }} />}</>
}
