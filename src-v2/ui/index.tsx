import { forwardRef, useId, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { MagnifyingGlass, PushPin, X, type Icon } from '@phosphor-icons/react'
import { useCountUp } from '../lib/hooks'

export const cx = (...c: (string | false | null | undefined)[]): string => c.filter(Boolean).join(' ')
/** Posición en la entrada escalonada (`.rise`). */
export const at = (i: number): CSSProperties => ({ '--i': i } as CSSProperties)

type Variant = 'primary' | 'accent' | 'run' | 'outline' | 'ghost' | 'danger'

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; icon?: Icon }>(
  function Button({ variant = 'outline', icon: I, className, children, ...rest }, ref) {
    return (
      <button ref={ref} type="button" className={cx('btn', `btn-${variant}`, className)} {...rest}>
        {I && <I size={15} />}
        {children}
      </button>
    )
  })

/** Botón de sólo ícono: `label` es obligatorio (lector de pantalla y ayuda al pasar el mouse). */
export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { icon: Icon; label: string; on?: boolean; size?: number }>(
  function IconButton({ icon: I, label, on, size = 15, className, ...rest }, ref) {
    return (
      <button ref={ref} type="button" aria-label={label} title={label} className={cx('btn btn-ghost btn-icon', on && 'text-ink!', className)} {...rest}>
        <I size={size} weight={on ? 'fill' : 'regular'} />
      </button>
    )
  })

/** Encabezado de una pantalla: título, bajada y acciones a la derecha. */
export function PageHeader({ title, subtitle, children }: { title: string; subtitle: string; children?: ReactNode }): JSX.Element {
  return (
    <header className="rise flex items-center gap-2 flex-wrap shrink-0">
      <div className="min-w-36 flex-1">
        <h1 className="truncate text-[length:var(--title,17px)] leading-6 font-semibold tracking-[-0.012em]">{title}</h1>
        <p className="text-ink-3 truncate">{subtitle}</p>
      </div>
      {children}
    </header>
  )
}

export function Stat({ icon: I, label, value, format, i = 0, onClick }: {
  icon: Icon; label: string; value: number; format?: (n: number) => string; i?: number; onClick?: () => void
}): JSX.Element {
  const n = useCountUp(value)
  const body = (
    <>
      <span className="grid place-items-center w-6 h-6 rounded-md bg-card border border-line text-ink-2 shrink-0"><I size={14} /></span>
      <span className="min-w-0">
        <span className="block truncate text-ink-3">{label}</span>
        <span className="block text-[18px] leading-6 font-medium tabular-nums tracking-[-0.01em]">{format ? format(n) : Math.round(n).toLocaleString('es-AR')}</span>
      </span>
    </>
  )
  const cls = 'rise flex items-start gap-2.5 rounded-[10px] bg-well px-3 py-2.5 text-left min-w-0'
  return onClick
    ? <button type="button" onClick={onClick} style={at(i)} className={cx(cls, 'transition-colors hover:bg-line')}>{body}</button>
    : <div style={at(i)} className={cls}>{body}</div>
}

/** Pestañas en pastilla: la marca se desliza hasta la elegida. */
export function Tabs<T extends string>({ value, onChange, items, label }: {
  value: T; onChange: (v: T) => void; items: { id: T; label: string; count?: number }[]; label: string
}): JSX.Element {
  const id = useId()
  return (
    <div role="tablist" aria-label={label} className="inline-flex p-0.5 rounded-[9px] bg-well shrink-0">
      {items.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cx('relative h-7 px-3 rounded-[7px] text-[12.5px] font-medium transition-colors', value === t.id ? 'text-ink' : 'text-ink-3 hover:text-ink')}>
          {value === t.id && (
            <motion.span layoutId={id} transition={{ type: 'spring', stiffness: 520, damping: 40 }}
              className="absolute inset-0 rounded-[7px] bg-card border border-line shadow-card" />
          )}
          <span className="relative">{t.label}{t.count !== undefined && <span className="ml-1.5 text-ink-3 tabular-nums">{t.count}</span>}</span>
        </button>
      ))}
    </div>
  )
}

