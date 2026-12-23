import { useEffect, useState } from 'react'
import { FolderOpen } from '@phosphor-icons/react'
import { useActive } from '../../lib/hooks'
import { call, errText } from '../../lib/ipc'
import { plural } from '../../lib/format'
import { Button, Field, Switch } from '../../ui'
import { Modal } from '../../ui/modal'
import { toast, toastError } from '../../ui/toast'
import { Row, Section } from './Settings'

interface Info { dataMB: number; files: number; capturesMB: number; auto: { dir: string; lastAt: number | null; lastError: string | null } | null }
interface Content { createdAt: number; appVersion: string; files: number; captures: number; notes: number }
type Kind = 'export' | 'auto' | 'restore'

const when = (t: number): string => new Date(t).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' })

/** Todo lo del usuario en un archivo cifrado con una contraseña suya (electron/core/backup-service.ts). */
export function Backup(): JSX.Element {
  const active = useActive()
  const [info, setInfo] = useState<Info | null>(null)
  const [open, setOpen] = useState<Kind | null>(null)
  const load = (): void => { call<Info>('backup:info').then(setInfo, () => undefined) }
  useEffect(() => { if (active) load() }, [active])
  const auto = info?.auto
  const now = (): void => { call<{ ok: boolean; error?: string }>('backup:auto-run').then((r) => { toast(r.ok ? 'Respaldo guardado' : r.error ?? 'No se pudo guardar', r.ok ? 'ok' : 'error'); load() }, toastError) }
  return (
    <Section title="Respaldo" i={5}>
      <Row title="Guardar un respaldo" text={`Claves, notas, consultas y ajustes en un archivo cifrado${info?.dataMB ? ` (${info.dataMB} MB)` : ''}.`}>
        <Button onClick={() => setOpen('export')}>Guardar…</Button>
      </Row>
      <Row title="Respaldo semanal" text={!auto ? 'Setto deja uno por semana en la carpeta que elijas y conserva los últimos 5.' : <>
        <span className="selectable break-all">{auto.dir}</span> · {auto.lastError ? <span className="text-red">Falló: {auto.lastError}</span> : auto.lastAt ? `último, ${when(auto.lastAt)}` : 'todavía ninguno'}</>}>
        {auto && <Button variant="ghost" onClick={now}>Hacer uno ahora</Button>}
        <Switch label="Respaldo semanal" on={!!auto} onChange={(v) => { if (v) setOpen('auto'); else call('backup:auto-set', null).then(load, toastError) }} />
      </Row>
      <Row title="Recuperar un respaldo" text="Reemplaza lo que hay ahora y reinicia Setto. Antes guarda una copia.">
        <Button onClick={() => setOpen('restore')}>Recuperar…</Button>
      </Row>
      <SaveDialog kind={open === 'restore' ? null : open} capturesMB={info?.capturesMB ?? 0} onClose={() => { setOpen(null); load() }} />
      <RestoreDialog open={open === 'restore'} onClose={() => setOpen(null)} />
    </Section>
  )
}

const PASS = { type: 'password', autoComplete: 'new-password', className: 'field' } as const

function PickPath({ value, empty, onPick }: { value: string | null; empty: string; onPick: () => void }): JSX.Element {
  return <button type="button" onClick={onPick} title={value ?? undefined} className="field flex items-center gap-2 text-left"><FolderOpen size={14} className="text-ink-3 shrink-0" /><span className={value ? 'truncate' : 'text-ink-3'}>{value ?? empty}</span></button>
}

