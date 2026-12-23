import { useEffect, useState } from 'react'
import { call } from '../lib/ipc'
import { Button } from '../ui'
import { Modal } from '../ui/modal'
import { toast, toastError } from '../ui/toast'

/** Atajo global Ctrl+Shift+Espacio: anotar algo sin abrir nada más. Se guarda en Notas. */
export function QuickNote(): JSX.Element {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  useEffect(() => window.api.on('app:quick-capture', () => setOpen(true)), [])
  const save = (): void => {
    if (!text.trim()) return
    call('notes:write', null, text.trim()).then(() => { setText(''); setOpen(false); toast('Nota guardada'); window.dispatchEvent(new Event('setto2:notes')) }, toastError)
  }
  return (
    <Modal open={open} onClose={() => setOpen(false)} title="Nota rápida" subtitle="Se guarda en Notas." onSubmit={save}
      footer={<><Button onClick={() => setOpen(false)}>Cancelar</Button><Button variant="primary" type="submit" disabled={!text.trim()}>Guardar nota</Button></>}>
      <textarea className="field" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribí una idea…" aria-label="Nota"
        onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) save() }} />
    </Modal>
  )
}
