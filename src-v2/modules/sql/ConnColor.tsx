import { Check, Prohibit } from '@phosphor-icons/react'
import type { SqlProfile } from '../../../src/plugins/connections/sql'
import { connColor } from '../../../src/plugins/sql-runner/object-prefs'
import { cx } from '../../ui'

/** Colores para distinguir conexiones. `value` es el que ya guardaba Setto (`CONN_COLORS`); `show`, cómo se ve hoy en la paleta. */
export const CONN_RED = '#EF4444'
const COLORS: { value: string; label: string; show?: string }[] = [
  { value: CONN_RED, label: 'Rojo' }, { value: '#F97316', label: 'Naranja' }, { value: '#EAB308', show: '#ecd903', label: 'Amarillo' }, { value: '#22C55E', label: 'Verde' },
  { value: '#14B8A6', label: 'Turquesa' }, { value: '#3B82F6', label: 'Azul' }, { value: '#8B5CF6', show: '#a78fe0', label: 'Lila' }, { value: '#EC4899', show: '#e08fe0', label: 'Rosa' },
]

const shown = (v: string | null): string | null => COLORS.find((c) => c.value === v)?.show ?? v
export const isProduction = (tag: string): boolean => /prod|cliente|live/i.test(tag)
/** El color elegido; si no hay, rojo para las de producción o de un cliente. */
export const profileColor = (p: Pick<SqlProfile, 'id' | 'tag'> | null | undefined): string | null => (p ? shown(connColor(p.id)) ?? (isProduction(p.tag ?? '') ? CONN_RED : null) : null)

export const ConnDot = ({ color, className }: { color: string | null; className?: string }): JSX.Element | null =>
  color ? <span aria-hidden className={cx('inline-block w-2 h-2 rounded-full shrink-0', className)} style={{ background: color }} /> : null

export function ConnColorPicker({ value, tag, onChange }: { value: string | null; tag: string; onChange: (c: string | null) => void }): JSX.Element {
  const name = COLORS.find((c) => c.value === value)?.label ?? (isProduction(tag) ? 'Rojo, por la etiqueta' : 'Sin color')
  const swatch = 'grid place-items-center w-7 h-7 rounded-full transition-transform hover:scale-110'
  return (
    <div role="radiogroup" aria-label="Color de la conexión">
      <p className="mb-1.5 font-medium">Color <span className="font-normal text-ink-3">· {name}</span></p>
      <div className="flex items-center gap-2">
        <button type="button" role="radio" aria-checked={value === null} aria-label="Automático" title="Automático: rojo si la etiqueta dice Producción o Cliente" onClick={() => onChange(null)}
          className={cx(swatch, 'border border-line-strong text-ink-3', value === null && 'ring-2 ring-ink ring-offset-2 ring-offset-(--card)')}><Prohibit size={14} /></button>
        {COLORS.map((c) => (
          <button key={c.value} type="button" role="radio" aria-checked={value === c.value} aria-label={c.label} title={c.label} onClick={() => onChange(c.value)} style={{ background: c.show ?? c.value }}
            className={cx(swatch, 'text-black/80', value === c.value && 'ring-2 ring-ink ring-offset-2 ring-offset-(--card)')}>{value === c.value && <Check size={14} weight="bold" />}</button>
        ))}
      </div>
    </div>
  )
}
