import { useRef, useState } from 'react'
import { Check, Palette } from '@phosphor-icons/react'
import { cx, IconButton } from '../../ui'
import { Popover } from '../../ui/popover'

/** Color de los detalles de Consultas SQL. Los valores de cada uno, en claro y en oscuro, están en styles.css (`data-accent`). */
const ACCENTS = [{ id: 'tinta', label: 'Neutro' }, { id: 'lila', label: 'Lila' }, { id: 'rosa', label: 'Rosa' }, { id: 'amarillo', label: 'Amarillo' }]
const KEY = 'setto2:sql-accent'
/** El elegido, para las ventanas que se dibujan fuera del panel SQL. */
export const savedAccent = (): string => ACCENTS.find((a) => a.id === localStorage.getItem(KEY))?.id ?? 'tinta'

export function useAccent(): [string, (id: string) => void] {
  const [accent, set] = useState(savedAccent)
  return [accent, (id) => { localStorage.setItem(KEY, id); set(id) }]
}

export function AccentPicker({ value, onChange }: { value: string; onChange: (id: string) => void }): JSX.Element {
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <IconButton ref={btn} icon={Palette} label="Color de esta sección" aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <Popover anchor={btn} align="end" onClose={() => setOpen(false)}>
          <div role="radiogroup" aria-label="Color de esta sección" className="flex gap-1 p-1">
            {ACCENTS.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={value === a.id} data-accent={a.id} onClick={() => onChange(a.id)}
                className={cx('w-[68px] py-2 rounded-[9px] flex flex-col items-center gap-1.5 text-[11.5px] transition-colors', value === a.id ? 'bg-accent-soft font-medium' : 'hover:bg-hover text-ink-2')}>
                <span className="grid place-items-center w-6 h-6 rounded-full bg-accent text-(--btn-ink)">{value === a.id && <Check size={13} weight="bold" />}</span>{a.label}
              </button>
            ))}
          </div>
        </Popover>
      )}
    </>
  )
}
