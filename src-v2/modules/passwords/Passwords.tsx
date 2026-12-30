import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowSquareOut, ArrowsClockwise, ClockCounterClockwise, CloudArrowDown, CloudWarning, Copy, Desktop, DotsThree, Export, Key, Lock, LockOpen, PencilSimple, Plus, ShieldWarning, Star, Trash, User, Copy as Dup } from '@phosphor-icons/react'
import { absoluteUrl, credentialsApi, displayHost, filterCredentials, loadCredentialList, loadLocalCredentialList } from '../../../src/plugins/credentials/data'
import { syncView } from '../../../src/plugins/credentials/local-mode'
import { sortCredentialsBy, SORT_LABELS, type CredentialSort } from '../../../src/plugins/credentials/usage'
import type { Credential, CredentialsListResult, E2EStatus, LockStatus, PasswordAudit } from '../../../src/plugins/credentials/types'
import { ago, plural } from '../../lib/format'
import { clearIntent, useNav } from '../../lib/nav'
import { at, Button, Chip, Empty, IconButton, PageHeader, SearchInput, Stat, Tabs } from '../../ui'
import { confirm } from '../../ui/modal'
import { Menu, Select } from '../../ui/popover'
import { removeWithUndo, toast, toastError, useHidden } from '../../ui/toast'
import { copySecret } from './copy'
import { Editor } from './Editor'
import { Logo } from './Logo'
import { askPin, PinSettings } from './Pin'
import { resolveConflict } from './sync'
import { SyncDialog } from './SyncDialog'

type Filter = 'all' | 'fav' | 'weak' | 'reused'
const SORT_KEY = 'setto2:passwords-sort'
const SORTS = (Object.keys(SORT_LABELS) as CredentialSort[]).filter((s) => s !== 'category').map((id) => ({ id, label: SORT_LABELS[id] }))

