import { useCallback, useEffect, useState } from 'react'
import { ArrowSquareOut } from '@phosphor-icons/react'
import { supabaseRef, supabaseSqlEditorUrl } from '../../../src/plugins/connections/helpers'
import { credentialsApi } from '../../../src/plugins/credentials/data'
import type { E2EStatus } from '../../../src/plugins/credentials/types'
import { friendlyGastosError } from '../../../src/plugins/gastos/format'
import type { SupabaseHealth } from '../../../src/plugins/gastos/types'
import notesSql from '../../../supabase/migrations/003_setto_sync.sql?raw'
import passwordsSql from '../../../supabase/migrations/004_credenciales_sync.sql?raw'
import { ago, plural } from '../../lib/format'
import { useActive } from '../../lib/hooks'
import { call } from '../../lib/ipc'
import { Button, Switch } from '../../ui'
import { confirm } from '../../ui/modal'
import { toast, toastError } from '../../ui/toast'
import { ConnectForm } from '../expenses/Forms'
import { SyncDialog } from '../passwords/SyncDialog'
import { Row, Section } from './Settings'

interface Summary { pushed: number; pulled: number; deleted: number; conflicts: number; skipped: number }
interface NotesStatus { enabled: boolean; configured: boolean; lastSync: number | null; lastError: string | null }

const NO_TABLE = /setto_sync/
/** El freno de sync-plan.ts que se puede confirmar. El otro (acá no hay nada) no: borraría todo. */
const MASS_DELETE = /confirmando los borrados/

const describe = (s: Summary): string => [
  s.pushed && plural(s.pushed, 'subido', 'subidos'), s.pulled && plural(s.pulled, 'bajado', 'bajados'), s.deleted && plural(s.deleted, 'borrado', 'borrados'),
  s.conflicts && plural(s.conflicts, 'distinto en las dos PCs', 'distintos en las dos PCs'),
].filter(Boolean).join(', ') || 'todo al día'

