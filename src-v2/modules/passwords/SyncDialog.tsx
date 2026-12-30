import { useEffect, useState } from 'react'
import { credentialsApi } from '../../../src/plugins/credentials/data'
import { masterPasswordProblem } from '../../../src/plugins/credentials/e2e-view'
import { estimateStrength } from '../../../src/plugins/credentials/strength'
import type { E2EResult, E2EStatus } from '../../../src/plugins/credentials/types'
import { plural } from '../../lib/format'
import { errText } from '../../lib/ipc'
import { Button, Field, Switch } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { toast } from '../../ui/toast'
import { passwordsChanged } from './sync'

const PASS = { type: 'password', autoComplete: 'new-password', maxLength: 1024, spellCheck: false, className: 'field' } as const

const moved = (r: E2EResult): string =>
  [r.pulled && plural(r.pulled, 'contraseña traída', 'contraseñas traídas'), r.pushed && plural(r.pushed, 'subida', 'subidas')].filter(Boolean).join(' y ')

/**
 * Contraseñas entre computadoras: activarla, desbloquearla en otra PC y administrarla.
 * La contraseña maestra va a main y no vuelve; Supabase sólo recibe lo cifrado.
 */
export function SyncDialog({ open, status, onClose, onStatus }: {
  open: boolean; status: E2EStatus | null; onClose: () => void; onStatus: (s: E2EStatus) => void
}): JSX.Element {
  const [current, setCurrent] = useState('')
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [remember, setRemember] = useState(true)
  const [changing, setChanging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Lo que se hace se decide al abrir: si no, al terminar cambiaría justo antes de cerrarse.
  const [kind, setKind] = useState<'setup' | 'unlock' | 'manage'>('setup')
  const clear = (): void => { setCurrent(''); setPass(''); setAgain(''); setError('') }
  useEffect(() => {
    if (!open) return
    clear(); setChanging(false); setRemember(true)
    setKind(status?.state === 'unlocked' ? 'manage' : status?.state === 'locked' ? 'unlock' : 'setup')
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (op: Promise<E2EResult>, ok: (r: E2EResult) => string, stay = false): Promise<void> => {
    setBusy(true); setError('')
    try {
      const r = await op
      onStatus(r.status)
      passwordsChanged()
      if (!r.ok) {
        // Otra PC la activó mientras tanto: lo que corresponde es ingresar aquella.
        if (kind === 'setup' && r.status.state === 'locked') { clear(); setKind('unlock') }
        setError(r.error ?? 'No se pudo completar')
        return
      }
      toast(ok(r), 'ok', { ms: 3500 })
      if (stay) { clear(); setChanging(false) } else onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const creating = kind === 'setup' || changing
  const submit = (): void => {
    if (busy) return
    if (creating) {
      const problem = masterPasswordProblem(pass, again)
      if (problem) { setError(problem); return }
      if (changing) void run(credentialsApi.e2eChange(current, pass), () => 'Contraseña maestra cambiada')
      else void run(credentialsApi.e2eSetup(pass, remember), (r) => ['Sincronización activada', moved(r)].filter(Boolean).join(': '))
    } else if (kind === 'unlock' && current) {
      void run(credentialsApi.e2eUnlock(current, remember), (r) => moved(r) || 'Sincronización lista')
    }
  }
  const disable = async (): Promise<void> => {
    if (await confirm({
      title: '¿Dejar de sincronizar las contraseñas?', confirmLabel: 'Dejar de sincronizar', danger: true,
      message: 'Se borran de Supabase todas las copias cifradas. Cada computadora conserva las contraseñas que ya tiene; las que todavía no se bajaron a ninguna se pierden.',
    })) void run(credentialsApi.e2eDisable(), () => 'Las contraseñas ya no se sincronizan')
  }

  const strength = pass ? estimateStrength(pass) : null
  const edit = (set: (v: string) => void) => (e: { target: { value: string } }): void => { set(e.target.value); setError('') }
  const rememberRow = (on: boolean, set: (v: boolean) => void): JSX.Element => (
    <div className="flex items-center gap-3">
      <div className="flex-1"><p className="font-medium">Recordarla en esta computadora</p><p className="mt-0.5 text-[12px] text-ink-3">Queda protegida por el sistema. Si no, se pide cada vez.</p></div>
      <Switch label="Recordarla en esta computadora" on={on} onChange={set} />
    </div>
  )
  const newOnes = (
    <>
      <Field label={changing ? 'Contraseña maestra nueva' : 'Contraseña maestra'} hint={strength ? `${strength.label}.${strength.score < 3 ? ' Lo mejor son cuatro o cinco palabras sueltas.' : ''}` : 'Al menos 10 caracteres. Lo mejor son cuatro o cinco palabras sueltas.'}>
        <input {...PASS} value={pass} onChange={edit(setPass)} />
      </Field>
      <Field label="Repetila" error={error}><input {...PASS} value={again} aria-invalid={!!error} onChange={edit(setAgain)} /></Field>
    </>
  )
  const [title, subtitle, action] = changing ? ['Cambiar la contraseña maestra', 'Tus otras computadoras te van a pedir la nueva.', 'Cambiarla']
    : kind === 'setup' ? ['Sincronizar las contraseñas', 'Se cifran acá con una contraseña maestra que sólo sabés vos. A Supabase llegan ilegibles.', 'Activar']
      : kind === 'unlock' ? ['Ingresá tu contraseña maestra', 'La que elegiste al activar la sincronización en tu otra computadora.', 'Desbloquear']
        : ['Contraseñas sincronizadas', 'Cifradas con tu contraseña maestra.', '']
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose() }} width={430} title={title!} subtitle={subtitle} onSubmit={submit}
      footer={action
        ? <><Button disabled={busy} onClick={changing ? () => { clear(); setChanging(false) } : onClose}>{changing ? 'Volver' : 'Cancelar'}</Button><Button variant="primary" type="submit" disabled={busy || (creating ? !pass || !again || (changing && !current) : !current)}>{busy ? 'Un momento…' : action}</Button></>
        : <><Button variant="danger" className="mr-auto" disabled={busy} onClick={() => void disable()}>Dejar de sincronizar</Button><Button onClick={onClose}>Listo</Button></>}>
      <div className="flex flex-col gap-4">
        {kind === 'setup' && <>
          {newOnes}
          <p className="rounded-[10px] bg-well px-3 py-2.5"><span className="font-medium">No se puede recuperar.</span> Anotala fuera de Setto: si la olvidás, lo que esté en Supabase no se puede leer. Lo guardado en cada computadora sigue ahí.</p>
          {rememberRow(remember, setRemember)}
        </>}
        {kind === 'unlock' && <>
          <Field label="Contraseña maestra" error={error}><input {...PASS} autoComplete="off" value={current} aria-invalid={!!error} onChange={edit(setCurrent)} /></Field>
          {rememberRow(remember, setRemember)}
        </>}
        {kind === 'manage' && (changing ? <>
          <Field label="Contraseña maestra actual"><input {...PASS} autoComplete="off" value={current} onChange={edit(setCurrent)} /></Field>
          {newOnes}
        </> : <>
          {rememberRow(!!status?.remembered, (v) => void run(credentialsApi.e2eRemember(v), () => (v ? 'Se recuerda en esta computadora' : 'Ya no se recuerda'), true))}
          <div className="flex items-center gap-3">
            <div className="flex-1"><p className="font-medium">Contraseña maestra</p><p className="mt-0.5 text-[12px] text-ink-3">Al cambiarla se vuelve a cifrar todo.</p></div>
            <Button disabled={busy} onClick={() => { clear(); setChanging(true) }}>Cambiar…</Button>
          </div>
          {error && <p role="alert" className="text-red">{error}</p>}
        </>)}
      </div>
    </Modal>
  )
}
