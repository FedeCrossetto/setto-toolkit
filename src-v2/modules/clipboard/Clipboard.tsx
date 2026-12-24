import { useCallback, useEffect, useState } from 'react'
import { BookmarkSimple, ClipboardText, DotsThree, DownloadSimple, FolderOpen, GearSix, HardDrives, Image, Plus, TextAa, Trash, UploadSimple, VideoCamera } from '@phosphor-icons/react'
import type { ClipView } from '../../../src/core/clip-utils'
import type { CaptureFacets, CaptureQueryResult, CaptureSettings, VideoItem } from '../../../src/plugins/captures/types'
import { formatBytes } from '../../../src/plugins/captures/videos-logic'
import type { Snippet, SnippetLanguage } from '../../../src/plugins/snippets/types'
import { call, errText } from '../../lib/ipc'
import { usePoll } from '../../lib/hooks'
import { plural } from '../../lib/format'
import { clearIntent, useNav } from '../../lib/nav'
import { askFor, loadSaved, markUsed, textOf, type Saved as SavedData } from '../../lib/saved'
import { at, Button, Field, PageHeader, Stat, Switch, Tabs } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { Menu, Select } from '../../ui/popover'
import { toast, toastError, useHidden } from '../../ui/toast'
import { FillModal } from './Fill'
import { Images } from './Images'
import { Editor, newDraft, Saved, type Draft } from './Saved'
import { Texts } from './Texts'
import { Videos } from './Videos'

type Tab = 'text' | 'saved' | 'images' | 'videos'
const TAB_KEY = 'setto2:clipboard-tab'

