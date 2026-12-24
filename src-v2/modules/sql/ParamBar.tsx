import { type RefObject } from 'react'
import { cx } from '../../ui'

/** Los @parámetros de la consulta, a mano debajo del editor. Enter ejecuta con esos valores. */
export function ParamBar({ box, names, values, missing, onChange, onRun }: {
  box: RefObject<HTMLDivElement>; names: string[]; values: Record<string, string>
  /** Los que faltan completar para ejecutar */
  missing: string[]
  onChange: (name: string, value: string) => void; onRun: () => void
}): JSX.Element {
  const waiting = missing.filter((n) => values[n] === undefined)
  return (
    <div ref={box} role="group" aria-label="Valores de la consulta" className="fade flex flex-wrap items-center gap-1.5 max-h-24 overflow-y-auto px-3 py-2 border-t border-line shrink-0">
      {names.map((n) => (
        <label key={n} className={cx('flex items-center h-7 rounded-lg border bg-well pl-2 font-mono text-[12px] transition-colors focus-within:border-accent focus-within:bg-card', waiting.includes(n) ? 'border-amber' : 'border-transparent')}>
          <span className="text-accent font-medium">@{n}</span>
          <input data-param={n} value={values[n] ?? ''} placeholder="valor" spellCheck={false} aria-label={`Valor de @${n}`} onChange={(e) => onChange(n, e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onRun() } }}
            style={{ width: `${Math.min(34, Math.max(7, (values[n] ?? '').length + 2))}ch` }} className="h-full px-2 bg-transparent outline-none placeholder:text-ink-3" />
        </label>
      ))}
      <span className={cx('text-[11.5px]', waiting.length ? 'text-amber' : 'text-ink-3')}>{waiting.length ? 'Completá los valores y Enter para ejecutar' : 'Enter ejecuta · NULL lo deja sin valor'}</span>
    </div>
  )
}
