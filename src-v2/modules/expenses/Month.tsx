import { useMemo, useState } from 'react'
import { ArrowRight, CalendarBlank, ChartBar, Check, DotsThree, HourglassMedium, PencilSimple, Plus, Power, ProhibitInset, Receipt, Wallet } from '@phosphor-icons/react'
import { buildMovimientos, categoryBreakdown, currentMes, prevMes, totalDelMes, variablesUsdDelMes, type GastosData, type Movimiento } from '../../../src/plugins/gastos/analytics'
import { fechaCorta, fmt, fmtMoney, mesLong, mesShort } from '../../../src/plugins/gastos/format'
import { porPagar, type DueItem } from '../../../src/plugins/gastos/month'
import { parseAmount } from '../../../src/plugins/gastos/quick-add-parser'
import type { GastosPrefs, PagoMensual } from '../../../src/plugins/gastos/types'
import { plural } from '../../lib/format'
import { at, Button, Chip, cx, Empty, IconButton, Stat } from '../../ui'
import { Menu } from '../../ui/popover'
import { mesName, money, pay, skip, toggleServicio } from './actions'
import { ServiceIcon } from './ServiceIcon'

const cap = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1)

export function Month({ data, prefs, mes, setMes, openMov, openPago, newService }: {
  data: GastosData; prefs: GastosPrefs; mes: string; setMes: (m: string) => void
  openMov: (m: Movimiento) => void; openPago: (p: Partial<PagoMensual>) => void; newService: () => void
}): JSX.Element {
  const today = new Date().toDateString()
  const v = useMemo(() => {
    const opts = { hoy: new Date(today), diasVencimiento: prefs.diasVencimiento, omitidos: prefs.omitidos }
    const due = porPagar(data, mes, opts)
    const prev = prevMes(mes)
    const last12 = Array.from({ length: 12 }, (_, i) => prevMes(mes, 11 - i)).map((m) => ({ mes: m, total: totalDelMes(data, m) }))
    // El mes en curso está a medio pagar: no entra en el promedio.
    const full = last12.filter((x) => x.total > 0 && x.mes < currentMes())
    return {
      due, prev, last12, falta: due.reduce((t, x) => t + x.monto, 0),
      // Lo de la factura; lo que quedó de antes sólo interesa mirando el mes en curso.
      late: mes === currentMes() ? porPagar(data, prev, opts).length : 0,
      movs: buildMovimientos(data, { mes }), cats: categoryBreakdown(data, mes),
      total: totalDelMes(data, mes), usd: variablesUsdDelMes(data, mes), average: full.length ? full.reduce((t, x) => t + x.total, 0) / full.length : 0,
    }
  }, [data, prefs.diasVencimiento, prefs.omitidos, mes, today])

  if (!data.servicios.length && !data.gastos.length) {
    return (
      <div className="card flex-1"><Empty icon={Receipt} title="Empezá por tus servicios" text="Cargá la luz, el gas o internet una sola vez. Cada mes aparecen acá los que falta pagar.">
        <Button icon={Plus} onClick={newService}>Nuevo servicio</Button>
      </Empty></div>
    )
  }
  return (
    <>
      <section className="rise card p-3 grid grid-cols-2 @3xl:grid-cols-4 gap-2.5" style={at(2)}>
        <Stat icon={Wallet} label="Pagado" value={v.total} format={fmtMoney} i={3} />
        <Stat icon={HourglassMedium} label="Falta pagar" value={v.falta} format={fmtMoney} i={4} />
        <Stat icon={CalendarBlank} label={cap(mesName(v.prev))} value={totalDelMes(data, v.prev)} format={fmtMoney} i={5} onClick={() => setMes(v.prev)} />
        <Stat icon={ChartBar} label="Promedio mensual" value={v.average} format={fmtMoney} i={6} />
      </section>
      <div className="grid @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3 items-start">
        <div className="flex flex-col gap-3 min-w-0">
          <Card title="Falta pagar" count={v.due.length} i={5} side={v.late > 0 && (
            <button type="button" onClick={() => setMes(v.prev)} className="flex items-center gap-1 text-[12px] text-amber hover:underline">
              {v.late === 1 ? 'Quedó 1' : `Quedaron ${v.late}`} de {mesName(v.prev)} <ArrowRight size={11} />
            </button>
          )}>
            {v.due.map((it, i) => <Due key={`${it.pago.id}|${it.monto}`} it={it} mes={mes} i={i + 7} openPago={openPago} />)}
            {!v.due.length && <Nothing>{mes > currentMes() ? 'Este mes todavía no empezó.' : 'Todo pagado.'}</Nothing>}
          </Card>
          <Card title="Pagado" count={v.movs.length} i={7} side={v.usd > 0 && <span className="text-[12px] text-ink-3">Además, {money(v.usd, 'USD')}</span>}>
            {v.movs.map((m, i) => <Paid key={m.id} m={m} icon={m.kind === 'fijo' ? data.servicios.find((x) => x.id === (m.ref as PagoMensual).servicioId)?.emoji ?? '' : ''} i={i + 9} onClick={() => openMov(m)} />)}
            {!v.movs.length && <Nothing>Lo que marques como pagado aparece acá.</Nothing>}
          </Card>
        </div>
        <div className="grid @max-3xl:grid-cols-2 gap-3 min-w-0">
          <Card title="Últimos 12 meses" i={6}><Bars items={v.last12} mes={mes} onPick={setMes} /></Card>
          <Card title="En qué se fue" i={8}>
            {v.cats.map((c, i) => (
              <div key={c.key} className="rise px-1.5 py-2" style={at(i + 10)}>
                <div className="flex gap-3"><span className="flex-1 truncate">{c.label}</span><span className="tabular-nums text-ink-2">{fmtMoney(c.value)}</span><span className="w-9 text-right tabular-nums text-ink-3">{Math.round(c.value / v.total * 100)}%</span></div>
                <div className="mt-1.5 h-1.5 rounded-full bg-well overflow-hidden"><div className="h-full rounded-full bg-ink-2 transition-[width] duration-500 ease-(--ease)" style={{ width: `${c.value / v.cats[0]!.value * 100}%` }} /></div>
              </div>
            ))}
            {!v.cats.length && <Nothing>Todavía no hay pagos este mes.</Nothing>}
          </Card>
        </div>
      </div>
    </>
  )
}