export function Clipboard(): JSX.Element {
  const { intents } = useNav()
  const hidden = useHidden()
  const [tab, setTabState] = useState<Tab>(() => (localStorage.getItem(TAB_KEY) as Tab | null) ?? 'text')
  const setTab = (t: Tab): void => { setTabState(t); localStorage.setItem(TAB_KEY, t) }
  const [clips, setClips] = useState<ClipView[] | null>(null)
  const [facets, setFacets] = useState<CaptureFacets | null>(null)
  const [settings, setSettings] = useState<CaptureSettings | null>(null)
  const [videos, setVideos] = useState<VideoItem[] | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [openShot, setOpenShot] = useState<string | null>(null)
  /** Vista previa del recorte → «Dibujar»: se abre esa captura directamente en el dibujo. */
  const [drawShot, setDrawShot] = useState<string | null>(null)
  const [ticket, setTicket] = useState<string | null>(null)
  const [options, setOptions] = useState(false)
  const [saved, setSaved] = useState<SavedData | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [filling, setFilling] = useState<Snippet | null>(null)

  const loadClips = useCallback(() => { call<ClipView[]>('clipboard:history').then(setClips, () => setClips([])) }, [])
  const loadVideos = useCallback(() => { call<{ items: VideoItem[]; canTrim: boolean }>('videos:list').then((r) => { setVideos(r.items); setCanEdit(r.canTrim) }, () => setVideos([])) }, [])
  const loadFacets = useCallback(() => { call<CaptureQueryResult>('captures:query', { limit: 1 }).then((r) => { setFacets(r.facets); setSettings(r.settings) }, () => undefined) }, [])
  const reloadSaved = useCallback(() => { loadSaved().then(setSaved, () => setSaved((s) => s ?? { snippets: [], collections: [] })) }, [])
  usePoll(loadClips, 1500)
  // También se usan y se cuentan desde la ventanita de Ctrl+Alt+V.
  usePoll(reloadSaved, 5000)
  const finishCopy = useCallback((s: Snippet, text: string): void => {
    navigator.clipboard.writeText(text).then(() => { toast('Copiado'); markUsed(s.id); setTimeout(reloadSaved, 300) }, toastError)
  }, [reloadSaved])
  const copySaved = useCallback((s: Snippet): void => { if (askFor(s).length) setFilling(s); else finishCopy(s, textOf(s)) }, [finishCopy])
  useEffect(() => {
    loadFacets(); loadVideos()
    const offs = [window.api.on('captures:changed', loadFacets), window.api.on('videos:changed', loadVideos)]
    return () => offs.forEach((f) => f())
  }, [loadFacets, loadVideos])
  useEffect(() => {
    const it = intents.clipboard
    if (!it) return
    if (it.action.startsWith('saved-')) {
      setTab('saved')
      const p = it.payload as string | { content?: string; language?: SnippetLanguage } | undefined
      if (it.action === 'saved-new') setDraft(newDraft(typeof p === 'object' ? p.content : '', typeof p === 'object' ? p.language : undefined))
      else if (typeof p === 'string') loadSaved().then((d) => {
        const s = d.snippets.find((x) => x.id === p)
        if (s && it.action === 'saved-copy') copySaved(s)
        else if (s) setDraft(s)
      }, toastError)
    } else if (it.action === 'text' || it.action === 'videos') setTab(it.action)
    else {
      setTab('images')
      if (it.action === 'capture' && typeof it.payload === 'string') setOpenShot(it.payload)
      if (it.action === 'draw' && typeof it.payload === 'string') { setOpenShot(it.payload); setDrawShot(it.payload) }
      if (it.action === 'ticket' && typeof it.payload === 'string') setTicket(it.payload)
    }
    clearIntent('clipboard')
  }, [intents.clipboard, copySaved])

  const visible = (clips ?? []).filter((c) => !hidden.has(c.id))
  const pinned = visible.filter((c) => c.pinned).length

  const readImage = async (): Promise<void> => {
    try {
      const r = await call<{ ok: boolean; reason?: string }>('clipboard:ocr-image')
      toast(r.ok ? 'Texto de la imagen copiado' : r.reason ?? 'No se pudo leer la imagen', r.ok ? 'ok' : 'error')
      loadClips()
    } catch (e) { toastError(e) }
  }
  const clear = async (): Promise<void> => {
    const n = visible.length - pinned
    if (!await confirm({ title: '¿Vaciar el historial de textos?', message: `Se borran ${plural(n, 'texto', 'textos')}. Los fijados se quedan. No se puede deshacer.`, confirmLabel: 'Vaciar', danger: true })) return
    call('clipboard:clear').then(loadClips, toastError)
  }

  const importSaved = (): void => {
    call<{ ok: boolean }>('snippets:import').then((r) => { if (r.ok) { reloadSaved(); toast('Textos importados') } }, toastError)
  }
  const exportSaved = (): void => { call<{ ok: boolean }>('snippets:export').then((r) => { if (r.ok) toast('Textos exportados') }, toastError) }

  return (
    <div className="h-full flex flex-col gap-3 p-5">
      <PageHeader title="Portapapeles" subtitle="Todo lo que copiaste, capturaste o grabaste.">
        <Menu trigger={(p) => <Button {...p} aria-label="Más opciones"><DotsThree size={17} weight="bold" /></Button>} items={tab === 'saved' ? [
          { label: 'Importar textos…', icon: DownloadSimple, onClick: importSaved },
          { label: 'Exportar textos…', icon: UploadSimple, disabled: !saved?.snippets.length, onClick: exportSaved },
        ] : [
          { label: 'Abrir la carpeta de capturas', icon: FolderOpen, onClick: () => { call('captures:reveal').catch(toastError) } },
          { label: 'Opciones de guardado', icon: GearSix, onClick: () => setOptions(true) },
          null,
          { label: 'Vaciar los textos', icon: Trash, danger: true, disabled: visible.length === pinned, onClick: () => void clear() },
        ]} />
        {tab === 'saved'
          ? <Button variant="primary" icon={Plus} onClick={() => setDraft(newDraft())}>Texto nuevo</Button>
          : <Button variant="primary" icon={TextAa} onClick={() => void readImage()} title="Lee el texto de la imagen que tenés copiada">Leer texto de imagen</Button>}
      </PageHeader>

      <section className="rise card p-3 flex flex-col gap-3 shrink-0" style={at(2)}>
        <Tabs label="Tipo de contenido" value={tab} onChange={setTab} items={[{ id: 'text', label: 'Copiados' }, { id: 'saved', label: 'Guardados' }, { id: 'images', label: 'Capturas' }, { id: 'videos', label: 'Videos' }]} />
        <div className="grid grid-cols-4 gap-2.5">
          <Stat icon={ClipboardText} label="Copiados" value={visible.length} i={3} onClick={() => setTab('text')} />
          <Stat icon={BookmarkSimple} label="Guardados" value={saved?.snippets.filter((s) => !hidden.has(s.id)).length ?? 0} i={4} onClick={() => setTab('saved')} />
          <Stat icon={Image} label="Capturas" value={facets?.count ?? 0} i={5} onClick={() => setTab('images')} />
          {tab === 'videos'
            ? <Stat icon={VideoCamera} label="Espacio de videos" value={(videos ?? []).reduce((n, v) => n + v.size, 0)} format={formatBytes} i={6} />
            : <Stat icon={HardDrives} label="Espacio de capturas" value={facets?.bytes ?? 0} format={formatBytes} i={6} />}
        </div>
      </section>

      <section className="rise card p-3 flex-1 min-h-72 flex flex-col gap-2.5" style={at(5)}>
        {tab === 'text' && <Texts items={visible} loaded={clips !== null} reload={loadClips} onSave={(text, language) => setDraft(newDraft(text, language))} />}
        {tab === 'saved' && <Saved data={saved} reload={reloadSaved} onEdit={setDraft} onCopy={copySaved} />}
        {tab === 'images' && <Images facets={facets} openId={openShot} onOpen={setOpenShot} drawId={drawShot} onDrawn={() => setDrawShot(null)} ticket={ticket} onTicket={setTicket} />}
        {tab === 'videos' && <Videos items={videos} canEdit={canEdit} reload={loadVideos} />}
      </section>
      {draft && <Editor draft={draft} data={saved} onClose={() => setDraft(null)} onSaved={reloadSaved} />}
      {filling && <FillModal s={filling} onClose={() => setFilling(null)} onDone={(text) => { finishCopy(filling, text); setFilling(null) }} />}
      {settings && <Options open={options} settings={settings} onClose={() => setOptions(false)} onSaved={setSettings} />}
    </div>
  )
}

