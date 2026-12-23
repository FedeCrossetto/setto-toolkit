import { useMemo, useState, type RefObject } from 'react'
import { Copy, DownloadSimple, MagnifyingGlass, PencilSimple, Plus, Power, Receipt } from '@phosphor-icons/react'
import { buildMovimientos, lastKnownMonto, type GastosData, type Movimiento } from '../../../src/plugins/gastos/analytics'
import { fmtMoney, mesLong } from '../../../src/plugins/gastos/format'
import type { GastosPrefs, Servicio } from '../../../src/plugins/gastos/types'
import { plural } from '../../lib/format'
import { at, Button, Chip, cx, Empty, IconButton, SearchInput } from '../../ui'
import { Select } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { exportCsv, money, toggleServicio } from './actions'
import { ServiceIcon } from './ServiceIcon'

const plain = (x: string): string => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function Services({ data, prefs, edit }: { data: GastosData; prefs: GastosPrefs; edit: (x?: Servicio) => void }): JSX.Element {
  const list = [...data.servicios].sort((a, b) => Number(b.activo) - Number(a.activo) || a.orden - b.orden)
  const paid = useMemo(() => data.pagos.filter((p) => p.pagado), [data.pagos])
  const copy = (n: string): void => { navigator.clipboard.writeText(n).then(() => toast('Número copiado'), toastError) }
  return (
    <section className="rise card p-3 min-h-0 flex flex-col" style={at(3)}>
      <div className="flex items-center pl-1.5 pb-2.5">
        <span className="flex-1 text-ink-3">{plural(list.filter((x) => x.activo).length, 'servicio activo', 'servicios activos')}</span>
        <Button icon={Plus} onClick={() => edit()}>Nuevo servicio</Button>
      </div>
      {!list.length ? <Empty icon={Receipt} title="Todavía no hay servicios" text="Lo que pagás todos los meses: luz, gas, internet, expensas." /> : (
        <div className="overflow-auto min-h-0">
          <table className="tbl">
            <thead><tr><th>Servicio</th><th className="w-[17%] @max-3xl:hidden">Categoría</th><th className="w-[20%] @max-3xl:w-[28%]">Cuenta</th><th className="w-[12%]">Vence</th><th className="w-[15%] text-right! whitespace-nowrap">Último pago</th><th className="w-[76px]" aria-label="Acciones" /></tr></thead>
            <tbody>
              {list.map((x, i) => {
                const last = lastKnownMonto(paid, x.id, '9999-12'), day = prefs.diasVencimiento?.[x.id]
                return (
                  <tr key={x.id} style={at(i + 5)} className="rise" onDoubleClick={() => edit(x)}>
                    <td><span className="flex items-center gap-2.5"><ServiceIcon name={x.emoji} /><span className={cx('truncate font-medium', x.activo ? 'text-ink' : 'text-ink-3')}>{x.nombre}</span>{!x.activo && <Chip>De baja</Chip>}</span></td>
                    <td className="@max-3xl:hidden">{x.categoria}</td>
                    <td>{x.numeroCuenta && <span className="flex items-center gap-1"><span className="truncate tabular-nums">{x.numeroCuenta}</span><span className="row-actions"><IconButton icon={Copy} size={14} label={`Copiar el número de ${x.nombre}`} onClick={() => copy(x.numeroCuenta!)} /></span></span>}</td>
                    <td>{day ? `El ${day}` : <span className="text-ink-3">–</span>}</td>
                    <td className="text-right tabular-nums">{last ? fmtMoney(last) : <span className="text-ink-3">–</span>}</td>
                    <td><span className="row-actions flex justify-end">
                      <IconButton icon={Power} label={x.activo ? `Dar de baja ${x.nombre}` : `Volver a activar ${x.nombre}`} onClick={() => void toggleServicio(x)} />
                      <IconButton icon={PencilSimple} label={`Editar ${x.nombre}`} onClick={() => edit(x)} />
                    </span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export type Range = 'mes' | 'anio' | 'todo'
const PAGE = 150

export function Moves({ data, mes, range, setRange, search, open }: {
  data: GastosData; mes: string; range: Range; setRange: (r: Range) => void; search: RefObject<HTMLInputElement>; open: (m: Movimiento) => void
}): JSX.Element {
  const [q, setQ] = useState('')
  const [max, setMax] = useState(PAGE)
  const year = mes.slice(0, 4)
  const list = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean)
    return buildMovimientos(data, range === 'mes' ? { mes } : range === 'anio' ? { year: Number(year) } : {})
      .filter((m) => { const t = plain(`${m.descripcion} ${m.categoria} ${m.metodoPago} ${m.ref.notas ?? ''}`); return words.every((w) => t.includes(w)) })
  }, [data, range, mes, year, q])
  const total = list.reduce((t, m) => t + (m.moneda === 'USD' ? 0 : m.monto), 0)
  return (
    <section className="rise card p-3 min-h-0 flex flex-col" style={at(3)}>
      <div className="flex items-center gap-2 pb-2.5">
        <SearchInput ref={search} autoFocus value={q} onChange={(v) => { setQ(v); setMax(PAGE) }} placeholder="Buscar pagos…" title="Por nombre, categoría, medio de pago o nota (Ctrl+F)" className="flex-1 max-w-sm" />
        <Select label="Período" value={range} onChange={(v) => { setRange(v as Range); setMax(PAGE) }} options={[{ id: 'mes', label: mesLong(mes) }, { id: 'anio', label: `Todo ${year}` }, { id: 'todo', label: 'Desde siempre' }]} />
        <span className="flex-1 text-right text-ink-3 truncate">{plural(list.length, 'pago', 'pagos')} · <span className="text-ink tabular-nums">{fmtMoney(total)}</span></span>
        <Button icon={DownloadSimple} disabled={!list.length} onClick={() => exportCsv(list, range === 'mes' ? mesLong(mes) : range === 'anio' ? year : 'todo')}>Exportar</Button>
      </div>
      {!list.length ? <Empty icon={MagnifyingGlass} title={q ? 'Sin resultados' : 'No hay pagos en este período'} /> : (
        <div className="overflow-auto min-h-0">
          <table className="tbl">
            <thead><tr><th className="w-[104px]">Fecha</th><th>Concepto</th><th className="w-[20%]">Categoría</th><th className="w-[17%]">Medio</th><th className="w-[18%] text-right!">Importe</th></tr></thead>
            <tbody>
              {list.slice(0, max).map((m, i) => (
                <tr key={m.id} tabIndex={0} style={i < 14 ? at(i + 4) : undefined} className={cx(i < 14 && 'rise')} title="Ver o corregir" onClick={() => open(m)} onKeyDown={(e) => { if (e.key === 'Enter') open(m) }}>
                  <td className="tabular-nums">{m.fecha.split('-').reverse().join('/')}</td>
                  <td><span className="flex items-center gap-2"><span className="truncate text-ink font-medium">{m.descripcion}</span>{'cuota' in m.ref && m.ref.cuota && <Chip>{m.ref.cuota.n}/{m.ref.cuota.de}</Chip>}</span></td>
                  <td>{m.categoria}</td><td>{m.metodoPago}</td>
                  <td className="text-right tabular-nums text-ink!">{money(m.monto, m.moneda)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length > max && <div className="py-3 text-center"><Button variant="ghost" onClick={() => setMax(max + PAGE * 2)}>Mostrar más</Button></div>}
        </div>
      )}
    </section>
  )
}
