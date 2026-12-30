import { useEffect, useState } from 'react'
import { CheckCircle, WarningCircle } from '@phosphor-icons/react'
import { validateDraft, type SqlAuth, type SqlProfile, type SqlProfileDraft, type SqlTestResult } from '../../../src/plugins/connections/sql'
import { connColor, setConnColor } from '../../../src/plugins/sql-runner/object-prefs'
import { call, errText } from '../../lib/ipc'
import { Button, cx, Field, Switch } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { toast } from '../../ui/toast'
import { ConnColorPicker } from './ConnColor'

const EMPTY: SqlProfileDraft = { name: '', server: '', database: '', auth: 'sql', user: '', tag: '', trustCert: true }
const AUTH: { id: SqlAuth; label: string; hint: string }[] = [
  { id: 'sql', label: 'SQL Server', hint: 'Usuario y contraseña' },
  { id: 'windows', label: 'Windows', hint: window.api.platform === 'win32' ? 'Tu sesión de Windows' : 'Sólo desde una PC con Windows' },
]

/** Alta y edición de una conexión. Al guardar se prueba. */
export function ConnectionEditor({ open, profile, problem, onClose, onSaved, onDeleted }: {
  open: boolean; profile: SqlProfile | null; problem?: string; onClose: () => void; onSaved: (p: SqlProfile) => void; onDeleted: () => void
}): JSX.Element {
  const [f, setF] = useState<SqlProfileDraft>(EMPTY)
  const [color, setColor] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<ReturnType<typeof validateDraft>>({})
  const [test, setTest] = useState<SqlTestResult | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setF(profile ? { id: profile.id, name: profile.name, server: profile.server, database: profile.database, auth: profile.auth, user: profile.user, tag: profile.tag, trustCert: profile.trustCert } : EMPTY)
    setColor(profile ? connColor(profile.id) : null); setPassword(''); setErrors({}); setTest(null); setBusy(false)
  }, [open, profile])
  const set = (p: Partial<SqlProfileDraft>): void => { setF((s) => ({ ...s, ...p })); setTest(null) }
  const save = async (): Promise<void> => {
    if (busy) return
    const draft = { ...f, ...(password ? { password } : {}) }
    const e = validateDraft(draft, !!profile?.hasPassword)
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const saved = await call<SqlProfile>('sql:save', draft)
      setConnColor(saved.id, color)
      const r = await call<SqlTestResult>('sql:test', saved.id)
      setF((s) => ({ ...s, id: saved.id }))
      onSaved(saved)
      if (r.ok) { toast('Conexión guardada y probada'); onClose() } else setTest(r)
    } catch (err) { setTest({ ok: false, detail: errText(err), at: Date.now() }) } finally { setBusy(false) }
  }
  const remove = async (): Promise<void> => {
    if (!profile || !await confirm({ title: `¿Borrar ${profile.name}?`, message: 'Se borra la conexión con su contraseña. Tus consultas no se tocan.', confirmLabel: 'Borrar', danger: true })) return
    try { await call('sql:delete', profile.id); setConnColor(profile.id, null); onDeleted(); onClose() } catch (err) { setTest({ ok: false, detail: errText(err), at: Date.now() }) }
  }
  const note = test ? { ok: test.ok, text: test.detail } : problem ? { ok: false, text: problem } : null
  return (
    <Modal open={open} onClose={onClose} title={profile ? 'Editar conexión' : 'Nueva conexión'} subtitle="La contraseña se guarda cifrada en esta computadora." width={480} onSubmit={() => void save()}
      footer={<>{profile && <Button variant="danger" className="mr-auto" onClick={() => void remove()}>Borrar</Button>}<Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" disabled={busy}>{busy ? 'Probando…' : 'Guardar y probar'}</Button></>}>
      <div className="flex flex-col gap-4">
        {note && <p className={cx('fade flex gap-2 rounded-lg px-3 py-2 break-words', note.ok ? 'bg-green-soft text-green' : 'bg-red-soft text-red')}>{note.ok ? <CheckCircle size={16} className="shrink-0 mt-px" /> : <WarningCircle size={16} className="shrink-0 mt-px" />}<span className="min-w-0 selectable">{note.text}</span></p>}
        <div className="grid grid-cols-[2fr_1fr] gap-3">
          <Field label="Nombre" error={errors.name}><input className="field" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="QA principal" aria-invalid={!!errors.name} /></Field>
          <Field label="Etiqueta"><input className="field" value={f.tag} onChange={(e) => set({ tag: e.target.value })} placeholder="QA" /></Field>
        </div>
        <ConnColorPicker value={color} tag={f.tag} onChange={setColor} />
        <div className="grid grid-cols-[2fr_1fr] gap-3">
          <Field label="Servidor" error={errors.server}><input className="field font-mono" value={f.server} onChange={(e) => set({ server: e.target.value })} placeholder="10.0.0.5,1433" aria-invalid={!!errors.server} /></Field>
          <Field label="Base"><input className="field font-mono" value={f.database} onChange={(e) => set({ database: e.target.value })} placeholder="wgdb_000" /></Field>
        </div>
        <div role="radiogroup" aria-label="Autenticación">
          <p className="mb-1.5 font-medium">Autenticación</p>
          <div className="grid grid-cols-2 gap-2">
            {AUTH.map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={f.auth === a.id} onClick={() => set({ auth: a.id })}
                className={cx('px-3 py-2 rounded-[9px] border text-left transition-colors', f.auth === a.id ? 'bg-card border-blue' : 'bg-well border-transparent hover:border-line-strong')}>
                <span className={cx('block font-medium', f.auth === a.id && 'text-blue')}>{a.label}</span><span className="block text-[12px] text-ink-3">{a.hint}</span>
              </button>
            ))}
          </div>
        </div>
        {f.auth === 'sql' && (
          <div className="fade grid grid-cols-2 gap-3">
            <Field label="Usuario" error={errors.user}><input className="field" value={f.user} onChange={(e) => set({ user: e.target.value })} autoComplete="off" aria-invalid={!!errors.user} /></Field>
            <Field label="Contraseña" error={errors.password}><input className="field" type="password" value={password} onChange={(e) => { setPassword(e.target.value); setTest(null) }} autoComplete="new-password" placeholder={profile?.hasPassword ? 'Sin cambios' : ''} aria-invalid={!!errors.password} /></Field>
          </div>
        )}
        <div className="flex items-center gap-3"><span className="flex-1">Confiar en el certificado del servidor</span><Switch label="Confiar en el certificado del servidor" on={f.trustCert} onChange={(trustCert) => set({ trustCert })} /></div>
      </div>
    </Modal>
  )
}
