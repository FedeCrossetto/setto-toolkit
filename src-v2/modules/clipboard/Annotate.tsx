import { useEffect, useState } from 'react'
import { Copy } from '@phosphor-icons/react'
import { captureUrl, type CaptureEntry } from '../../../src/plugins/captures/types'
import { unit } from '../../../src/plugins/captures/draw'
import { call } from '../../lib/ipc'
import { canvas, loadImage } from '../../lib/image'
import { Button } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { toast, toastError } from '../../ui/toast'
import { paint } from './paint'
import { onTop, Stage, Toolbar, TOOLS, useDraw } from './Stage'

/** Dibujar sobre una captura. Se guarda una copia: la original no se toca. */
export function Annotate({ capture, onClose, onSaved }: { capture: CaptureEntry | null; onClose: () => void; onSaved: (c: CaptureEntry, copied: boolean) => void }): JSX.Element {
  const d = useDraw(!!capture, TOOLS)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!capture) return
    let alive = true
    d.reset(); setImg(null)
    loadImage(captureUrl(capture.file)).then((i) => { if (alive) setImg(i) }, (e) => { if (alive) { toastError(e); onClose() } })
    return () => { alive = false }
  }, [capture])

  const close = async (): Promise<void> => {
    if (!busy && (!d.dirty || await confirm({ title: '¿Salir sin guardar?', message: 'Se pierde lo que dibujaste. La captura original queda igual.', confirmLabel: 'Salir sin guardar', danger: true }))) onClose()
  }
  const save = async (copy: boolean): Promise<void> => {
    if (!img || !capture || busy || !d.dirty) return
    setBusy(true)
    try {
      const w = img.naturalWidth, h = img.naturalHeight, r = d.doc.crop ?? { x: 0, y: 0, w, h }
      const [c, ctx] = canvas(r.w, r.h)
      ctx.translate(-r.x, -r.y)
      ctx.drawImage(img, 0, 0)
      paint(ctx, d.doc.shapes, unit(w, h))
      const e = await call<CaptureEntry>('captures:save-annotated', capture.id, c.toDataURL('image/png'), copy)
      toast(copy ? 'Guardada y copiada' : 'Guardada como captura nueva')
      onSaved(e, copy)
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  useEffect(() => {
    if (!capture) return
    const key = (e: KeyboardEvent): void => {
      if (!e.ctrlKey || e.shiftKey || e.altKey || (e.target as HTMLElement).closest('input, textarea') || !onTop()) return
      if (e.key === 's' || e.key === 'c') { e.preventDefault(); e.stopPropagation(); void save(e.key === 'c') }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
  return (
    <Modal open={!!capture} onClose={() => void close()} full title="Dibujar" subtitle={capture?.title}
      footer={<>
        <span className="mr-auto text-ink-3 truncate">La original no cambia: se guarda una copia.</span>
        <Button disabled={!d.dirty || busy} onClick={() => void save(false)} title="Ctrl+S">Guardar</Button>
        <Button variant="primary" icon={Copy} disabled={!d.dirty || busy} onClick={() => void save(true)} title="Ctrl+C">Guardar y copiar</Button>
      </>}>
      <Toolbar d={d} tools={TOOLS} />
      {img ? (
        <Stage d={d} w={img.naturalWidth} h={img.naturalHeight}><img src={img.src} alt="" draggable={false} className="block w-full h-full" /></Stage>
      ) : <div className="flex-1 bg-well" />}
    </Modal>
  )
}
