import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowSquareOut, Camera, FilmStrip, FolderOpen, Play, Scissors, Trash, VideoCamera } from '@phosphor-icons/react'
import type { VideoItem } from '../../../src/plugins/captures/types'
import { formatBytes, formatTime, videoFlags, videoUrl } from '../../../src/plugins/captures/videos-logic'
import { call } from '../../lib/ipc'
import { copyFrame } from '../../lib/image'
import { ago } from '../../lib/format'
import { at, Button, Chip, Empty, Field, IconButton, SearchInput } from '../../ui'
import { Modal } from '../../ui/modal'
import { removeWithUndo, toast, toastError, useHidden } from '../../ui/toast'
import { Frames } from './Frames'
import { VideoEditor } from './VideoEditor'

/** `canEdit`: está ffmpeg, así que se puede recortar, dibujar y sacar cuadros. */
export function Videos({ items, canEdit, reload }: { items: VideoItem[] | null; canEdit: boolean; reload: () => void }): JSX.Element {
  const hidden = useHidden()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<VideoItem | null>(null)
  const [mode, setMode] = useState<'play' | 'edit' | 'frames'>('play')
  // Un video recién guardado se abre solo cuando aparece en la lista.
  const [fresh, setFresh] = useState<string | null>(null)
  useEffect(() => {
    const v = fresh && items?.find((x) => x.path === fresh)
    if (v) { setFresh(null); setOpen(v) }
  }, [fresh, items])
  const shown = useMemo(() => (items ?? []).filter((v) => !hidden.has(v.path) && v.name.toLowerCase().includes(q.trim().toLowerCase())), [items, hidden, q])
  const remove = (v: VideoItem): void => { setOpen(null); removeWithUndo(v.path, 'Video a la papelera', async () => { await call('videos:trash', [v.path]); reload() }) }
  const reveal = (v: VideoItem): void => { call('videos:reveal', v.path).catch(toastError) }
  return (
    <>
      <SearchInput value={q} onChange={setQ} placeholder="Buscar videos…" className="w-64" />
      <div className="flex-1 min-h-0 overflow-y-auto">
        {items && !shown.length ? (
          <Empty icon={VideoCamera} title={items.length ? 'Ningún video coincide' : 'Todavía no hay grabaciones'} text={items.length ? undefined : 'Las que hagas con Recortes o la Game Bar aparecen acá.'} />
        ) : (
          <table className="tbl">
            <colgroup><col /><col className="opt w-[20%]" /><col className="w-[110px]" /><col className="w-[110px]" /><col className="w-[120px]" /><col className="w-[104px]" /></colgroup>
            <thead><tr><th>Nombre</th><th className="opt">Carpeta</th><th>Peso</th><th>Estado</th><th>Grabado</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {shown.map((v, i) => {
                const fl = videoFlags(v)
                return (
                  <tr key={v.path} className="rise" style={at(i + 7)} onClick={() => setOpen(v)}>
                    <td className="text-ink!"><span className="flex items-center gap-2.5 min-w-0"><span className="grid place-items-center w-[22px] h-[22px] rounded-md bg-well text-ink-2 shrink-0"><Play size={11} weight="fill" /></span><span className="truncate">{v.name}</span></span></td>
                    <td className="opt">{v.folder}</td>
                    <td className="tabular-nums">{formatBytes(v.size)}</td>
                    <td>{fl.heavy ? <Chip tone="amber" dot>Pesado</Chip> : fl.unused ? <Chip dot>Sin uso</Chip> : '–'}</td>
                    <td>{ago(v.modifiedAt)}</td>
                    <td onClick={(e) => e.stopPropagation()}><span className="flex justify-end"><span className="row-actions flex"><IconButton icon={Trash} label="Mandar a la papelera" onClick={() => remove(v)} /></span><IconButton icon={FolderOpen} label="Mostrar en la carpeta" onClick={() => reveal(v)} /></span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <Player video={mode === 'play' ? open : null} canEdit={canEdit} onMode={setMode} onClose={() => setOpen(null)} onRemove={remove} onReveal={reveal} onRenamed={() => { setOpen(null); reload() }} />
      <VideoEditor video={mode === 'edit' ? open : null} onClose={() => setMode('play')} onSaved={(path) => { setOpen(null); setMode('play'); toast('Video guardado al lado del original'); setFresh(path); reload() }} />
      <Frames video={mode === 'frames' ? open : null} onClose={() => setMode('play')} />
    </>
  )
}

function Player({ video, canEdit, onMode, onClose, onRemove, onReveal, onRenamed }: {
  video: VideoItem | null; canEdit: boolean; onMode: (m: 'edit' | 'frames') => void; onClose: () => void; onRemove: (v: VideoItem) => void; onReveal: (v: VideoItem) => void; onRenamed: () => void
}): JSX.Element {
  const [last, setLast] = useState(video)
  const [name, setName] = useState('')
  const el = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (video) { setLast(video); setName(video.name.replace(/\.[^.]+$/, '')); call('videos:mark-opened', video.path).catch(() => undefined) } }, [video])
  const v = video ?? last
  if (!v) return <Modal open={false} onClose={onClose} title="" />
  const changed = !!name.trim() && name.trim() !== v.name.replace(/\.[^.]+$/, '')
  const rename = (): void => { if (changed) call('videos:rename', { path: v.path, name }).then(() => { toast('Video renombrado'); onRenamed() }, toastError) }
  const frame = (): void => {
    const t = el.current?.currentTime ?? 0
    el.current?.pause()
    copyFrame(videoUrl(v.path), t).then(() => toast(`Cuadro de ${formatTime(t)} copiado`), toastError)
  }
  return (
    <Modal open={!!video} onClose={onClose} flush width={860} title={v.name} subtitle={[v.folder, formatBytes(v.size), ago(v.modifiedAt)].join(' · ')}
      footer={<>
        <span className="mr-auto flex">
          <IconButton icon={ArrowSquareOut} label="Abrir en el reproductor de Windows" onClick={() => { call('videos:open', v.path).catch(toastError) }} />
          <IconButton icon={FolderOpen} label="Mostrar en la carpeta" onClick={() => onReveal(v)} />
          <IconButton icon={Trash} label="Mandar a la papelera" onClick={() => onRemove(v)} />
        </span>
        <Button icon={Camera} onClick={frame} title="Copia como imagen lo que se ve ahora">Copiar este cuadro</Button>
        {canEdit && <>
          <Button icon={FilmStrip} onClick={() => onMode('frames')} title="Saca una imagen de cada momento en que cambia la pantalla">Sacar cuadros</Button>
          <Button variant="primary" icon={Scissors} onClick={() => onMode('edit')}>Recortar y dibujar</Button>
        </>}
      </>}>
      <div className="mx-4 rounded-[10px] overflow-hidden bg-black"><video ref={el} key={v.path} src={videoUrl(v.path)} controls className="w-full max-h-[54vh]" /></div>
      <div className="px-4 py-4 flex items-end gap-2">
        <div className="flex-1"><Field label="Nombre"><input className="field" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') rename() }} /></Field></div>
        {changed && <Button className="fade h-[34px]!" onClick={rename}>Guardar nombre</Button>}
      </div>
    </Modal>
  )
}
