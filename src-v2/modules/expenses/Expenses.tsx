import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowsClockwise, CaretLeft, CaretRight, CloudCheck, CloudSlash, CloudWarning, Desktop, DotsThree, Plus, Receipt, ShoppingBag, type Icon } from '@phosphor-icons/react'
import { currentMes, prevMes, type GastosData, type Movimiento } from '../../../src/plugins/gastos/analytics'
import { mesLong } from '../../../src/plugins/gastos/format'
import type { Gasto, PagoMensual, Servicio, SupabaseHealth } from '../../../src/plugins/gastos/types'
import { plural } from '../../lib/format'
import { useActive } from '../../lib/hooks'
import { call } from '../../lib/ipc'
import { clearIntent, useNav } from '../../lib/nav'
import { Button, cx, IconButton, PageHeader, Tabs } from '../../ui'
import { Menu } from '../../ui/popover'
import { toast, toastError, useHidden } from '../../ui/toast'
import { ConnectForm, ExpenseForm, PaymentForm, ServiceForm } from './Forms'
import { Moves, Services, type Range } from './Lists'
import { Month } from './Month'
import { sync, useExpenses } from './store'
import { Year } from './Year'

type View = 'mes' | 'anio' | 'servicios' | 'pagos'
type Sheet = { kind: 'pago'; initial: Partial<PagoMensual> } | { kind: 'gasto'; initial?: Gasto } | { kind: 'servicio'; initial?: Servicio } | { kind: 'conectar' }