export type Tone = 'neutral' | 'blue' | 'green' | 'amber' | 'red'
const TONE: Record<Tone, string> = {
  neutral: 'bg-well text-ink-2', blue: 'bg-blue-soft text-blue', green: 'bg-green-soft text-green', amber: 'bg-amber-soft text-amber', red: 'bg-red-soft text-red',
}
export function Chip({ tone = 'neutral', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }): JSX.Element {
  return (
    <span className={cx('inline-flex items-center gap-1.5 h-5 px-2 rounded-full text-[11.5px] font-medium whitespace-nowrap', TONE[tone], className)}>
      {dot && <span className="w-1 h-1 rounded-full bg-current" />}{children}
    </span>
  )
}

export const SearchInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: string; onChange: (v: string) => void }>(
  function SearchInput({ value, onChange, className, ...rest }, ref) {
    return (
      <div className={cx('relative', className)}>
        <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none" />
        <input ref={ref} value={value} onChange={(e) => onChange(e.target.value)} className="field h-8! pl-8! pr-7! border-line!" aria-label={rest.placeholder} {...rest}
          onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.stopPropagation(); onChange('') } else rest.onKeyDown?.(e) }} />
        {value && (
          <button type="button" aria-label="Limpiar" onClick={() => onChange('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 grid place-items-center w-5 h-5 rounded text-ink-3 hover:text-ink">
            <X size={12} />
          </button>
        )}
      </div>
    )
  })

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }): JSX.Element {
  return (
    <label className="block">
      <span className="block mb-1.5 font-medium">{label}</span>
      {children}
      {(error || hint) && <span className={cx('block mt-1.5 text-[12px]', error ? 'text-red' : 'text-ink-3')}>{error || hint}</span>}
    </label>
  )
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }): JSX.Element {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={cx('relative w-8 h-[19px] rounded-full shrink-0 transition-colors duration-200', on ? 'bg-ink' : 'bg-line-strong')}>
      <span className={cx('absolute top-[2.5px] left-[2.5px] w-3.5 h-3.5 rounded-full bg-card shadow-sm transition-transform duration-200 ease-(--ease)', on && 'translate-x-[13px]')} />
    </button>
  )
}

/** Fila de una lista lateral: título, dato a la derecha y una línea de detalle. */
export function ListItem({ on, onClick, title, side, text, pinned, i }: { on: boolean; onClick: () => void; title: string; side: string; text: string; pinned: boolean; i: number }): JSX.Element {
  return (
    <button type="button" aria-current={on || undefined} onClick={onClick} style={at(i + 5)}
      className={cx('rise w-full h-[54px] px-2.5 flex flex-col justify-center rounded-lg border text-left transition-colors', on ? 'bg-well border-line' : 'border-transparent hover:bg-hover')}>
      <span className="w-full flex items-center gap-1.5">
        {pinned && <PushPin size={11} weight="fill" className="text-ink-3 shrink-0" />}
        <span className="flex-1 truncate font-medium">{title}</span>
        <span className="text-[11.5px] text-ink-3 shrink-0">{side}</span>
      </span>
      <span className="w-full truncate text-[12px] text-ink-3">{text}</span>
    </button>
  )
}

export function Empty({ icon: I, title, text, children }: { icon: Icon; title: string; text?: string; children?: ReactNode }): JSX.Element {
  return (
    <div className="rise h-full min-h-52 flex flex-col items-center justify-center text-center gap-1 px-6 py-10">
      <span className="grid place-items-center w-10 h-10 mb-2 rounded-[10px] bg-well text-ink-2"><I size={19} /></span>
      <p className="font-medium text-[14px]">{title}</p>
      {text && <p className="text-ink-3 max-w-sm">{text}</p>}
      {children && <div className="mt-3 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}

/** Marca de la v2: una S sobre un cuadrado con el color del botón principal. */
export function Mark({ size }: { size: number }): JSX.Element {
  return <span aria-hidden style={{ width: size, height: size, fontSize: size * 0.56 }} className="grid place-items-center shrink-0 rounded-[7px] font-semibold leading-none bg-linear-to-b from-(--btn-from) to-(--btn-to) text-(--btn-ink)">S</span>
}
