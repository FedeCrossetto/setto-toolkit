import { useEffect, useRef } from 'react'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { cx } from '../../ui'
import type { Doc } from './docs'
import { parts } from './setup'

/**
 * Pantalla de un archivo abierto. El estado queda en `doc`: al volver a la pestaña siguen
 * el cursor, el deshacer y el lugar donde estabas. `extra` sólo vive mientras se muestra.
 */
export function CodeView({ doc, extra, focus, onView, className }: {
  doc: Doc; extra?: Extension; focus: boolean; onView?: (v: EditorView | null) => void; className?: string
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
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
  return <div ref={host} className={cx('code selectable', className)} aria-label={doc.name} />
}
