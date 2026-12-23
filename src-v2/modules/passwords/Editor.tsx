import { useEffect, useState } from 'react'
import { ArrowsClockwise, Eye, EyeSlash } from '@phosphor-icons/react'
import { credentialsApi } from '../../../src/plugins/credentials/data'
import { generatePassword } from '../../../src/plugins/credentials/generator'
import { estimateStrength } from '../../../src/plugins/credentials/strength'
import type { Credential } from '../../../src/plugins/credentials/types'
import { useDebounced } from '../../lib/hooks'
import { errText } from '../../lib/ipc'
import { Button, cx, Field, IconButton } from '../../ui'
import { Modal } from '../../ui/modal'
import { toast } from '../../ui/toast'
import { askPin } from './Pin'

const COLORS = ['bg-red', 'bg-red', 'bg-amber', 'bg-green', 'bg-green']
const EMPTY = { nombre: '', usuario: '', url: '', categoria: '', notas: '' }

/** Alta y edición. Editando, la contraseña vacía conserva la guardada. */
export function Editor({ open, item, items, onClose, onSaved }: {
  open: boolean; item: Credential | null; items: Credential[]; onClose: () => void; onSaved: () => void
}): JSX.Element {
  const [f, setF] = useState(EMPTY)
  const [pwd, setPwd] = useState('')
  const [visible, setVisible] = useState(false)
  const [reused, setReused] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setF(item ? { nombre: item.nombre, usuario: item.usuario, url: item.url ?? '', categoria: item.categoria ?? '', notas: item.notas ?? '' } : EMPTY)
    setPwd(''); setVisible(false); setError(''); setReused([])
  }, [open, item])
  const checked = useDebounced(pwd, 250)
  useEffect(() => {
    if (!open || !checked) { setReused([]); return }
    let alive = true
    credentialsApi.checkReuse(checked, item?.id).then((ids) => { if (alive) setReused(ids) }, () => undefined)
    return () => { alive = false }
  }, [checked, open, item])

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }): void => setF((s) => ({ ...s, [k]: e.target.value }))
  const reveal = async (): Promise<void> => {
    if (visible || pwd || !item?.hasPassword) { setVisible((v) => !v); return }
    try {
      let r = await credentialsApi.reveal(item.id)
      if (!r.ok) { if (!await askPin()) return; r = await credentialsApi.reveal(item.id) }
      if (r.ok) { setPwd(r.password); setVisible(true) }
    } catch (e) { setError(errText(e)) }
  }
  const save = async (): Promise<void> => {
    if (!f.nombre.trim() || busy) { if (!f.nombre.trim()) setError('Poné un nombre'); return }
    setBusy(true)
    try {
      const r = await credentialsApi.save({
        id: item?.id ?? crypto.randomUUID(), orden: item?.orden ?? items.reduce((m, c) => Math.max(m, c.orden), 0) + 1,
        nombre: f.nombre.trim(), usuario: f.usuario.trim(),
        url: f.url.trim() || undefined, categoria: f.categoria.trim() || undefined, notas: f.notas.trim() || undefined,
        ...(pwd ? { password: pwd } : {}),
      })
      toast(r.queued ? 'Guardada acá. Se sube cuando vuelva la conexión.' : item ? 'Cambios guardados' : 'Clave guardada')
      onSaved(); onClose()
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const s = pwd ? estimateStrength(pwd) : null
  const cats = [...new Set(items.map((c) => c.categoria?.trim()).filter((c): c is string => !!c))].sort()

  return (
    <Modal open={open} onClose={onClose} title={item ? 'Editar clave' : 'Nueva clave'} subtitle={item ? item.nombre : 'La contraseña se guarda cifrada en esta computadora.'} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" disabled={busy}>{item ? 'Guardar cambios' : 'Guardar clave'}</Button></>}>
      <div className="flex flex-col gap-4">
        <Field label="Nombre" error={error}><input className="field" value={f.nombre} onChange={set('nombre')} placeholder="Jira" aria-invalid={!!error && !f.nombre.trim()} /></Field>
        <Field label="Usuario"><input className="field" value={f.usuario} onChange={set('usuario')} placeholder="nombre@empresa.com" autoComplete="off" /></Field>
        <div>
          <Field label="Contraseña">
            <span className="flex gap-1.5">
              <input className="field font-mono" type={visible ? 'text' : 'password'} value={pwd} onChange={(e) => setPwd(e.target.value)} autoComplete="new-password"
                placeholder={item?.hasPassword ? 'Dejala vacía para no cambiarla' : ''} />
              <IconButton icon={visible ? EyeSlash : Eye} label={visible ? 'Ocultar' : 'Mostrar'} className="w-[34px]! h-[34px]!" onClick={() => void reveal()} />
              <IconButton icon={ArrowsClockwise} label="Generar una contraseña segura" className="w-[34px]! h-[34px]!" onClick={() => { setPwd(generatePassword()); setVisible(true) }} />
            </span>
          </Field>
          {s && (
            <div className="fade mt-2">
              <div className="flex gap-1">{[0, 1, 2, 3].map((i) => <span key={i} className={cx('h-1 flex-1 rounded-full transition-colors duration-300', i < Math.max(1, s.score) ? COLORS[s.score] : 'bg-line')} />)}</div>
              <p className="mt-1.5 text-[12px] text-ink-3">{s.label}{reused.length > 0 && <span className="text-amber"> · La misma que en {reused.map((id) => items.find((c) => c.id === id)?.nombre ?? 'otra clave').join(', ')}</span>}</p>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sitio"><input className="field" value={f.url} onChange={set('url')} placeholder="empresa.atlassian.net" /></Field>
          <Field label="Categoría"><input className="field" value={f.categoria} onChange={set('categoria')} list="pwd-cats" placeholder="Trabajo" /></Field>
          <datalist id="pwd-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <Field label="Notas"><textarea className="field" rows={2} value={f.notas} onChange={set('notas')} /></Field>
      </div>
    </Modal>
  )
}
