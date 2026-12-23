import { useEffect, useState } from 'react'
import { Copy, FolderOpen } from '@phosphor-icons/react'
import type { VideoItem } from '../../../src/plugins/captures/types'
import { formatTime } from '../../../src/plugins/captures/videos-logic'
import { call } from '../../lib/ipc'
import { canvas, copyCanvas, loadImage } from '../../lib/image'
import { plural } from '../../lib/format'
import { at, Button } from '../../ui'
import { Modal } from '../../ui/modal'
import { toast, toastError } from '../../ui/toast'

interface Frame { name: string; time: number; dataUrl: string }
interface Result { dir: string; duration: number; frames: Frame[] }

/** Todos los cuadros en una sola imagen, con su minuto: para pegar en un ticket o en un chat. */
async function sheet(frames: Frame[]): Promise<HTMLCanvasElement> {
  const imgs = await Promise.all(frames.map((f) => loadImage(f.dataUrl)))
  const cols = frames.length === 1 ? 1 : frames.length <= 4 ? 2 : 3, gap = 14, w = 800
  const h = Math.round(w * (imgs[0]!.naturalHeight / imgs[0]!.naturalWidth))
  const [c, ctx] = canvas(cols * (w + gap) + gap, Math.ceil(imgs.length / cols) * (h + gap) + gap)
  ctx.fillStyle = '#f3f3f3'; ctx.fillRect(0, 0, c.width, c.height)
  ctx.font = '600 20px "Inter Variable", "Segoe UI", sans-serif'; ctx.textBaseline = 'middle'
  imgs.forEach((img, i) => {
    const x = gap + (i % cols) * (w + gap), y = gap + Math.floor(i / cols) * (h + gap)
    ctx.drawImage(img, x, y, w, h)
    const label = `${i + 1} · ${formatTime(frames[i]!.time)}`
    ctx.fillStyle = '#1d1d1d'; ctx.beginPath(); ctx.roundRect(x + 10, y + 10, ctx.measureText(label).width + 20, 32, 8); ctx.fill()
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, x + 20, y + 27)
  })
  return c
}

/** Los momentos en que cambia la pantalla, como imágenes sueltas. */
export function Frames({ video, onClose }: { video: VideoItem | null; onClose: () => void }): JSX.Element {
  const [data, setData] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!video) return
    let alive = true
    setData(null)
    call<Result>('videos:frames', { path: video.path, max: 12 }).then((r) => { if (alive) setData(r) }, (e) => { if (alive) { toastError(e); onClose() } })
    return () => { alive = false }
  }, [video])
  const copy = async (make: () => Promise<HTMLCanvasElement>, text: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    try { await copyCanvas(await make()); toast(text) } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  const one = (f: Frame) => async (): Promise<HTMLCanvasElement> => {
    const img = await loadImage(f.dataUrl), [c, ctx] = canvas(img.naturalWidth, img.naturalHeight)
    ctx.drawImage(img, 0, 0)
    return c
  }
  return (
    <Modal open={!!video} onClose={onClose} width={860} title="Cuadros del video"
      subtitle={data ? `${plural(data.frames.length, 'momento', 'momentos')} del video. Tocá uno para copiarlo.` : 'Buscando los momentos en que cambia la pantalla…'}
      footer={<>
        <Button className="mr-auto" icon={FolderOpen} disabled={!data} onClick={() => { call('videos:frames-reveal', data!.dir).catch(toastError) }}>Abrir la carpeta</Button>
        <Button variant="primary" icon={Copy} disabled={!data || busy} onClick={() => void copy(() => sheet(data!.frames), 'Todos los cuadros copiados en una imagen')}>Copiar todos juntos</Button>
      </>}>
      <div className="grid grid-cols-3 gap-2.5" aria-busy={!data}>
        {data ? data.frames.map((f, i) => (
          <button key={f.name} type="button" style={at(i)} onClick={() => void copy(one(f), `Cuadro de ${formatTime(f.time)} copiado`)} aria-label={`Copiar el cuadro ${i + 1}, de ${formatTime(f.time)}`}
            className="hover-row rise relative rounded-[10px] border border-line overflow-hidden bg-well hover:border-line-strong transition-colors">
            <img src={f.dataUrl} alt="" className="block w-full aspect-video object-contain" />
            <span className="flex items-center gap-1.5 h-8 px-2.5 border-t border-line bg-card tabular-nums text-ink-2">{formatTime(f.time)}<Copy size={13} className="row-actions ml-auto" /></span>
          </button>
        )) : Array.from({ length: 6 }, (_, i) => <span key={i} className="aspect-[16/11] rounded-[10px] bg-well animate-pulse" />)}
      </div>
    </Modal>
  )
}