/** Notas, textos guardados y contraseñas entre computadoras, en el mismo Supabase de Gastos. */
export function Sync(): JSX.Element {
  const active = useActive()
  const [notes, setNotes] = useState<NotesStatus | null>(null)
  const [pwd, setPwd] = useState<E2EStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<'connect' | 'passwords' | null>(null)

  const load = useCallback(async (): Promise<void> => {
    await Promise.all([call<NotesStatus>('sync:status').then(setNotes), credentialsApi.e2eStatus().then(setPwd)]).catch(toastError)
  }, [])
  useEffect(() => { if (active) void load() }, [active, load])

  const run = async (allowMassDelete = false): Promise<void> => {
    setBusy(true)
    try {
      const r = await call<{ ok: boolean; summary?: Summary; error?: string }>('sync:run', { allowMassDelete })
      if (r.ok && r.summary) toast(`Notas y textos: ${describe(r.summary)}`, 'ok', { ms: 3500 })
      else if (!allowMassDelete && MASS_DELETE.test(r.error ?? '')) {
        if (await confirm({ title: '¿Borrar también en la nube?', message: r.error!, confirmLabel: 'Sincronizar y borrar', danger: true })) await run(true)
      } else if (!NO_TABLE.test(r.error ?? '')) toast(friendlyGastosError(r.error ?? 'No se pudo sincronizar'), 'error')
    } catch (e) { toastError(e) } finally { setBusy(false); await load() }
  }
  const toggle = async (on: boolean): Promise<void> => {
    try { setNotes(await call<NotesStatus>('sync:set-enabled', on)) } catch (e) { toastError(e); return }
    if (on) await run()
  }
  const retry = async (): Promise<void> => {
    setBusy(true)
    try { if (notes?.enabled) await run(); else await load() } finally { setBusy(false) }
  }
  const copyScript = async (): Promise<void> => {
    try {
      const { missingSql } = await call<SupabaseHealth>('gastos:supabase-health')
      await navigator.clipboard.writeText([missingSql, notesSql, passwordsSql].filter(Boolean).join('\n\n'))
      toast('Copiado: pegalo en Supabase y tocá Run', 'ok', { ms: 5000 })
    } catch (e) { toastError(e) }
  }
  const openSupabase = async (): Promise<void> => {
    try {
      const cfg = await call<{ url: string } | null>('gastos:supabase-config-get')
      const ref = supabaseRef(cfg?.url ?? '')
      window.open(ref ? supabaseSqlEditorUrl(ref) : 'https://supabase.com/dashboard/projects', '_blank', 'noopener')
    } catch (e) { toastError(e) }
  }

  const connected = notes?.configured
  const noNotesTable = !!notes?.enabled && NO_TABLE.test(notes.lastError ?? '')
  const unprepared = connected && (pwd?.state === 'migration-missing' || noNotesTable)
  return (
    <Section title="Sincronización" i={5}>
      {notes && !connected && (
        <Row title="Conectar con Supabase" text="Hace falta para tener lo mismo en todas tus computadoras. Es la misma conexión que usa Gastos.">
          <Button variant="primary" onClick={() => setOpen('connect')}>Conectar…</Button>
        </Row>
      )}
      {unprepared && (
        <Row title="Preparar tu Supabase" text="Una sola vez: copiá el script, abrí Supabase, pegalo y tocá Run. No toca lo que ya tenés.">
          <Button onClick={() => void copyScript()}>Copiar el script</Button>
          <Button icon={ArrowSquareOut} onClick={() => void openSupabase()}>Abrir Supabase</Button>
          <Button variant="primary" disabled={busy} onClick={() => void retry()}>{busy ? 'Probando…' : 'Ya lo hice'}</Button>
        </Row>
      )}
      {connected && <>
        <Row title="Notas y textos guardados" text={!notes.enabled ? 'Cada 5 minutos. En tu Supabase quedan sin cifrar: para contraseñas usá Claves.'
          : noNotesTable ? 'Falta preparar tu Supabase.'
            : notes.lastError ? <span className="text-red">{friendlyGastosError(notes.lastError)}</span>
              : notes.lastSync ? `Sincronizado ${ago(notes.lastSync)}. Sin cifrar: para contraseñas usá Claves.` : 'Todavía no se sincronizó.'}>
          {notes.enabled && !noNotesTable && <Button variant="ghost" disabled={busy} onClick={() => void run()}>{busy ? 'Sincronizando…' : 'Sincronizar ahora'}</Button>}
          <Switch label="Sincronizar notas y textos guardados" on={notes.enabled} onChange={(v) => { if (!busy) void toggle(v) }} />
        </Row>
        <Row title="Contraseñas" text={pwd ? <PasswordsText s={pwd} /> : 'Consultando…'}>
          {pwd?.state === 'off' && <Button onClick={() => setOpen('passwords')}>Activar…</Button>}
          {pwd?.state === 'locked' && <Button variant="primary" onClick={() => setOpen('passwords')}>Desbloquear…</Button>}
          {pwd?.state === 'unlocked' && <Button onClick={() => setOpen('passwords')}>Opciones…</Button>}
          {(pwd?.state === 'offline' || pwd?.state === 'error') && <Button onClick={() => void load()}>Reintentar</Button>}
          {pwd?.state === 'local-mode' && <Button onClick={() => { call('settings:set', 'app.local_only', '0').then(load, toastError) }}>Permitir</Button>}
        </Row>
      </>}
      <ConnectForm open={open === 'connect'} onClose={() => { setOpen(null); void load() }} />
      <SyncDialog open={open === 'passwords'} status={pwd} onClose={() => setOpen(null)} onStatus={setPwd} />
    </Section>
  )
}

function PasswordsText({ s }: { s: E2EStatus }): JSX.Element {
  const { synced, local, remote, conflict } = s.counts
  switch (s.state) {
    case 'off': return <>Hoy cada contraseña queda sólo en la computadora donde la guardaste.</>
    case 'locked': return <>{remote ? `${plural(remote, 'espera', 'esperan')} en la nube. ` : ''}Ingresá tu contraseña maestra para usarlas acá.</>
    case 'migration-missing': return <>Falta preparar tu Supabase.</>
    case 'local-mode': return <>Claves está configurada para no salir de esta computadora.</>
    case 'offline': return <>Sin conexión con Supabase.</>
    case 'error': return <span className="text-red">{friendlyGastosError(s.error ?? 'No se pudo consultar Supabase')}</span>
    default: return <>{[
      plural(synced, 'sincronizada', 'sincronizadas'), local && `${local} sólo en esta PC`,
      conflict && `${plural(conflict, 'distinta', 'distintas')} en otra PC: elegí cuál queda en Claves`,
    ].filter(Boolean).join(' · ')}. Viajan cifradas.</>
  }
}
