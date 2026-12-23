import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Plus } from '@phosphor-icons/react'
import { currentMes, type GastosData } from '../../../src/plugins/gastos/analytics'
import { fmt, fmtMoney, mesLong, mesShort } from '../../../src/plugins/gastos/format'
import { porPagar, yearGrid, type YearRow } from '../../../src/plugins/gastos/month'
import type { GastosPrefs, PagoMensual } from '../../../src/plugins/gastos/types'
import { at, Chip, cx } from '../../ui'
import { Popover } from '../../ui/popover'

const short = (n: number): string => Math.round(n).toLocaleString('es-AR')
const CELL = 'w-full h-7 px-1 rounded-[6px] text-right tabular-nums transition-colors'
const MISSING = 'text-[11.5px] text-ink-3 border border-dashed border-line-strong hover:text-ink'

export function Year({ data, prefs, year, openPago }: { data: GastosData; prefs: GastosPrefs; year: number; openPago: (p: Partial<PagoMensual>) => void }): JSX.Element {
  const g = useMemo(() => yearGrid(data, year), [data, year])
  const now = currentMes()
  const due = useMemo(() => new Set(porPagar(data, now, { hoy: new Date(), omitidos: prefs.omitidos }).filter((x) => x.nuevo).map((x) => x.servicio.id)), [data, now, prefs.omitidos])
  const box = useRef<HTMLDivElement>(null)
  // Si no entra todo, en el año en curso se arranca mostrando el mes actual y el total.
  useLayoutEffect(() => { const el = box.current; if (el) el.scrollLeft = now.startsWith(`${year}-`) && Number(now.slice(5)) > 6 ? el.scrollWidth : 0 }, [year, now])
  const plans = g.grupos.some((x) => x.rows.some((r) => r.cells.some((c) => c.planes.length)))
  return (
    <section className="rise card p-3 min-h-0 flex flex-col" style={at(3)}>
      <div className="flex items-baseline gap-2 px-1.5 pb-2.5">
        <span className="text-[18px] leading-6 font-medium tabular-nums tracking-[-0.01em]">{fmtMoney(g.total)}</span>
        <span className="flex-1 truncate text-ink-3">pagado en servicios en {year}</span>
        <span className="text-[12px] text-ink-3 @max-3xl:hidden">Cuanto más marcado, más caro que en los otros meses</span>
      </div>
      <div ref={box} className="overflow-auto min-h-0">
        <table className="w-full border-separate border-spacing-0 text-[12px]">
          <thead>
            <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:h-[30px] [&>th]:bg-well [&>th]:font-medium [&>th]:text-[11.5px] [&>th]:text-ink-3">
              <th className="left-0 z-20! min-w-[112px] px-2.5 text-left rounded-l-lg">Servicio</th>
              {g.meses.map((m) => <th key={m} aria-current={m === now ? 'date' : undefined} className={cx('min-w-[51px] px-1.5 text-right', m === now && 'text-ink!')}>{mesShort(m)}</th>)}
              <th className="min-w-[68px] px-2 text-right rounded-r-lg">Total</th>
            </tr>
          </thead>
          <tbody>
            {g.grupos.map((x) => (
              <Fragment key={x.categoria}>
                <tr><td colSpan={14} className="pt-3 pb-1 px-2.5 text-[12px] text-ink-3"><span className="sticky left-2.5">{x.categoria}</span></td></tr>
                {x.rows.map((r) => <Row key={r.servicio.id} r={r} meses={g.meses} now={now} due={due.has(r.servicio.id)} openPago={openPago} />)}
              </Fragment>
            ))}
            <tr className="font-medium tabular-nums [&>td]:h-10 [&>td]:border-t [&>td]:border-line">
              <td className="sticky left-0 z-[1] bg-card px-2.5">Total</td>
              {g.totales.map((t, i) => <td key={i} title={t ? `$ ${fmt(t)}` : undefined} className="px-1.5 text-right">{t ? short(t) : <Dash />}</td>)}
              <td className="px-2 text-right">{short(g.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {plans && <p className="px-1.5 pt-2.5 text-[12px] text-ink-3">Los planes en cuotas (1/3) se cuentan enteros en el mes de la factura que cubren.</p>}
    </section>
  )
}

const Dash = (): JSX.Element => <span className="text-ink-3/50">–</span>

function Row({ r, meses, now, due, openPago }: { r: YearRow; meses: string[]; now: string; due: boolean; openPago: (p: Partial<PagoMensual>) => void }): JSX.Element {
  const off = !r.servicio.activo
  // De lo más barato a lo más caro de ese servicio en el año; al cuadrado, para que resalten los picos.
  const heat = (n: number): string => {
    const t = r.max > r.min ? (n - r.min) / (r.max - r.min) : 0.3
    return `color-mix(in srgb, var(--ink) ${(4 + 20 * t * t).toFixed(1)}%, transparent)`
  }
  return (
    <tr className="group">
      <td className="sticky left-0 z-[1] bg-card group-hover:bg-hover rounded-l-md px-2.5 max-w-[170px] align-top">
        <span className="flex items-center gap-1.5 h-8"><span className={cx('truncate', off && 'text-ink-3')}>{r.servicio.nombre}</span>{off && <Chip>De baja</Chip>}</span>
      </td>
      {r.cells.map((c, i) => {
        const mes = meses[i]!, p = c.pago
        return (
          <td key={mes} className="p-0.5 align-top group-hover:bg-hover">
            {p && (p.pagado
              ? <button type="button" onClick={() => openPago(p)} style={{ background: heat(p.monto) }} title={[`$ ${fmt(p.monto)}`, p.fecha && `pagado el ${p.fecha}`, p.metodoPago, p.notas].filter(Boolean).join(' · ')} className={cx(CELL, 'hover:outline hover:outline-line-strong')}>{short(p.monto)}</button>
              : <button type="button" onClick={() => openPago(p)} className={cx(CELL, MISSING)}>Falta</button>)}
            {c.planes.map((list) => <Plan key={list[0]!.cuota!.plan} list={list} openPago={openPago} />)}
            {!p && due && mes === now && <button type="button" aria-label={`Cargar ${r.servicio.nombre} de ${mesLong(mes)}`} onClick={() => openPago({ servicioId: r.servicio.id, mes })} className={cx(CELL, MISSING)}>Falta</button>}
            {!p && !(due && mes === now) && !c.planes.length && (off ? <span className={cx(CELL, 'grid items-center')}><Dash /></span> : (
              <button type="button" aria-label={`Cargar ${r.servicio.nombre} de ${mesLong(mes)}`} onClick={() => openPago({ servicioId: r.servicio.id, mes })} className={cx(CELL, 'group/add flex items-center justify-end hover:bg-line', mes > now && 'opacity-60')}>
                <span className="group-hover/add:hidden group-focus-visible/add:hidden"><Dash /></span><Plus size={12} className="hidden group-hover/add:block group-focus-visible/add:block text-ink-2" />
              </button>
            ))}
          </td>
        )
      })}
      <td className="px-2 align-top leading-8 text-right tabular-nums font-medium rounded-r-md group-hover:bg-hover">{r.total ? short(r.total) : <Dash />}</td>
    </tr>
  )
}

function Plan({ list, openPago }: { list: PagoMensual[]; openPago: (p: PagoMensual) => void }): JSX.Element {
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const paid = list.filter((c) => c.pagado).length
  const total = list.reduce((t, c) => t + c.monto, 0)
  return (
    <>
      <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} title={`Plan en ${list.length} cuotas: ${paid} pagadas`}
        className={cx(CELL, 'flex items-center justify-between gap-1 border border-line-strong hover:bg-hover')}>
        <span className="text-[10.5px] font-medium text-ink-3">{paid}/{list.length}</span>{short(total)}
      </button>
      {open && (
        <Popover anchor={btn} align="end" width={260} onClose={() => setOpen(false)}>
          <p className="flex px-2 py-1.5 text-[12px] text-ink-3"><span className="flex-1">Plan en {list.length} cuotas</span>{fmtMoney(total)}</p>
          {list.map((c) => (
            <button key={c.id} type="button" onClick={() => { setOpen(false); openPago(c) }} className="w-full flex items-center gap-2 h-9 px-2 rounded-[7px] text-left text-[12.5px] hover:bg-hover">
              <span className="w-3 text-ink-3 tabular-nums">{c.cuota!.n}</span>
              <span className="flex-1"><Chip tone={c.pagado ? 'green' : 'neutral'}>{c.pagado ? (c.fecha ? `Pagada el ${c.fecha}` : 'Pagada') : `Vence ${c.cuota!.vence ?? `en ${mesShort(c.mes).toLowerCase()}`}`}</Chip></span>
              <span className="tabular-nums">{fmt(c.monto)}</span>
            </button>
          ))}
        </Popover>
      )}
    </>
  )
}
