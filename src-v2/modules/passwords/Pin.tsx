import { useEffect, useState } from 'react'
import { credentialsApi } from '../../../src/plugins/credentials/data'
import type { LockStatus } from '../../../src/plugins/credentials/types'
import { errText } from '../../lib/ipc'
import { Button, Field } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { Select } from '../../ui/popover'
import { toast } from '../../ui/toast'

let show: ((resolve: (ok: boolean) => void) => void) | null = null
/** Pide el PIN. true = desbloqueado. */
export const askPin = (): Promise<boolean> => new Promise((resolve) => { if (show) show(resolve); else resolve(false) })

const PIN_INPUT = { type: 'password', inputMode: 'numeric', autoComplete: 'off', maxLength: 12, className: 'field tracking-[0.3em]' } as const
const digits = (s: string): string => s.replace(/\D/g, '')

export function PinHost(): JSX.Element {
  const [req, setReq] = useState<{ resolve: (ok: boolean) => void } | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    show = (resolve) => { setPin(''); setError(''); setReq((prev) => { prev?.resolve(false); return { resolve } }) }
    return () => { show = null }
  }, [])
  const done = (ok: boolean): void => { req?.resolve(ok); setReq(null); setPin('') }
  const submit = async (): Promise<void> => {
    try {
      const r = await credentialsApi.verifyPin(pin)
      if (r.ok) { window.dispatchEvent(new Event('setto2:passwords')); done(true); return }
      setPin('')
      setError(r.retryInMs ? `Demasiados intentos. Probá en ${Math.ceil(r.retryInMs / 1000)} s.` : 'Ese no es el PIN')
    } catch (e) { setError(errText(e)) }
  }
  return (
    <Modal open={!!req} onClose={() => done(false)} title="Ingresá tu PIN" subtitle="Las claves están bloqueadas." width={360} onSubmit={() => void submit()}
      footer={<><Button onClick={() => done(false)}>Cancelar</Button><Button variant="primary" type="submit" disabled={pin.length < 4}>Desbloquear</Button></>}>
      <Field label="PIN" error={error}><input {...PIN_INPUT} value={pin} onChange={(e) => setPin(digits(e.target.value))} aria-invalid={!!error} /></Field>
    </Modal>
  )
}

const MINUTES = ['1', '5', '15', '30', '60'].map((m) => ({ id: m, label: m === '1' ? '1 minuto' : `${m} minutos` }))

/** Activar, cambiar o quitar el PIN. */
export function PinSettings({ open, status, onClose, onSaved }: { open: boolean; status: LockStatus | null; onClose: () => void; onSaved: (s: LockStatus) => void }): JSX.Element {
  const has = !!status?.pinEnabled
  const [current, setCurrent] = useState('')
  const [pin, setPin] = useState('')
  const [minutes, setMinutes] = useState('5')
  const [error, setError] = useState('')
  useEffect(() => { if (open) { setCurrent(''); setPin(''); setError(''); setMinutes(String(status?.minutes ?? 5)) } }, [open, status?.minutes])
  const apply = async (p: { pin: string | null }): Promise<void> => {
    try {
      onSaved(await credentialsApi.setPin({ pin: p.pin, currentPin: has ? current : undefined, minutes: Number(minutes) }))
      toast(p.pin === null ? 'PIN quitado' : 'PIN guardado')
      onClose()
    } catch (e) { setError(errText(e)) }
  }
  const remove = async (): Promise<void> => {
    if (await confirm({ title: '¿Quitar el PIN?', message: 'Cualquiera que use esta computadora con Setto abierto va a poder copiar tus claves.', confirmLabel: 'Quitar PIN', danger: true })) await apply({ pin: null })
  }
  return (
    <Modal open={open} onClose={onClose} title={has ? 'Cambiar el PIN' : 'Proteger con PIN'} subtitle="Setto lo pide antes de copiar o mostrar una contraseña." width={400} onSubmit={() => void apply({ pin })}
      footer={<>{has && <Button variant="danger" className="mr-auto" disabled={current.length < 4} onClick={() => void remove()}>Quitar PIN</Button>}<Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" disabled={pin.length < 4 || (has && current.length < 4)}>Guardar PIN</Button></>}>
      <div className="flex flex-col gap-4">
        {has && <Field label="PIN actual"><input {...PIN_INPUT} value={current} onChange={(e) => setCurrent(digits(e.target.value))} /></Field>}
        <Field label={has ? 'PIN nuevo' : 'PIN'} hint="Entre 4 y 12 números." error={error}><input {...PIN_INPUT} value={pin} onChange={(e) => setPin(digits(e.target.value))} /></Field>
        <Field label="Volver a pedirlo después de"><Select field label="Minutos" value={minutes} options={MINUTES} onChange={setMinutes} /></Field>
      </div>
    </Modal>
  )
}