export function Passwords(): JSX.Element {
  const { intents } = useNav()
  const hidden = useHidden()
  const [data, setData] = useState<CredentialsListResult | null>(null)
  const [audit, setAudit] = useState<PasswordAudit | null>(null)
  const [lock, setLock] = useState<LockStatus | null>(null)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [cat, setCat] = useState('')
  const [sort, setSort] = useState<CredentialSort>(() => (localStorage.getItem(SORT_KEY) as CredentialSort | null) ?? 'usage')
  const [editing, setEditing] = useState<{ item: Credential | null } | null>(null)
  const [pinOpen, setPinOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [unlock, setUnlock] = useState<{ open: boolean; status: E2EStatus } | null>(null)

  const loadLocal = useCallback(() => {
    loadLocalCredentialList().then(setData, toastError)
    credentialsApi.audit().then(setAudit, () => undefined)
    credentialsApi.lockStatus().then(setLock, () => undefined)
  }, [])
  const sync = useCallback(async () => {
    setBusy(true)
    try { setData(await loadCredentialList(true)); setAudit(await credentialsApi.audit()) } catch (e) { toastError(e) } finally { setBusy(false) }
  }, [])
  useEffect(() => {
    loadLocal()
    void sync()
    window.addEventListener('setto2:passwords', loadLocal)
    return () => window.removeEventListener('setto2:passwords', loadLocal)
  }, [loadLocal, sync])
  useEffect(() => {
    const it = intents.passwords
    if (!it) return
    if (it.action === 'new') setEditing({ item: null })
    // Desde el widget, con las claves bloqueadas: acá se pide el PIN y se copia.
    if ((it.action === 'copy-password' || it.action === 'copy-username') && typeof it.payload === 'string') {
      const id = it.payload, what = it.action === 'copy-password' ? 'password' : 'username'
      loadLocalCredentialList().then((r) => { const c = r.items.find((x) => x.id === id); if (c) void copySecret(c, what) }, toastError)
    }
    clearIntent('passwords')
  }, [intents.passwords])

  const items = useMemo(() => (data?.items ?? []).filter((c) => !hidden.has(c.id)), [data, hidden])
  const favs = useMemo(() => new Set(data?.favorites ?? []), [data])
  const weak = useMemo(() => new Set(audit?.weak ?? []), [audit])
  const reused = useMemo(() => new Set((audit?.reused ?? []).flat()), [audit])
  const count = (s: Set<string>): number => items.filter((c) => s.has(c.id)).length
  const cats = useMemo(() => [...new Set(items.map((c) => c.categoria?.trim()).filter((c): c is string => !!c))].sort(), [items])
  const shown = useMemo(() => {
    const list = filterCredentials(items, q).filter((c) =>
      (!cat || c.categoria?.trim() === cat) && (filter === 'all' || (filter === 'fav' ? favs : filter === 'weak' ? weak : reused).has(c.id)))
    const sorted = sortCredentialsBy(list, sort)
    return [...sorted.filter((c) => favs.has(c.id)), ...sorted.filter((c) => !favs.has(c.id))]
  }, [items, q, cat, filter, favs, weak, reused, sort])

  const toggleFav = (c: Credential): void => { credentialsApi.toggleFavorite(c.id).then((favorites) => { setData((d) => d && { ...d, favorites }); window.dispatchEvent(new Event('setto2:passwords')) }, toastError) }
  const remove = (c: Credential): void => removeWithUndo(c.id, `${c.nombre} borrada`, async () => { await credentialsApi.remove(c.id); window.dispatchEvent(new Event('setto2:passwords')) })
  const exportCsv = async (): Promise<void> => {
    if (!await confirm({ title: '¿Exportar las claves?', message: 'El archivo CSV lleva todas las contraseñas a la vista. Borralo cuando termines de usarlo.', confirmLabel: 'Exportar', danger: true })) return
    try {
      let r = await credentialsApi.exportCsv()
      if (!r.ok) { if (!await askPin()) return; r = await credentialsApi.exportCsv() }
      if (r.ok && !r.canceled) toast(`Se exportaron ${plural(r.count ?? 0, 'clave', 'claves')}`)
    } catch (e) { toastError(e) }
  }

  const settle = (c: Credential, choice: 'local' | 'remote'): void => {
    resolveConflict(c.id, choice).then(() => toast(choice === 'local' ? `${c.nombre}: queda la de esta PC` : `${c.nombre}: queda la de la otra PC`, 'ok', choice === 'local' ? {}
      : { ms: 8000, action: { label: 'Deshacer', run: () => { resolveConflict(c.id, 'undo').catch(toastError) } } }), toastError)
  }
  const askMaster = (): void => { credentialsApi.e2eStatus().then((status) => { if (status.state === 'locked') setUnlock({ open: true, status }); else void sync() }, toastError) }
  const waiting = items.filter((c) => c.e2e === 'remote').length
  const conflicts = items.filter((c) => c.e2e === 'conflict').length

  const view = data && syncView(data, ago)
  // «Sincronizado» a secas hacía creer que las contraseñas también viajan.
  const state = view?.kind === 'synced' && items.length > 0 && !items.some((c) => c.e2e) ? { text: 'Lista sincronizada', sub: 'Las contraseñas quedan en esta PC' } : view
  return (
    <div className="h-full flex flex-col gap-3 p-5">
      <PageHeader title="Claves" subtitle={state ? [state.text, state.sub].filter(Boolean).join(' · ') : 'Cargando…'}>
        {lock?.pinEnabled && (
          <Button icon={lock.unlocked ? LockOpen : Lock} onClick={() => { if (lock.unlocked) credentialsApi.lock().then(setLock, toastError); else void askPin() }}>{lock.unlocked ? 'Bloquear' : 'Desbloquear'}</Button>
        )}
        <Menu trigger={(p) => <Button {...p} aria-label="Más opciones"><DotsThree size={17} weight="bold" /></Button>} items={[
          { label: busy ? 'Actualizando…' : 'Actualizar', icon: ArrowsClockwise, disabled: busy, onClick: () => void sync() },
          { label: lock?.pinEnabled ? 'Cambiar el PIN' : 'Proteger con PIN', icon: Lock, onClick: () => setPinOpen(true) },
          null,
          { label: 'Exportar a CSV', icon: Export, onClick: () => void exportCsv() },
        ]} />
        <Button variant="primary" icon={Plus} onClick={() => setEditing({ item: null })}>Nueva clave</Button>
      </PageHeader>

      {(waiting > 0 || conflicts > 0) && (
        <div role="status" className="rise card shrink-0 flex items-center gap-2.5 pl-3.5 pr-2 py-2 min-h-12">
          {conflicts > 0 ? <CloudWarning size={16} className="text-amber shrink-0" /> : <CloudArrowDown size={16} className="text-ink-2 shrink-0" />}
          <span className="flex-1">{[
            waiting && `${plural(waiting, 'contraseña guardada', 'contraseñas guardadas')} desde otra computadora.`,
            conflicts && `${plural(conflicts, 'clave tiene', 'claves tienen')} otra contraseña en tu otra PC: elegí cuál queda en el menú ⋯ de su fila.`,
          ].filter(Boolean).join(' ')}</span>
          {waiting > 0 && <Button variant="primary" onClick={askMaster}>Traerlas…</Button>}
        </div>
      )}

      <section className="rise card p-3 flex flex-col gap-3 shrink-0" style={at(2)}>
        <Tabs label="Filtrar claves" value={filter} onChange={setFilter} items={[{ id: 'all', label: 'Todas' }, { id: 'fav', label: 'Favoritas' }, { id: 'weak', label: 'Débiles' }, { id: 'reused', label: 'Repetidas' }]} />
        <div className="grid grid-cols-4 gap-2.5">
          <Stat icon={Key} label="Guardadas" value={items.length} i={3} />
          <Stat icon={Star} label="Favoritas" value={count(favs)} i={4} />
          <Stat icon={ShieldWarning} label="Débiles" value={count(weak)} i={5} />
          <Stat icon={Dup} label="Repetidas" value={count(reused)} i={6} />
        </div>
      </section>

      <section className="rise card p-3 flex-1 min-h-72 flex flex-col gap-2.5" style={at(5)}>
        <div className="flex items-center gap-2">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar claves…" className="w-60" />
          {cats.length > 0 && <Select label="Categoría" value={cat} onChange={setCat} options={[{ id: '', label: 'Todas las categorías' }, ...cats.map((c) => ({ id: c, label: c }))]} />}
          <span className="flex-1" />
          <Select label="Orden" icon={ClockCounterClockwise} value={sort} options={SORTS} onChange={(v) => { setSort(v as CredentialSort); localStorage.setItem(SORT_KEY, v) }} />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">
          {data && !shown.length ? (
            items.length
              ? <Empty icon={Key} title="Ninguna clave coincide" text="Probá con otra búsqueda o quitá los filtros." />
              : <Empty icon={Key} title="Todavía no guardaste claves" text="Guardá usuarios y contraseñas para copiarlos con un clic."><Button variant="primary" icon={Plus} onClick={() => setEditing({ item: null })}>Nueva clave</Button></Empty>
          ) : (
            <table className="tbl">
              <colgroup><col /><col className="w-[24%]" /><col className="opt w-[14%]" /><col className="w-[104px]" /><col className="opt w-[13%]" /><col className="w-[156px]" /></colgroup>
              <thead><tr><th>Nombre</th><th>Usuario</th><th className="opt">Categoría</th><th>Estado</th><th className="opt">Último uso</th><th><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>
                {shown.map((c, i) => (
                  <tr key={c.id} className="rise" style={at(i + 7)} onDoubleClick={() => setEditing({ item: c })}>
                    <td>
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Logo c={c} />
                        <span className="min-w-0 truncate text-ink font-medium">{c.nombre}</span>
                        {favs.has(c.id) && <Star size={11} weight="fill" className="text-ink-3 shrink-0" />}
                      </span>
                    </td>
                    <td title={c.usuario}>{c.usuario || '–'}</td>
                    <td className="opt">{c.categoria || '–'}</td>
                    <td><Status c={c} weak={weak.has(c.id)} reused={reused.has(c.id)} /></td>
                    <td className="opt">{ago(c.lastUsedAt) || '–'}</td>
                    <td>
                      <span className="flex justify-end">
                        <span className="row-actions flex">
                          {c.usuario && <IconButton icon={User} label="Copiar usuario" onClick={() => void copySecret(c, 'username')} />}
                          <IconButton icon={PencilSimple} label="Editar" onClick={() => setEditing({ item: c })} />
                        </span>
                        <IconButton icon={Copy} label="Copiar contraseña" disabled={!c.hasPassword} onClick={() => void copySecret(c, 'password')} />
                        <Menu trigger={(p) => <button type="button" aria-label={`Más acciones de ${c.nombre}`} className="btn btn-ghost btn-icon" {...p}><DotsThree size={16} weight="bold" /></button>} items={[
                          ...(c.e2e === 'conflict' ? [
                            { label: 'Dejar la de esta PC', icon: Desktop, onClick: () => settle(c, 'local') },
                            { label: 'Usar la de la otra PC', icon: CloudArrowDown, onClick: () => settle(c, 'remote') }, null,
                          ] : []),
                          { label: favs.has(c.id) ? 'Quitar de favoritas' : 'Marcar como favorita', icon: Star, onClick: () => toggleFav(c) },
                          ...(c.url ? [{ label: `Abrir ${displayHost(c.url)}`, icon: ArrowSquareOut, onClick: () => { window.open(absoluteUrl(c.url!), '_blank', 'noopener') } }] : []),
                          { label: 'Editar', icon: PencilSimple, onClick: () => setEditing({ item: c }) },
                          null,
                          { label: 'Borrar', icon: Trash, danger: true, onClick: () => remove(c) },
                        ]} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {shown.length > 0 && <p className="text-[12px] text-ink-3 px-1">{shown.length === items.length ? plural(items.length, 'clave', 'claves') : `${shown.length} de ${items.length} claves`}</p>}
      </section>

      <Editor open={!!editing} item={editing?.item ?? null} items={items} onClose={() => setEditing(null)} onSaved={() => { void sync(); window.dispatchEvent(new Event('setto2:passwords')) }} />
      <SyncDialog open={!!unlock?.open} status={unlock?.status ?? null} onClose={() => setUnlock((u) => u && { ...u, open: false })} onStatus={(status) => setUnlock((u) => u && { ...u, status })} />
      <PinSettings open={pinOpen} status={lock} onClose={() => setPinOpen(false)} onSaved={setLock} />
    </div>
  )
}

function Status({ c, weak, reused }: { c: Credential; weak: boolean; reused: boolean }): JSX.Element {
  if (c.e2e === 'conflict') return <Chip tone="red" dot>Conflicto</Chip>
  if (c.e2e === 'remote' && !c.hasPassword) return <Chip dot>En la nube</Chip>
  if (!c.hasPassword) return <Chip dot>Sin contraseña</Chip>
  if (weak) return <Chip tone="red" dot>Débil</Chip>
  if (reused) return <Chip tone="amber" dot>Repetida</Chip>
  return <span className="text-ink-3">Segura</span>
}
