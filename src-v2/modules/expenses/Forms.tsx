import { useMemo, useState } from 'react'
import { currentMes, lastKnownMonto, pagoId, planDeCuotas, prevMes } from '../../../src/plugins/gastos/analytics'
import { fmt, hoyDDMM, mesShort, randomId } from '../../../src/plugins/gastos/format'
import { applyLearning, buildLearning } from '../../../src/plugins/gastos/learning'
import { ultimoMetodo } from '../../../src/plugins/gastos/month'
import { CATEGORIAS_VARIABLES, isoDate, METODOS_VARIABLES, parseAmount, parseQuickAdd } from '../../../src/plugins/gastos/quick-add-parser'
import type { Gasto, PagoMensual, Servicio, SupabaseHealth } from '../../../src/plugins/gastos/types'
import { call, errText } from '../../lib/ipc'
import { Button, cx, Field, Switch, Tabs } from '../../ui'
import { Modal } from '../../ui/modal'
import { Select } from '../../ui/popover'
import { toast } from '../../ui/toast'
import { money, removeGasto, removePago, removeServicio, savePlan } from './actions'
import { deleteGasto, done, expenses, saveGasto, savePago, saveServicio, setPrefs, sync } from './store'
import { ICONS } from './ServiceIcon'

interface Base { open: boolean; onClose: () => void }
const METODOS = ['MP', 'HB', 'Deb. aut', 'Suc. virtual', 'Efectivo', 'Otro']
const round = (n: number): number => Math.round(n * 100) / 100
const num = (t: string): number => round(parseAmount(t) ?? 0)
/** «2312» → «23/12» mientras se escribe */
const ddmm = (v: string): string => { const d = v.replace(/\D/g, '').slice(0, 4); return d.length <= 2 ? d : `${d.slice(0, 2)}/${d.slice(2)}` }
const isDay = (v: string): boolean => { const [d, m] = v.split('/').map(Number); return v.length === 5 && d! >= 1 && d! <= 31 && m! >= 1 && m! <= 12 }
const options = (list: readonly string[], extra?: string): { id: string; label: string }[] => [...new Set([...list, ...(extra ? [extra] : [])])].map((x) => ({ id: x, label: x }))

function Footer({ onClose, onDelete, ok = true, label = 'Guardar' }: { onClose: () => void; onDelete?: () => void; ok?: boolean; label?: string }): JSX.Element {
  return <>
    {onDelete && <Button variant="danger" className="mr-auto" onClick={onDelete}>Borrar</Button>}
    <Button onClick={onClose}>Cancelar</Button><Button type="submit" variant="primary" disabled={!ok}>{label}</Button>
  </>
}

// ── Pago de un servicio ──────────────────────────────────────────────────────

interface Row { monto: string; vence: string; fecha: string }