export function Expenses(): JSX.Element {
  const st = useExpenses()
  const hidden = useHidden()
  const active = useActive()
  const { intents } = useNav()
  const [view, setView] = useState<View>('mes')
  const [mes, setMes] = useState(currentMes)
  const [range, setRange] = useState<Range>('anio')
  const search = useRef<HTMLInputElement>(null)
  // `n` cambia en cada apertura: el formulario arranca de cero, y al cerrarse sigue montado para la animación.
  const [sheet, setSheet] = useState<{ n: number; open: boolean; s: Sheet } | null>(null)
  const show = useCallback((s: Sheet) => setSheet((p) => ({ n: (p?.n ?? 0) + 1, open: true, s })), [])
  const close = useCallback(() => setSheet((p) => p && { ...p, open: false }), [])
  const openPago = useCallback((initial: Partial<PagoMensual>) => show({ kind: 'pago', initial }), [show])
  const openMov = useCallback((m: Movimiento) => show(m.kind === 'fijo' ? { kind: 'pago', initial: m.ref as PagoMensual } : { kind: 'gasto', initial: m.ref as Gasto }), [show])
  const editService = useCallback((initial?: Servicio) => show({ kind: 'servicio', initial }), [show])

  // Lo recién borrado no se ve ni suma, aunque todavía se pueda deshacer.
  const data = useMemo<GastosData>(() => (hidden.size ? { ...st.data, pagos: st.data.pagos.filter((p) => !hidden.has(p.id)), gastos: st.data.gastos.filter((g) => !hidden.has(g.id)) } : st.data), [st.data, hidden])

  const intent = intents.expenses
  useEffect(() => {
    if (!intent || !st.ready) return
    clearIntent('expenses')
    if (intent.action === 'pay') openPago(typeof intent.payload === 'string' ? { servicioId: intent.payload } : {})
    if (intent.action === 'new') show({ kind: 'gasto' })
    if (intent.action === 'due') { setView('mes'); setMes(currentMes()) }
  }, [intent, st.ready, openPago, show])

  // El selector de arriba mueve lo que se está mirando: un mes, un año o nada.
  const byYear = view === 'anio' || (view === 'pagos' && range === 'anio')
  const moves = view !== 'servicios' && !(view === 'pagos' && range === 'todo')
  const step = (d: number): void => setMes(prevMes(mes, byYear ? d * 12 : d))
  useEffect(() => {
    if (!active) return
    const key = (e: KeyboardEvent): void => {
      if (e.shiftKey || document.querySelector('[role=dialog]')) return
      const k = e.key.toLowerCase()
      if (e.ctrlKey && !e.altKey && k === 'n') { e.preventDefault(); openPago({ mes }) }
      else if (e.ctrlKey && !e.altKey && k === 'f') { e.preventDefault(); setView('pagos'); search.current?.focus(); search.current?.select() }
      else if (e.altKey && !e.ctrlKey && moves && (k === 'arrowleft' || k === 'arrowright')) { e.preventDefault(); step(k === 'arrowleft' ? 1 : -1) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const s = sheet?.s
  return (
    <div className={cx('@container w-full p-5 flex flex-col gap-3 max-w-[1240px] mx-auto', view === 'mes' ? 'min-h-full' : 'h-full')}>
      <PageHeader title="Gastos" subtitle="Lo que pagás todos los meses y lo que falta">
        <SyncState onConnect={() => show({ kind: 'conectar' })} />
        <Menu items={[
          { label: 'Nuevo gasto suelto', icon: ShoppingBag, onClick: () => show({ kind: 'gasto' }) },
          { label: 'Nuevo servicio', icon: Receipt, onClick: () => editService() },
          null,
          { label: 'Sincronizar ahora', icon: ArrowsClockwise, disabled: st.local, onClick: () => void sync({ force: true }) },
        ]} trigger={(p) => <IconButton icon={DotsThree} label="Más opciones" {...p} />} />
        <Button variant="primary" icon={Plus} title="Cargar pago (Ctrl+N)" onClick={() => openPago({ mes })}>Cargar pago</Button>
      </PageHeader>
      <div className="rise flex items-center gap-2 shrink-0">
        <Tabs<View> label="Vista" value={view} onChange={setView} items={[{ id: 'mes', label: 'Mes' }, { id: 'anio', label: 'Año' }, { id: 'pagos', label: 'Pagos' }, { id: 'servicios', label: 'Servicios' }]} />
        <span className="flex-1" />
        {moves && <>
          {(byYear ? mes.slice(0, 4) !== currentMes().slice(0, 4) : mes !== currentMes()) && <Button variant="ghost" onClick={() => setMes(currentMes())}>Hoy</Button>}
          <IconButton icon={CaretLeft} label={`${byYear ? 'Año' : 'Mes'} anterior (Alt+←)`} onClick={() => step(1)} />
          <span aria-live="polite" className={cx('text-center font-medium tabular-nums', byYear ? 'w-12' : 'w-32')}>{byYear ? mes.slice(0, 4) : mesLong(mes)}</span>
          <IconButton icon={CaretRight} label={`${byYear ? 'Año' : 'Mes'} siguiente (Alt+→)`} onClick={() => step(-1)} />
        </>}
      </div>
      <Problem />
      {st.ready && view === 'mes' && <Month data={data} prefs={st.prefs} mes={mes} setMes={setMes} openMov={openMov} openPago={openPago} newService={() => editService()} />}
      {st.ready && view === 'anio' && <Year data={data} prefs={st.prefs} year={Number(mes.slice(0, 4))} openPago={openPago} />}
      {st.ready && view === 'pagos' && <Moves data={data} mes={mes} range={range} setRange={setRange} search={search} open={openMov} />}
      {st.ready && view === 'servicios' && <Services data={data} prefs={st.prefs} edit={editService} />}

      {s?.kind === 'pago' && <PaymentForm key={sheet!.n} open={sheet!.open} onClose={close} initial={s.initial} />}
      {s?.kind === 'gasto' && <ExpenseForm key={sheet!.n} open={sheet!.open} onClose={close} initial={s.initial} />}
      {s?.kind === 'servicio' && <ServiceForm key={sheet!.n} open={sheet!.open} onClose={close} initial={s.initial} />}
      {s?.kind === 'conectar' && <ConnectForm key={sheet!.n} open={sheet!.open} onClose={close} />}
    </div>
  )
}

/** Cómo está la copia en la nube. Un clic sincroniza (o conecta, si no hay conexión). */
function SyncState({ onConnect }: { onConnect: () => void }): JSX.Element {
  const st = useExpenses()
  const waiting = st.pending > 0 ? `${plural(st.pending, 'cambio', 'cambios')} sin subir` : ''
  const [I, text]: [Icon, string] = st.local ? [Desktop, 'Sólo en este equipo']
    : st.sync === 'busy' ? [ArrowsClockwise, 'Sincronizando…']
      : st.sync === 'error' ? [CloudSlash, waiting || 'Sin conexión']
        : st.sync === 'pending' ? [CloudWarning, waiting] : [CloudCheck, 'Al día']
  return (
    <button type="button" className="btn btn-ghost text-ink-3!" title={st.local ? 'Conectar con Supabase' : st.error ?? 'Sincronizar ahora'} onClick={() => (st.local ? onConnect() : void sync({ force: true }))}>
      <I size={15} className={cx(st.sync === 'busy' && !st.local && 'spin')} />{text}
    </button>
  )
}

/** Sólo aparece si algo necesita atención: no se pudo leer la nube o le faltan tablas. */
function Problem(): JSX.Element | null {
  const st = useExpenses()
  if (st.local) return null
  const copy = (): void => {
    call<SupabaseHealth>('gastos:supabase-health')
      .then((h) => navigator.clipboard.writeText(h.missingSql).then(() => toast('Copiado: pegalo en el SQL Editor de Supabase', 'ok', { ms: 5000 })))
      .catch(toastError)
  }
  const missing = st.missing.length > 0
  if (!missing && st.sync !== 'error') return null
  return (
    <div role="status" className="rise card shrink-0 flex items-center gap-2.5 pl-3.5 pr-2 py-2">
      <CloudWarning size={16} className="text-amber shrink-0" />
      <span className="flex-1">{missing ? `En Supabase ${st.missing.length === 1 ? `falta la tabla «${st.missing[0]}»` : `faltan las tablas ${st.missing.join(', ')}`}. Mientras tanto, eso queda guardado en este equipo.` : `${st.error} Estás viendo la copia de este equipo; lo que cargues se sube después.`}</span>
      {missing && <Button onClick={copy}>Copiar el script</Button>}
      <Button onClick={() => void sync({ force: true })}>Reintentar</Button>
    </div>
  )
}
