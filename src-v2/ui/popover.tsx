import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { CaretDown, Check, type Icon } from '@phosphor-icons/react'
import { cx, SearchInput } from '.'

/** Panel flotante anclado a un botón. Se cierra con Esc, clic afuera o al cambiar el tamaño de la ventana. */
export function Popover({ anchor, onClose, children, width, align = 'start' }: {
  anchor: RefObject<HTMLElement>; onClose: () => void; children: ReactNode; width?: number; align?: 'start' | 'end'
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null)

  useLayoutEffect(() => {
    const a = anchor.current?.getBoundingClientRect()
    const p = ref.current
    if (!a || !p) return
    const w = p.offsetWidth, h = p.offsetHeight
    const up = a.bottom + 6 + h > window.innerHeight - 8 && a.top - 6 - h > 8
    const left = align === 'end' ? a.right - w : a.left
    setPos({ left: Math.max(8, Math.min(left, window.innerWidth - w - 8)), top: up ? a.top - 6 - h : a.bottom + 6, up })
  }, [anchor, align])

  useEffect(() => {
    const down = (e: PointerEvent): void => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !anchor.current?.contains(t)) close.current()
    }
    // En captura: Esc cierra el panel y no el diálogo que tenga detrás.
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation(); e.preventDefault(); close.current(); anchor.current?.focus()
    }
    const resize = (): void => close.current()
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', resize)
    }
  }, [anchor])

  return createPortal(
    <div ref={ref} data-popover style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width, visibility: pos ? 'visible' : 'hidden', transformOrigin: pos?.up ? 'bottom' : 'top' }}
      className="fixed z-[80] min-w-44 max-w-80 p-1 rounded-[11px] bg-card border border-line shadow-pop animate-[pop_.18s_var(--ease)]">
      {children}
    </div>, document.body)
}

/** Flechas y Enter dentro de una lista de botones. */
function moveFocus(e: React.KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-item]')]
  if (!items.length) return
  e.preventDefault()
  const i = items.indexOf(document.activeElement as HTMLElement)
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
}

const ITEM = 'w-full flex items-center gap-2 h-8 px-2 rounded-[7px] text-left text-[12.5px] outline-none hover:bg-hover focus-visible:bg-hover focus:bg-hover disabled:opacity-45'

export interface Option { id: string; label: string; hint?: string; badge?: ReactNode; /** Marca antes del nombre */ dot?: ReactNode }

export function Select({ value, options, onChange, placeholder, label, className, field, icon: I, footer }: {
  value: string | null; options: Option[]; onChange: (id: string) => void; placeholder?: string; label: string; className?: string
  /** Aspecto de campo de formulario (ancho completo) */
  field?: boolean; icon?: Icon; footer?: (close: () => void) => ReactNode
}): JSX.Element {
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const current = options.find((o) => o.id === value)
  const searchable = options.length > 8
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(t)) : options
  }, [options, q])
  useEffect(() => {
    if (!open) { setQ(''); return }
    if (!searchable) list.current?.querySelector<HTMLElement>('[aria-selected="true"], [data-item]')?.focus()
  }, [open, searchable])
  const pick = (id: string): void => { onChange(id); setOpen(false); btn.current?.focus() }
  return (
    <>
      <button ref={btn} type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} title={current?.hint}
        onClick={() => setOpen((v) => !v)}
        className={cx(field ? 'field flex items-center gap-2 text-left' : 'btn btn-outline', 'min-w-0', className)}>
        {I && <I size={14} className="text-ink-3 shrink-0" />}
        {current?.dot}
        <span className={cx('truncate', field && 'flex-1', !current && 'text-ink-3')}>{current?.label ?? placeholder ?? label}</span>
        {current?.badge}
        <CaretDown size={11} className="text-ink-3 shrink-0" />
      </button>
      {open && (
        <Popover anchor={btn} onClose={() => setOpen(false)} width={field ? btn.current?.offsetWidth : undefined}>
          <div onKeyDown={moveFocus}>
            {searchable && <SearchInput autoFocus value={q} onChange={setQ} placeholder="Buscar…" className="mb-1"
              onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); pick(shown[0].id) } }} />}
            <div ref={list} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto">
              {shown.map((o) => (
                <button key={o.id} data-item type="button" role="option" aria-selected={o.id === value} onClick={() => pick(o.id)} className={cx(ITEM, o.hint && 'h-11!')}>
                  {o.dot}
                  <span className="flex-1 min-w-0">
                    <span className="block truncate">{o.label}</span>
                    {o.hint && <span className="block truncate text-[11.5px] text-ink-3">{o.hint}</span>}
                  </span>
                  {o.badge}
                  {o.id === value && <Check size={13} className="text-ink-2 shrink-0" />}
                </button>
              ))}
              {!shown.length && <p className="px-2 py-3 text-ink-3 text-center">Sin resultados</p>}
            </div>
            {footer && <div className="mt-1 pt-1 border-t border-line">{footer(() => setOpen(false))}</div>}
          </div>
        </Popover>
      )}
    </>
  )
}

export interface MenuAction { label: string; icon?: Icon; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string }

/** Menú de acciones. `trigger` recibe el ref y el abrir/cerrar. */
export function Menu({ items, trigger }: {
  items: (MenuAction | null)[]; trigger: (p: { ref: RefObject<HTMLButtonElement>; onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode
}): JSX.Element {
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      {trigger({ ref: btn, onClick: () => setOpen((v) => !v), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      {open && (
        <Popover anchor={btn} align="end" onClose={() => setOpen(false)}>
          <MenuList items={items} onClose={() => setOpen(false)} />
        </Popover>
      )}
    </>
  )
}

function MenuList({ items, onClose }: { items: (MenuAction | null)[]; onClose: () => void }): JSX.Element {
  return (
    <div role="menu" onKeyDown={moveFocus} ref={(el) => { if (el && !el.contains(document.activeElement)) el.querySelector<HTMLElement>('[data-item]')?.focus() }}>
      {items.map((m, i) => m === null ? <div key={i} className="my-1 h-px bg-line" /> : (
        <button key={i} data-item type="button" role="menuitem" disabled={m.disabled} className={cx(ITEM, m.danger && 'text-red')}
          onClick={() => { onClose(); m.onClick() }}>
          {m.icon && <m.icon size={14} className={m.danger ? '' : 'text-ink-3'} />}
          <span className="flex-1 truncate">{m.label}</span>
          {m.hint && <span className="ml-3 text-[11px] text-ink-3">{m.hint}</span>}
        </button>
      ))}
    </div>
  )
}

/** Menú del botón derecho, en el lugar del clic. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: (MenuAction | null)[]; onClose: () => void }): JSX.Element {
  const dot = useRef<HTMLSpanElement>(null)
  return <><span ref={dot} aria-hidden style={{ left: x, top: y - 6 }} className="fixed w-0 h-0" /><Popover anchor={dot} onClose={onClose}><MenuList items={items} onClose={onClose} /></Popover></>
}
