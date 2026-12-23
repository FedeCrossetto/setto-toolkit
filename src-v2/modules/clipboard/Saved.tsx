import { useMemo, useState } from 'react'
import { BookmarkSimple, Copy, Plus, PushPin, PushPinSlash, Trash } from '@phosphor-icons/react'
import { LANG_LABEL, LANGUAGES } from '../../../src/plugins/snippets/langs'
import type { Snippet, SnippetLanguage } from '../../../src/plugins/snippets/types'
import { ago } from '../../lib/format'
import { call } from '../../lib/ipc'
import { askFor, listSaved, loadSaved, oneLine, textOf, titleOf, type Saved as Data } from '../../lib/saved'
import { at, Button, Chip, cx, Empty, Field, IconButton, SearchInput } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { Select } from '../../ui/popover'
import { removeWithUndo, toast, toastError, useHidden } from '../../ui/toast'

export type Draft = Pick<Snippet, 'id' | 'title' | 'content' | 'language' | 'tags' | 'description' | 'pinned' | 'collectionId'>
export const newDraft = (content = '', language: SnippetLanguage = 'plaintext'): Draft => ({ id: '', title: '', content, language, tags: [], description: '', pinned: false, collectionId: null })

/** Guarda sólo lo que cambió sobre lo último que hay en el disco (el uso se cuenta también desde Ctrl+Alt+V). */
async function save(id: string, patch: Partial<Snippet>): Promise<void> {
  const now = (await loadSaved()).snippets.find((s) => s.id === id)
  await call('snippets:save', { ...newDraft(), id: id || crypto.randomUUID(), ...now, ...patch })
}