function Card({ title, count, side, children, i }: { title: string; count?: number; side?: React.ReactNode; children: React.ReactNode; i: number }): JSX.Element {
  return (
    <section aria-label={title} className="rise card p-3 min-w-0" style={at(i)}>
      <div className="flex items-center h-7 px-1.5 mb-1"><h2 className="flex-1 font-medium">{title}{!!count && <span className="ml-1.5 font-normal text-ink-3 tabular-nums">{count}</span>}</h2>{side}</div>
      {children}
    </section>
  )
}
const Nothing = ({ children }: { children: string }): JSX.Element => <p className="px-1.5 py-7 text-center text-ink-3">{children}</p>

function When({ it }: { it: DueItem }): JSX.Element | null {
  const d = it.dias
  if (d === null || !it.vence) return null
  if (d < 0) return <Chip tone="red">Venció el {it.vence.getDate()}/{it.vence.getMonth() + 1}</Chip>
  if (d <= 3) return <Chip tone="amber">{d === 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : `Vence en ${d} días`}</Chip>
  return <span className="text-[12px] text-ink-3 whitespace-nowrap">Vence el {it.vence.getDate()}/{it.vence.getMonth() + 1}</span>
}

/** El importe se corrige ahí mismo: casi nunca es igual al del mes pasado. */
function Due({ it, mes, i, openPago }: { it: DueItem; mes: string; i: number; openPago: (p: Partial<PagoMensual>) => void }): JSX.Element {
  const [text, setText] = useState(it.monto ? fmt(it.monto) : '')
  const [busy, setBusy] = useState(false)
  const n = parseAmount(text) ?? 0
  const { servicio: x, pago } = it
  const submit = (form: HTMLFormElement): void => {
    if (!(n > 0) || busy) return
    // Con Enter se paga y se pasa al importe de abajo: se cargan varios seguidos sin el mouse.
    if (form.contains(document.activeElement)) (form.nextElementSibling ?? form.previousElementSibling)?.querySelector('input')?.focus()
    setBusy(true)
    void pay(it, Math.round(n * 100) / 100).finally(() => setBusy(false))
  }
  // Uno que todavía no se guardó se abre como nuevo, con sus datos puestos.
  const details = (): void => openPago(it.nuevo ? { servicioId: x.id, mes, monto: n || undefined } : { ...pago, monto: n || pago.monto })
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget) }} style={at(i)} className="rise hover-row flex items-center gap-2.5 min-h-[50px] px-1.5 border-b border-line last:border-0">
      <ServiceIcon name={x.emoji} />
      <span className="flex-1 min-w-0">
        <span className="block truncate font-medium">{x.nombre}</span>
        <span className="block truncate text-[12px] text-ink-3">{pago.cuota ? `Cuota ${pago.cuota.n} de ${pago.cuota.de}` : x.categoria}</span>
      </span>
      <When it={it} />
      <span className="relative w-[118px] shrink-0">
        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3">$</span>
        <input aria-label={`Importe de ${x.nombre}`} inputMode="decimal" value={text} placeholder="0,00" onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()}
          className="field h-8! pl-6! text-right tabular-nums" />
      </span>
      <Button type="submit" icon={Check} disabled={!(n > 0) || busy} title="Marcar como pagado (Enter en el importe)">Pagado</Button>
      <Menu items={[
        { label: 'Cargar con más datos', icon: PencilSimple, onClick: details },
        ...(pago.cuota ? [] : [{ label: 'Este mes no se paga', icon: ProhibitInset, onClick: () => skip(it, mes) }]),
        null,
        { label: 'Dar de baja el servicio', icon: Power, onClick: () => void toggleServicio(x) },
      ]} trigger={(p) => <IconButton icon={DotsThree} label={`Más opciones de ${x.nombre}`} {...p} />} />
    </form>
  )
}