function SaveDialog({ kind, capturesMB, onClose }: { kind: 'export' | 'auto' | null; capturesMB: number; onClose: () => void }): JSX.Element {
  // Mientras se cierra sigue mostrando lo mismo.
  const [last, setLast] = useState<'export' | 'auto'>('export')
  const [dir, setDir] = useState<string | null>(null)
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [captures, setCaptures] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (kind) { setLast(kind); setDir(null); setPass(''); setAgain(''); setCaptures(false); setError('') } }, [kind])
  const auto = (kind ?? last) === 'auto'
  const save = async (): Promise<void> => {
    if (pass !== again) { setError('No coinciden'); return }
    setBusy(true); setError('')
    try {
      if (auto) {
        const r = await call<{ ok: boolean; error?: string }>('backup:auto-set', { dir, pass })
        toast(r.ok ? 'Listo, ya se guardó el primero' : r.error ?? 'No se pudo guardar', r.ok ? 'ok' : 'error')
        onClose()
      } else {
        const r = await call<{ ok: boolean }>('backup:export', pass, captures)
        if (r.ok) { toast('Respaldo guardado'); onClose() }
      }
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open={!!kind} onClose={onClose} width={420} onSubmit={() => void save()} title={auto ? 'Respaldo semanal' : 'Guardar un respaldo'}
      subtitle={auto ? 'La contraseña queda cifrada en esta PC, para poder hacerlo solo.' : 'Vas a elegir dónde guardarlo en el paso siguiente.'}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" disabled={busy || pass.length < 8 || !again || (auto && !dir)}>{busy ? 'Guardando…' : auto ? 'Activar' : 'Guardar…'}</Button></>}>
      <div className="flex flex-col gap-4">
        {auto && <div><span className="block mb-1.5 font-medium">Carpeta</span><PickPath value={dir} empty="Elegir carpeta…" onPick={() => { call<string | null>('backup:auto-pick-dir').then((d) => { if (d) setDir(d) }, toastError) }} /></div>}
        <Field label="Contraseña" hint="Al menos 8 caracteres. Sin ella no se puede abrir: guardala en otro lado."><input {...PASS} value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
        <Field label="Repetila" error={error}><input {...PASS} value={again} aria-invalid={!!error} onChange={(e) => { setAgain(e.target.value); setError('') }} /></Field>
        {!auto && capturesMB > 0 && <div className="flex items-center gap-3"><span className="flex-1 font-medium">Incluir las capturas <span className="font-normal text-ink-3">({capturesMB} MB)</span></span><Switch label="Incluir las capturas" on={captures} onChange={setCaptures} /></div>}
      </div>
    </Modal>
  )
}

function RestoreDialog({ open, onClose }: { open: boolean; onClose: () => void }): JSX.Element {
  const [file, setFile] = useState<string | null>(null)
  const [pass, setPass] = useState('')
  const [content, setContent] = useState<Content | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (open) { setFile(null); setPass(''); setContent(null); setError('') } }, [open])
  const pick = (): void => { call<string | null>('backup:pick').then((f) => { if (f) { setFile(f); setContent(null); setError('') } }, toastError) }
  const run = async (): Promise<void> => {
    setBusy(true); setError('')
    try {
      if (content) await call('backup:restore', file, pass)
      else { setContent(await call<Content>('backup:inspect', file, pass)); setBusy(false) }
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose() }} width={420} title="Recuperar un respaldo" subtitle="Primero te muestro qué tiene; no cambia nada hasta que confirmes." onSubmit={() => void run()}
      footer={<><Button onClick={onClose} disabled={busy}>Cancelar</Button>{content
        ? <Button variant="danger" type="submit" disabled={busy}>{busy ? 'Recuperando…' : 'Reemplazar y reiniciar'}</Button>
        : <Button variant="primary" type="submit" disabled={busy || !file || pass.length < 8}>{busy ? 'Abriendo…' : 'Abrir'}</Button>}</>}>
      <div className="flex flex-col gap-4">
        <PickPath value={file} empty="Elegir archivo…" onPick={pick} />
        {!content && <Field label="Contraseña del respaldo" error={error}><input {...PASS} autoComplete="off" value={pass} aria-invalid={!!error} onChange={(e) => { setPass(e.target.value); setError('') }} /></Field>}
        {content && (
          <div className="rounded-[10px] bg-well px-3 py-2.5">
            <p className="font-medium">Del {when(content.createdAt)}</p>
            <p className="text-ink-3">{[plural(content.files, 'archivo', 'archivos'), content.notes && plural(content.notes, 'nota', 'notas'), content.captures && plural(content.captures, 'captura', 'capturas'), `Setto ${content.appVersion}`].filter(Boolean).join(' · ')}</p>
            <p className="mt-2">Todo lo que tenés ahora en Setto se reemplaza por esto.</p>
            {error && <p className="mt-2 text-red">{error}</p>}
          </div>
        )}
      </div>
    </Modal>
  )
}