export function Saved({ data, reload, onEdit, onCopy }: { data: Data | null; reload: () => void; onEdit: (d: Draft) => void; onCopy: (s: Snippet) => void }): JSX.Element {
  const hidden = useHidden()
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('')
  const groups = data?.collections ?? []
  const inGroup = groups.some((g) => g.id === group) ? group : ''
  const all = useMemo(() => (data?.snippets ?? []).filter((s) => !hidden.has(s.id)), [data, hidden])
  const shown = useMemo(() => listSaved(all.filter((s) => !inGroup || s.collectionId === inGroup), q), [all, inGroup, q])
  const pin = (s: Snippet): void => { save(s.id, { pinned: !s.pinned }).then(reload, toastError) }
  const dropGroup = async (): Promise<void> => {
    const g = groups.find((x) => x.id === inGroup)
    if (!g || !await confirm({ title: `¿Borrar el grupo «${g.name}»?`, message: 'Sus textos no se borran: quedan sin grupo.', confirmLabel: 'Borrar el grupo', danger: true })) return
    try {
      const now = await loadSaved()
      for (const s of now.snippets.filter((x) => x.collectionId === g.id)) await save(s.id, { collectionId: null })
      await call('snippets:collections-save', now.collections.filter((x) => x.id !== g.id))
      setGroup(''); reload(); toast('Grupo borrado')
    } catch (e) { toastError(e) }
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Buscar en lo guardado…" className="w-64" onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); onCopy(shown[0]) } }} />
        {groups.length > 0 && <Select label="Grupo" value={inGroup} onChange={setGroup} options={[{ id: '', label: 'Todos los grupos' }, ...groups.map((g) => ({ id: g.id, label: g.name }))]} />}
        {inGroup && <IconButton icon={Trash} label="Borrar el grupo" onClick={() => void dropGroup()} />}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {!shown.length ? data && (all.length
          ? <Empty icon={BookmarkSimple} title="Ningún texto coincide" text="Probá con otra búsqueda o con otro grupo." />
          : <Empty icon={BookmarkSimple} title="Todavía no guardaste textos" text="Guardá lo que escribís seguido y pegalo desde cualquier programa."><Button icon={Plus} onClick={() => onEdit(newDraft())}>Guardar el primero</Button></Empty>
        ) : (
          <table className="tbl">
            <colgroup><col className="w-[30%]" /><col /><col className="opt w-[15%]" /><col className="w-[112px]" /><col className="w-[104px]" /></colgroup>
            <thead><tr><th>Nombre</th><th>Texto</th><th className="opt">Grupo</th><th>Último uso</th><th><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>
              {shown.map((s, i) => (
                <tr key={s.id} className="rise" style={at(i + 7)} onClick={() => onEdit(s)}>
                  <td className="text-ink! font-medium">
                    <span className="flex items-center gap-2 min-w-0">
                      {s.pinned && <PushPin size={12} weight="fill" className="text-ink-3 shrink-0" />}
                      <span className="truncate">{titleOf(s)}</span>
                    </span>
                  </td>
                  <td><span className={cx('block truncate', s.language !== 'plaintext' && 'font-mono text-[12px]')}>{oneLine(textOf(s))}</span></td>
                  <td className="opt">{groups.find((g) => g.id === s.collectionId)?.name ?? '–'}</td>
                  <td>{s.lastUsedAt ? ago(s.lastUsedAt) : '–'}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <span className="flex justify-end">
                      <span className="row-actions flex">
                        <IconButton icon={s.pinned ? PushPinSlash : PushPin} label={s.pinned ? 'Desfijar' : 'Fijar'} onClick={() => pin(s)} />
                        <IconButton icon={Trash} label="Borrar" onClick={() => removeSaved(s.id, reload)} />
                      </span>
                      <IconButton icon={Copy} label="Copiar" onClick={() => onCopy(s)} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

function removeSaved(id: string, reload: () => void): void {
  removeWithUndo(id, 'Texto guardado borrado', async () => { await call('snippets:delete', id); reload() })
}

const NEW = '+'
const TYPES = LANGUAGES.map((id) => ({ id, label: LANG_LABEL[id] }))

export function Editor({ draft, data, onClose, onSaved }: { draft: Draft; data: Data | null; onClose: () => void; onSaved: () => void }): JSX.Element {
  const [d, setD] = useState(draft)
  const [tags, setTags] = useState(draft.tags.join(', '))
  const [groupName, setGroupName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<Draft>): void => setD((x) => ({ ...x, ...p }))
  const dirty = JSON.stringify(d) !== JSON.stringify(draft) || tags !== draft.tags.join(', ')
  const asks = askFor({ ...d, createdAt: '', updatedAt: '' })
  const close = async (): Promise<void> => {
    if (dirty && !await confirm({ title: '¿Cerrar sin guardar?', message: 'Se pierde lo que escribiste.', confirmLabel: 'Cerrar sin guardar', danger: true })) return
    onClose()
  }
  const submit = async (): Promise<void> => {
    if (!d.content.trim()) { setError('Escribí el texto que querés guardar.'); return }
    if (busy) return
    setBusy(true)
    try {
      let collectionId = d.collectionId
      if (collectionId === NEW) {
        const name = groupName.trim()
        const now = (await loadSaved()).collections
        const same = now.find((g) => g.name.toLowerCase() === name.toLowerCase())
        collectionId = !name ? null : same?.id ?? crypto.randomUUID()
        if (name && !same) await call('snippets:collections-save', [...now, { id: collectionId, name, createdAt: new Date().toISOString() }])
      }
      await save(d.id, {
        title: d.title.trim() || oneLine(d.content, 50), content: d.content, language: d.language, description: d.description.trim(), pinned: d.pinned, collectionId,
        tags: [...new Set(tags.split(',').map((t) => t.trim()).filter(Boolean))],
      })
      toast('Texto guardado'); onSaved(); onClose()
    } catch (e) { toastError(e); setBusy(false) }
  }
  return (
    <Modal open onClose={() => void close()} width={620} title={d.id ? 'Editar texto guardado' : 'Guardar un texto'} subtitle="Lo pegás desde cualquier programa con Ctrl+Alt+V." onSubmit={() => void submit()}
      footer={<>
        <span className="mr-auto flex">
          <IconButton icon={d.pinned ? PushPinSlash : PushPin} on={d.pinned} label={d.pinned ? 'Desfijar' : 'Fijar arriba'} onClick={() => set({ pinned: !d.pinned })} />
          {d.id && <IconButton icon={Trash} label="Borrar" onClick={() => { removeSaved(d.id, onSaved); onClose() }} />}
        </span>
        <Button onClick={() => void close()}>Cancelar</Button>
        <Button variant="primary" type="submit" disabled={busy}>Guardar</Button>
      </>}>
      <div className="flex flex-col gap-3.5">
        <Field label="Nombre"><input autoFocus className="field" value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="Si lo dejás vacío, usa el principio del texto" /></Field>
        <Field label="Texto" error={error} hint={asks.length ? <>Al pegarlo te va a preguntar: {asks.map((a) => <Chip key={a.name} className="ml-1">{a.name}</Chip>)}</> : 'Donde pongas {{ticket}}, te pregunta ese dato antes de pegar.'}>
          <textarea className={cx('field max-h-[36vh]', d.language !== 'plaintext' && 'font-mono text-[12.5px]')} rows={8} spellCheck={d.language === 'plaintext'} aria-invalid={!!error} value={d.content}
            onChange={(e) => { set({ content: e.target.value }); setError('') }} onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); void submit() } }} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Grupo">
            {d.collectionId === NEW
              ? <input autoFocus className="field" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Nombre del grupo" />
              : <Select field label="Grupo" value={d.collectionId ?? ''} onChange={(v) => set({ collectionId: v || null })} options={[{ id: '', label: 'Sin grupo' }, ...(data?.collections ?? []).map((g) => ({ id: g.id, label: g.name })), { id: NEW, label: 'Grupo nuevo…' }]} />}
          </Field>
          <Field label="Tipo"><Select field label="Tipo" value={d.language} onChange={(v) => set({ language: v as SnippetLanguage })} options={TYPES} /></Field>
          <Field label="Etiquetas"><input className="field" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Separadas por coma" /></Field>
          <Field label="Detalle"><input className="field" value={d.description} onChange={(e) => set({ description: e.target.value })} placeholder="Para qué sirve" /></Field>
        </div>
      </div>
    </Modal>
  )
}