function Paid({ m, icon, i, onClick }: { m: Movimiento; icon: string; i: number; onClick: () => void }): JSX.Element {
  const p = m.kind === 'fijo' ? m.ref as PagoMensual : null
  const detail = [p ? (p.fecha ? `Pagado el ${p.fecha}` : m.categoria) : `${fechaCorta(m.fecha)} · ${m.categoria}`, p?.cuota && `cuota ${p.cuota.n} de ${p.cuota.de}`, m.metodoPago].filter(Boolean).join(' · ')
  return (
    <button type="button" onClick={onClick} title="Ver o corregir" style={at(i)} className="rise w-full flex items-center gap-2.5 h-[50px] px-1.5 text-left border-b border-line last:border-0 hover:bg-hover transition-colors">
      <ServiceIcon name={icon} />
      <span className="flex-1 min-w-0"><span className="block truncate font-medium">{m.descripcion}</span><span className="block truncate text-[12px] text-ink-3">{detail}</span></span>
      <span className="tabular-nums">{money(m.monto, m.moneda)}</span>
    </button>
  )
}

/** Una barra por mes. La del mes que se mira va llena; al pasar el mouse se lee el importe. */
function Bars({ items, mes, onPick }: { items: { mes: string; total: number }[]; mes: string; onPick: (m: string) => void }): JSX.Element {
  const [over, setOver] = useState<string | null>(null)
  const max = Math.max(1, ...items.map((x) => x.total))
  const shown = items.find((x) => x.mes === over) ?? items.find((x) => x.mes === mes)!
  return (
    <div className="px-1.5 pb-1">
      <p className="h-6 text-[12px] text-ink-3" aria-live="off">{mesLong(shown.mes)}: <span className="text-ink tabular-nums font-medium">{fmtMoney(shown.total)}</span></p>
      <div className="flex items-stretch gap-[2px] h-[128px]" onMouseLeave={() => setOver(null)}>
        {items.map((x) => (
          <button key={x.mes} type="button" aria-label={`${mesLong(x.mes)}: ${fmtMoney(x.total)}`} aria-current={x.mes === mes || undefined} onClick={() => onPick(x.mes)}
            onMouseEnter={() => setOver(x.mes)} onFocus={() => setOver(x.mes)} onBlur={() => setOver(null)} className="flex-1 min-w-0 flex flex-col items-center gap-1.5 rounded-md">
            <span className="flex-1 w-full flex items-end justify-center border-b border-line">
              <span className={cx('w-full max-w-[18px] rounded-t-[4px] transition-[height,background-color] duration-500 ease-(--ease)', x.mes === mes ? 'bg-ink' : over === x.mes ? 'bg-ink-2' : 'bg-ink-3/45')}
                style={{ height: x.total ? `${Math.max(2, x.total / max * 100)}%` : 0 }} />
            </span>
            <span className={cx('text-[11px] leading-4', x.mes === mes ? 'text-ink font-medium' : 'text-ink-3')}>{mesShort(x.mes)}</span>
          </button>
        ))}
      </div>
      <p className="sr-only">{plural(items.length, 'mes', 'meses')}</p>
    </div>
  )
}