export function PaymentForm({ open, onClose, initial }: Base & { initial: Partial<PagoMensual> }): JSX.Element {
  const { servicios, pagos } = expenses().data
  const before = initial.id ? initial as PagoMensual : undefined
  const cuota = initial.cuota ?? undefined
  const list = servicios.filter((x) => x.activo || x.id === initial.servicioId)
  const guess = (sid: string, m: string): string => { const n = lastKnownMonto(pagos.filter((p) => p.pagado), sid, m); return n ? fmt(n) : '' }
  const [sid, setSid] = useState(initial.servicioId ?? list[0]?.id ?? '')
  const [mes, setMes] = useState(initial.mes ?? currentMes())
  // Un pendiente sin tocar guarda un importe viejo: se propone el último que se pagó.
  const stale = before && !before.pagado && !before.fecha && !cuota
  const [monto, setMonto] = useState(() => (stale && guess(sid, mes)) || (initial.monto ? fmt(initial.monto) : guess(sid, mes)))
  const [touched, setTouched] = useState(Boolean(initial.monto))
  const [fecha, setFecha] = useState(initial.fecha ?? (before ? '' : hoyDDMM()))
  const [metodo, setMetodo] = useState(initial.metodoPago ?? ultimoMetodo(pagos, sid) ?? 'MP')
  const [pagado, setPagado] = useState((initial.pagado ?? true) || Boolean(initial.fecha))
  const [notas, setNotas] = useState(initial.notas ?? '')
  const [vence, setVence] = useState(cuota?.vence ?? '')
  const [n, setN] = useState(1)
  const [rows, setRows] = useState<Row[]>([])
  const [plan] = useState(() => `plan-${crypto.randomUUID().slice(0, 8)}`)

  const total = num(monto)
  /** Partes iguales, sin perder los vencimientos y las fechas ya cargadas. */
  const split = (t: number, k: number): Row[] => k < 2 ? [] : planDeCuotas({ plan, servicioId: sid, desde: mes, total: t, cuotas: k, primera: { pagado: false } })
    .map((c, i) => ({ monto: c.monto > 0 ? fmt(c.monto) : '', vence: rows[i]?.vence ?? '', fecha: rows[i]?.fecha ?? (i === 0 && pagado ? fecha : '') }))
  const pick = (id: string): void => {
    setSid(id)
    if (before) return
    if (!touched) setMonto(guess(id, mes))
    setMetodo(ultimoMetodo(pagos, id) ?? metodo)
  }
  const edit = (i: number, p: Partial<Row>): void => {
    const next = rows.map((r, j) => {
      if (j === i) return { ...r, ...p }
      // El primer vencimiento completa los demás: mismo día, un mes después.
      return i === 0 && p.vence && isDay(p.vence) && !r.vence ? { ...r, vence: `${p.vence.slice(0, 2)}/${prevMes(mes, -j).slice(5)}` } : r
    })
    setRows(next)
    if (p.monto !== undefined) { const t = round(next.reduce((a, r) => a + num(r.monto), 0)); setMonto(t ? fmt(t) : '') }
  }

  // Un solo pago por servicio y mes: si ya había uno, se actualiza ese. Las cuotas van aparte.
  const slot = cuota || n > 1 ? undefined : pagos.find((p) => p.servicioId === sid && p.mes === mes && p.id !== initial.id && !p.cuota)
  const datesOk = [fecha, vence, ...rows.flatMap((r) => [r.vence, r.fecha])].every((x) => !x || isDay(x))
  const ok = Boolean(sid) && /^\d{4}-\d{2}$/.test(mes) && total > 0 && datesOk && rows.every((r) => num(r.monto) > 0)

  const submit = async (): Promise<void> => {
    if (!ok) return
    onClose()
    const extra = { metodoPago: metodo || undefined, notas: notas.trim() || undefined }
    if (n > 1) {
      // La primera cuota toma el lugar de la factura del mes: si no, el servicio seguiría figurando como pendiente.
      const bill = before ?? pagos.find((p) => p.servicioId === sid && p.mes === mes && !p.cuota && !p.pagado)
      const id = bill?.id ?? (pagos.some((p) => p.id === pagoId(sid, mes)) ? undefined : pagoId(sid, mes))
      const cuotas = planDeCuotas({ plan, servicioId: sid, desde: mes, total, cuotas: n, primera: { ...(id ? { id } : {}), pagado: false, notas: extra.notas } }).map((c, i) => {
        const r = rows[i]!
        return { ...c, monto: num(r.monto), fecha: r.fecha || undefined, pagado: Boolean(r.fecha), metodoPago: extra.metodoPago, cuota: { ...c.cuota!, ...(r.vence ? { vence: r.vence } : {}) } }
      })
      await savePlan(cuotas, bill)
      return
    }
    const p: PagoMensual = {
      id: (slot ?? before)?.id ?? pagoId(sid, mes), servicioId: sid, mes, monto: total, fecha: fecha || undefined, pagado, ...extra,
      ...(cuota ? { cuota: { plan: cuota.plan, n: cuota.n, de: cuota.de, ...(vence ? { vence } : {}) } } : {}),
    }
    if (await savePago(p)) toast(`${servicios.find((x) => x.id === sid)?.nombre ?? 'Pago'}: ${money(total)}`)
  }

  return (
    <Modal open={open} onClose={onClose} onSubmit={() => void submit()} width={n > 1 ? 560 : 460}
      title={cuota ? `Cuota ${cuota.n} de ${cuota.de}` : before ? 'Editar pago' : 'Cargar pago'}
      subtitle={slot ? 'Ya hay un pago de este servicio en ese mes: se reemplaza.' : undefined}
      footer={<Footer onClose={onClose} ok={ok} onDelete={before ? () => { onClose(); removePago(before) } : undefined} />}>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
        <div className="col-span-2"><Field label="Servicio"><Select field label="Servicio" value={sid} onChange={pick} placeholder="Primero creá un servicio" options={list.map((x) => ({ id: x.id, label: x.nombre }))} /></Field></div>
        <Field label="Mes"><input type="month" className="field" value={mes} onChange={(e) => { setMes(e.target.value); if (!touched && !before) setMonto(guess(sid, e.target.value)) }} /></Field>
        <Field label={n > 1 ? 'Total del plan' : 'Importe'}>
          <input autoFocus inputMode="decimal" className="field text-right tabular-nums" value={monto} placeholder="0,00" onFocus={(e) => e.target.select()}
            onChange={(e) => { setMonto(e.target.value); setTouched(true); setRows(split(num(e.target.value), n)) }} />
        </Field>
        {n < 2 && <Field label="Pagado el" error={fecha && !isDay(fecha) ? 'Día y mes, por ejemplo 23/12' : undefined}>
          <input className="field tabular-nums" value={fecha} placeholder="DD/MM" onChange={(e) => { const v = ddmm(e.target.value); setFecha(v); if (isDay(v)) setPagado(true) }} />
        </Field>}
        <Field label="Medio de pago"><Select field label="Medio de pago" value={metodo} onChange={setMetodo} options={options(METODOS, metodo)} /></Field>
        {cuota && <Field label="Vence el"><input className="field tabular-nums" value={vence} placeholder="DD/MM" onChange={(e) => setVence(ddmm(e.target.value))} /></Field>}
        <div className={cx(!cuota && n < 2 && 'col-span-2')}><Field label="Nota"><input className="field" value={notas} maxLength={500} placeholder="Opcional" onChange={(e) => setNotas(e.target.value)} /></Field></div>
        {!cuota && (
          <div className="col-span-2 flex items-center gap-3">
            <Tabs label="En cuotas" value={String(n)} onChange={(v) => { const k = Number(v); setN(k); setRows(split(total, k)) }} items={[{ id: '1', label: 'Un pago' }, { id: '2', label: '2 cuotas' }, { id: '3', label: '3 cuotas' }]} />
            {n < 2 && <><span className="flex-1 text-right">Ya está pagado</span><Switch on={pagado} onChange={(v) => { setPagado(v); if (!v) setFecha('') }} label="Ya está pagado" /></>}
          </div>
        )}
        {cuota && <div className="col-span-2 flex items-center gap-3"><span className="flex-1">Ya está pagada</span><Switch on={pagado} onChange={(v) => { setPagado(v); if (!v) setFecha('') }} label="Ya está pagada" /></div>}
        {n > 1 && (
          <div className="col-span-2 rounded-[10px] bg-well p-3">
            <div className="grid grid-cols-[52px_1fr_1fr_1.4fr] gap-x-2 gap-y-1.5 items-center">
              {['Cuota', 'Vence', 'Pagada el', 'Importe'].map((h) => <span key={h} className="text-[12px] text-ink-3">{h}</span>)}
              {rows.map((r, i) => [
                <span key={`${i}a`}>{i + 1} · {mesShort(prevMes(mes, -i))}</span>,
                <input key={`${i}b`} aria-label={`Vencimiento de la cuota ${i + 1}`} className="field h-8! tabular-nums" aria-invalid={Boolean(r.vence) && !isDay(r.vence)} value={r.vence} placeholder="DD/MM" onChange={(e) => edit(i, { vence: ddmm(e.target.value) })} />,
                <input key={`${i}c`} aria-label={`Fecha de pago de la cuota ${i + 1}`} className="field h-8! tabular-nums" aria-invalid={Boolean(r.fecha) && !isDay(r.fecha)} value={r.fecha} placeholder="Sin pagar" onChange={(e) => edit(i, { fecha: ddmm(e.target.value) })} />,
                <input key={`${i}d`} aria-label={`Importe de la cuota ${i + 1}`} className="field h-8! text-right tabular-nums" inputMode="decimal" value={r.monto} placeholder="0,00" onChange={(e) => edit(i, { monto: e.target.value })} />,
              ])}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

// ── Servicio ─────────────────────────────────────────────────────────────────

export function ServiceForm({ open, onClose, initial }: Base & { initial?: Servicio }): JSX.Element {
  const { data, prefs } = expenses()
  const [nombre, setNombre] = useState(initial?.nombre ?? '')
  const [emoji, setEmoji] = useState(initial?.emoji || 'zap')
  const [categoria, setCategoria] = useState(initial?.categoria ?? '')
  const [cuenta, setCuenta] = useState(initial?.numeroCuenta ?? '')
  const [dia, setDia] = useState(String(prefs.diasVencimiento?.[initial?.id ?? ''] ?? ''))
  const [activo, setActivo] = useState(initial?.activo ?? true)
  const cats = [...new Set([...data.servicios.map((x) => x.categoria).filter(Boolean), 'Casa', 'Streaming', 'Impuesto'])].slice(0, 7)
  const day = Number(dia), dayOk = !dia || (Number.isInteger(day) && day >= 1 && day <= 31)
  const submit = async (): Promise<void> => {
    if (!nombre.trim() || !dayOk) return
    onClose()
    const id = initial?.id ?? randomId()
    const dias = { ...prefs.diasVencimiento }
    if (dia) dias[id] = day
    else delete dias[id]
    const orden = initial?.orden ?? Math.max(0, ...data.servicios.map((x) => x.orden)) + 1
    if (!await saveServicio({ id, nombre: nombre.trim(), emoji, categoria: categoria.trim() || 'Otro', numeroCuenta: cuenta.trim() || undefined, activo, orden })) return
    setPrefs({ diasVencimiento: dias })
    toast('Servicio guardado')
  }
  return (
    <Modal open={open} onClose={onClose} onSubmit={() => void submit()} title={initial ? 'Editar servicio' : 'Nuevo servicio'} subtitle={initial ? undefined : 'Algo que pagás todos los meses.'}
      footer={<Footer onClose={onClose} ok={Boolean(nombre.trim()) && dayOk} onDelete={initial ? () => { void removeServicio(initial).then((ok) => { if (ok) onClose() }) } : undefined} />}>
      <div className="flex flex-col gap-4">
        <Field label="Nombre"><input autoFocus className="field" value={nombre} maxLength={100} placeholder="Luz, internet, expensas…" onChange={(e) => setNombre(e.target.value)} /></Field>
        <div role="radiogroup" aria-label="Ícono" className="flex flex-wrap gap-1">
          {[...Object.entries(ICONS)].map(([id, I]) => (
            <button key={id} type="button" role="radio" aria-checked={emoji === id} aria-label={id} onClick={() => setEmoji(id)} className={cx('grid place-items-center w-[34px] h-[34px] rounded-lg transition-colors', emoji === id ? 'bg-ink text-card' : 'text-ink-2 hover:bg-hover')}><I size={17} /></button>
          ))}
        </div>
        <div>
          <Field label="Categoría"><input className="field" value={categoria} maxLength={60} placeholder="Casa" onChange={(e) => setCategoria(e.target.value)} /></Field>
          <div className="mt-2 flex flex-wrap gap-1.5">{cats.map((c) => <button key={c} type="button" aria-pressed={categoria === c} onClick={() => setCategoria(c)} className={cx('h-6 px-2.5 rounded-full border text-[12px] transition-colors', categoria === c ? 'border-ink text-ink' : 'border-line text-ink-2 hover:border-line-strong')}>{c}</button>)}</div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Número de cuenta"><input className="field" value={cuenta} maxLength={100} placeholder="Opcional" onChange={(e) => setCuenta(e.target.value)} /></Field>
          <Field label="Día que vence" error={dayOk ? undefined : 'Un número del 1 al 31'}><input className="field tabular-nums" inputMode="numeric" value={dia} placeholder="Opcional" onChange={(e) => setDia(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Field>
        </div>
        <p className="-mt-2 text-[12px] text-ink-3">Con el día cargado, Setto te avisa el día anterior y el mismo día.</p>
        {initial && <div className="flex items-center"><span className="flex-1">Lo sigo pagando</span><Switch on={activo} onChange={setActivo} label="Lo sigo pagando" /></div>}
      </div>
    </Modal>
  )
}

// ── Gasto suelto ─────────────────────────────────────────────────────────────

export function ExpenseForm({ open, onClose, initial }: Base & { initial?: Gasto }): JSX.Element {
  const { data, prefs } = expenses()
  const learning = useMemo(() => buildLearning(data.gastos), [data.gastos])
  const [quick, setQuick] = useState('')
  const [f, setF] = useState(() => ({
    monto: initial ? fmt(initial.monto) : '', descripcion: initial?.descripcion ?? '', categoria: initial?.categoria ?? 'Otro',
    metodoPago: initial?.metodoPago ?? prefs.lastMetodo ?? 'Efectivo', moneda: initial?.moneda ?? 'ARS' as const, fecha: initial?.fecha ?? isoDate(new Date()), notas: initial?.notas ?? '',
  }))
  const put = (p: Partial<typeof f>): void => setF((x) => ({ ...x, ...p }))
  const read = (t: string): void => {
    setQuick(t)
    if (!t.trim()) return
    const r = applyLearning(parseQuickAdd(t), learning)
    put({ monto: r.monto ? fmt(r.monto) : '', descripcion: r.descripcion.charAt(0).toUpperCase() + r.descripcion.slice(1), categoria: r.categoria, moneda: r.moneda, fecha: r.fecha, metodoPago: r.metodoPago ?? prefs.lastMetodo ?? 'Efectivo' })
  }
  const ok = num(f.monto) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(f.fecha)
  const submit = async (): Promise<void> => {
    if (!ok) return
    onClose()
    const now = new Date().toISOString()
    const g: Gasto = {
      id: initial?.id ?? randomId(), fecha: f.fecha, monto: num(f.monto), descripcion: f.descripcion.trim() || f.categoria, categoria: f.categoria, metodoPago: f.metodoPago, moneda: f.moneda,
      notas: f.notas.trim() || undefined, created_at: initial?.created_at ?? now, updated_at: now,
    }
    if (!await saveGasto(g)) return
    if (!initial) setPrefs({ lastMetodo: g.metodoPago })
    done(`${g.descripcion}: ${money(g.monto, g.moneda)}`, () => (initial ? saveGasto(initial) : deleteGasto(g.id)))
  }
  return (
    <Modal open={open} onClose={onClose} onSubmit={() => void submit()} width={460} title={initial ? 'Editar gasto' : 'Nuevo gasto'} subtitle={initial ? undefined : 'Algo que no se repite todos los meses.'}
      footer={<Footer onClose={onClose} ok={ok} onDelete={initial ? () => { onClose(); removeGasto(initial) } : undefined} />}>
      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
        {!initial && <div className="col-span-2"><Field label="Escribilo como te salga" hint="Se completa solo lo de abajo."><input autoFocus className="field" value={quick} placeholder="1500 super efectivo ayer" onChange={(e) => read(e.target.value)} /></Field></div>}
        <Field label="Importe"><input autoFocus={Boolean(initial)} inputMode="decimal" className="field text-right tabular-nums" value={f.monto} placeholder="0,00" onChange={(e) => put({ monto: e.target.value })} /></Field>
        <div><span className="block mb-1.5 font-medium">Moneda</span><Tabs label="Moneda" value={f.moneda} onChange={(moneda) => put({ moneda })} items={[{ id: 'ARS', label: 'Pesos' }, { id: 'USD', label: 'Dólares' }]} /></div>
        <div className="col-span-2"><Field label="Qué fue"><input className="field" value={f.descripcion} maxLength={200} onChange={(e) => put({ descripcion: e.target.value })} /></Field></div>
        <Field label="Categoría"><Select field label="Categoría" value={f.categoria} onChange={(categoria) => put({ categoria })} options={options([...CATEGORIAS_VARIABLES, ...data.gastos.map((g) => g.categoria)], f.categoria)} /></Field>
        <Field label="Medio de pago"><Select field label="Medio de pago" value={f.metodoPago} onChange={(metodoPago) => put({ metodoPago })} options={options(METODOS_VARIABLES, f.metodoPago)} /></Field>
        <Field label="Fecha"><input type="date" className="field" value={f.fecha} onChange={(e) => put({ fecha: e.target.value })} /></Field>
        <Field label="Nota"><input className="field" value={f.notas} maxLength={500} placeholder="Opcional" onChange={(e) => put({ notas: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

// ── Conexión con la nube ─────────────────────────────────────────────────────

export function ConnectForm({ open, onClose }: Base): JSX.Element {
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (): Promise<void> => {
    setBusy(true); setError('')
    try {
      const h = await call<SupabaseHealth>('gastos:supabase-test', url, key)
      if (!h.reachable || !h.authOk) { setError(h.error ?? 'No se pudo conectar. Revisá la dirección y la clave.'); return }
      await call('gastos:supabase-config-save', { url: h.url, serviceKey: key })
      onClose()
      toast('Conectado')
      void sync({ force: true })
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open={open} onClose={onClose} onSubmit={() => void submit()} title="Conectar con Supabase" subtitle="Guarda una copia de tus gastos en tu propio proyecto y los tenés en todas tus computadoras."
      footer={<Footer onClose={onClose} label={busy ? 'Probando…' : 'Conectar'} ok={!busy && Boolean(url.trim() && key.trim())} />}>
      <div className="flex flex-col gap-4">
        <Field label="Dirección del proyecto"><input autoFocus className="field" value={url} placeholder="https://tu-proyecto.supabase.co" onChange={(e) => setUrl(e.target.value)} /></Field>
        <Field label="Clave secreta" error={error} hint="En Supabase: Project Settings → API Keys. Queda cifrada en este equipo."><input type="password" autoComplete="off" className="field" value={key} onChange={(e) => setKey(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
