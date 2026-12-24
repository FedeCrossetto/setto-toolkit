import { useRef, useState } from 'react'
import { cx } from '../../ui'

type Move = [down: number, right: number]

/** Editor de una celda. `onDone` devuelve por qué no sirve el valor, o null si lo tomó. */
export function CellInput({ initial, label, right, onText, onDone, onCancel, onSave }: {
  /** Ctrl+S con la celda en edición: la toma y guarda */
  onSave: () => void
  initial: string; label: string; right: boolean; onText: (t: string) => void; onDone: (text: string, move: Move | null) => string | null; onCancel: (why?: string) => void
}): JSX.Element {
  const [text, setText] = useState(initial)
  const [bad, setBad] = useState<string | null>(null)
  const over = useRef(false)
  const done = (move: Move | null): void => {
    if (over.current) return
    const why = onDone(text, move)
    if (!why) over.current = true
    // Al salir con un valor que no sirve no se puede dejar el cursor atrapado: queda como estaba.
    else if (!move) { over.current = true; onCancel(why) }
    else setBad(why)
  }
  return (
    <span className="relative block h-full">
      <input ref={(el) => { if (el && document.activeElement !== el) { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length) } }} value={text} aria-label={label} aria-invalid={!!bad} placeholder="NULL" spellCheck={false}
        onChange={(e) => { setText(e.target.value); onText(e.target.value); setBad(null) }} onBlur={() => done(null)} onMouseDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // F5 ejecuta también desde acá: primero se toma lo escrito.
          if (e.key === 'F5') { done(null); return }
          e.stopPropagation()
          if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); done([0, 0]); if (over.current) onSave() }
          if (e.key === 'Enter') { e.preventDefault(); done([e.shiftKey ? -1 : 1, 0]) }
          if (e.key === 'Tab') { e.preventDefault(); done([0, e.shiftKey ? -1 : 1]) }
          if (e.key === 'Escape') { e.preventDefault(); over.current = true; onCancel() }
        }}
        className={cx('w-full h-full px-2.5 bg-card outline-none', right && 'text-right tabular-nums', bad ? 'shadow-[inset_0_0_0_1.5px_var(--red)]' : 'shadow-[inset_0_0_0_1.5px_var(--accent)]')} />
      {bad && <span role="alert" className="absolute left-0 top-full z-[3] mt-1 w-max max-w-72 whitespace-normal rounded-lg border border-line bg-card px-2.5 py-1.5 text-left text-[12px] leading-[1.4] text-red shadow-card">{bad}</span>}
    </span>
  )
}