const DAYS = [['0', 'Siempre'], ['7', '7 días'], ['30', '30 días'], ['90', '90 días'], ['180', '180 días']].map(([id, label]) => ({ id: id!, label: label! }))
const SIZES = [['0', 'Sin tope'], ['250', '250 MB'], ['500', '500 MB'], ['1000', '1 GB'], ['2000', '2 GB'], ['5000', '5 GB']].map(([id, label]) => ({ id: id!, label: label! }))
const withCurrent = (list: { id: string; label: string }[], id: string, unit: string): { id: string; label: string }[] =>
  list.some((o) => o.id === id) ? list : [...list, { id, label: `${id} ${unit}` }]

function Options({ open, settings, onClose, onSaved }: { open: boolean; settings: CaptureSettings; onClose: () => void; onSaved: (s: CaptureSettings) => void }): JSX.Element {
  const [s, setS] = useState(settings)
  const [apps, setApps] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { if (open) { setS(settings); setApps(settings.excludeApps.join(', ')); setError('') } }, [open, settings])
  const save = async (): Promise<void> => {
    // Bajar los topes borra capturas viejas: avisar antes.
    const less = (a: number, b: number): boolean => a > 0 && (b === 0 || a < b)
    if (less(s.keepDays, settings.keepDays) || less(s.maxMb, settings.maxMb)) {
      if (!await confirm({ title: '¿Aplicar el tope nuevo?', message: 'Las capturas sin fijar que queden afuera se borran ahora.', confirmLabel: 'Aplicar', danger: true })) return
    }
    try {
      onSaved(await call<CaptureSettings>('captures:settings', { auto: s.auto, notify: s.notify, keepDays: s.keepDays, maxMb: s.maxMb, excludeApps: apps.split(',') }))
      toast('Opciones guardadas'); onClose()
    } catch (e) { setError(errText(e)) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Opciones de guardado" subtitle="Qué capturas se guardan y por cuánto tiempo." onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit">Guardar cambios</Button></>}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3"><span className="flex-1 font-medium">Guardar las capturas solas</span><Switch label="Guardar las capturas solas" on={s.auto} onChange={(auto) => setS({ ...s, auto })} /></div>
        <div className="flex items-center gap-3"><span className="flex-1 font-medium">Avisar al guardar una</span><Switch label="Avisar al guardar una" on={s.notify} onChange={(notify) => setS({ ...s, notify })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Conservar"><Select field label="Conservar" value={String(s.keepDays)} options={withCurrent(DAYS, String(s.keepDays), 'días')} onChange={(v) => setS({ ...s, keepDays: Number(v) })} /></Field>
          <Field label="Espacio máximo"><Select field label="Espacio máximo" value={String(s.maxMb)} options={withCurrent(SIZES, String(s.maxMb), 'MB')} onChange={(v) => setS({ ...s, maxMb: Number(v) })} /></Field>
        </div>
        <Field label="No guardar de estas apps" hint="Separadas por coma." error={error}><input className="field" value={apps} onChange={(e) => setApps(e.target.value)} placeholder="KeePass, Aion2" /></Field>
      </div>
    </Modal>
  )
}
