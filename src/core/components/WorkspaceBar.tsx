import { useState } from 'react'
import { Check, ChevronDown, LayoutGrid, PanelLeftOpen } from 'lucide-react'
import { ContextMenu } from './ContextMenu'
import { PluginIcon } from '../pluginIcons'
import { useApp } from '../AppContext'
import { allPlugins, getPlugin } from '../plugin-registry'
import { emptySpace, removeSpace, type Space } from '../workspaces'
import { Modal, useConfirm } from './Modal'
import { ArrowsLeftRight, Briefcase, Code, House, ClockCounterClockwise, SlidersHorizontal, Plus, X, Rows, Columns } from '@phosphor-icons/react'

const symbols = [
  { id: 'Inicio', icon: House }, { id: 'Trabajo', icon: Briefcase },
  { id: 'Código', icon: Code }, { id: 'General', icon: LayoutGrid },
]
const tones = ['Predeterminado', 'Menta', 'Cielo', 'Ámbar', 'Rosa']

export function WorkspaceBar(): JSX.Element {
  const { state, dispatch } = useApp()
  const { current, items } = state.spaces
  const space = items[current]!
  const confirm = useConfirm()
  const [draft, setDraft] = useState<Partial<Space>>({})
  const SymbolIcon = symbols.find(s => s.id === space.symbol)?.icon ?? LayoutGrid
  const edit = (create: boolean): void => {
    setName(create ? '' : space.name)
    setDraft(create ? {} : { symbol: space.symbol, color: space.color, shortcuts: space.shortcuts })
    setDialog(create ? 'create' : 'rename')
  }
  const [dialog, setDialog] = useState<'create' | 'rename' | 'history' | 'split' | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const preferred = ['sql-runner', 'file-editor', 'terminal', 'notes']
  const rank = (id: string): number => preferred.includes(id) ? preferred.indexOf(id) : preferred.length
  const choices = allPlugins.filter(p => p.id !== space.main && !state.disabledPlugins.includes(p.id))
    .sort((a, b) => rank(a.id) - rank(b.id))
  const mainName = getPlugin(space.main)?.name
  const secondPosition = space.rows ? (space.flipped ? 'arriba' : 'abajo') : (space.flipped ? 'a la izquierda' : 'a la derecha')
  const [name, setName] = useState('')
  const duplicate = items.some((s, i) => (dialog !== 'rename' || i !== current) && s.name.toLowerCase() === name.trim().toLowerCase())
  const apply = (index: number, list = items): void =>
    dispatch({ type: 'SET_SPACES', spaces: { current: index, items: list } })
  const update = (patch: Partial<Space>): void =>
    apply(current, items.map((s, i) => i === current ? { ...s, ...patch } : s))
  const close = (): void => setDialog(null)
  const button = 'ui-btn ui-btn-ghost ui-btn-sm shrink-0'
  return (
    <div className="workspace-bar flex flex-wrap items-center gap-1 shrink-0 t-footnote">
      <button className={button + ' hairline max-w-48'} aria-label={'Espacio de trabajo: ' + space.name}
        aria-haspopup="menu" aria-expanded={!!menu} onClick={e => {
          const rect = e.currentTarget.getBoundingClientRect()
          setMenu(menu ? null : { x: rect.left, y: rect.bottom + 5 })
        }}>
        <SymbolIcon size={16} className="shrink-0" />
        <span className="truncate">{space.name}</span><ChevronDown size={13} />
      </button>
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} items={items.map((s, i) => ({
        label: s.name, icon: i === current ? Check : undefined, action: () => apply(i),
      }))} />}
      <button className={button} title="Nuevo espacio" aria-label="+ Espacio" onClick={() => edit(true)}><Plus size={16} /></button>
      <button className={button} title="Personalizar espacio" aria-label="Personalizar espacio" onClick={() => edit(false)}><SlidersHorizontal size={17} /></button>
      <button className={button} onClick={() => setDialog('history')}><ClockCounterClockwise size={16} />Historial</button>
      {space.shortcuts?.filter(id => !state.disabledPlugins.includes(id)).map(id => {
        const p = getPlugin(id)
        return p && <button key={id} className={button} title={p.name} aria-label={'Ir a ' + p.name}
          onClick={() => dispatch({ type: 'OPEN_TAB', pluginId: id })}><PluginIcon icon={p.icon} size={16} /></button>
      })}
      <div className="flex-1" />
      <button className="ui-btn ui-btn-primary ui-btn-sm shrink-0" onClick={() => setDialog('split')}>
        <PanelLeftOpen size={15} />{space.side ? 'Cambiar segundo panel' : 'Dividir pantalla'}
      </button>
      <Modal open={dialog === 'split'} onClose={close} width={510} title="Dividir pantalla"
        subtitle={`Mantené ${mainName} abierto y elegí qué herramienta mostrar ${secondPosition}.`}>
        <div className="px-4 pb-4">
          <div className={`grid gap-2 mb-4 t-body font-semibold ${space.rows ? 'grid-rows-2' : 'grid-cols-2'}`}>
            <div className={`rounded-lg hairline bg-surface p-4 text-center truncate ${space.flipped ? 'order-last' : ''}`}>{mainName}</div>
            <div className="rounded-lg border border-dashed border-primary/50 bg-primary/10 text-primary p-4 text-center">Elegí una herramienta</div>
          </div>
          <div className="grid grid-cols-2 gap-1 overflow-y-auto max-h-[40vh]">
            {choices.map(p => <button key={p.id} className="fl-row flex items-center gap-2 p-2 text-left t-body"
              onClick={() => { update({ side: p.id }); close() }}>
              <PluginIcon icon={p.icon} size={17} />
              <span className="truncate">{p.name}</span>
              {p.id === space.side && <Check size={14} className="ml-auto text-primary" />}
            </button>)}
          </div>
        </div>
      </Modal>
      {space.side && <>
        <button className={button} title="Intercambiar paneles" aria-label="Intercambiar paneles" onClick={() => update({ flipped: !space.flipped, ratio: 100 - space.ratio })}><ArrowsLeftRight size={16} /></button>
        <button className={button} title={space.rows ? 'En columnas' : 'En filas'} aria-label={space.rows ? 'En columnas' : 'En filas'} onClick={() => update({ rows: !space.rows })}>{space.rows ? <Columns size={16} /> : <Rows size={16} />}</button>
        <button className={button} title="Cerrar división" aria-label="Cerrar división" onClick={() => update({ side: undefined, flipped: false, rows: false })}><X size={16} /></button>
      </>}
      <Modal open={dialog === 'history'} onClose={close} title={'Historial · ' + space.name}
        subtitle="Últimos 100 cambios de módulo en este espacio.">
        <div className="max-h-[50vh] overflow-auto">
          {!space.history.length && <p className="p-4">Todavía no hay actividad.</p>}
          {space.history.map(({ id, at }, i) => (
            <button key={i} className="fl-row w-full flex justify-between p-2" disabled={state.disabledPlugins.includes(id)}
              onClick={() => { close(); dispatch({ type: 'OPEN_TAB', pluginId: id }) }}>
              {getPlugin(id)?.name}
              <time className="text-on-surface-variant">{new Date(at).toLocaleString('es-AR')}</time>
            </button>
          ))}
        </div>
        {!!space.history.length && <button className={button} onClick={() => update({ history: [] })}>Limpiar historial</button>}
      </Modal>
      <Modal open={dialog === 'create' || dialog === 'rename'} onClose={close}
        title={dialog === 'create' ? 'Nuevo espacio' : 'Personalizar espacio'}
        subtitle="Cada espacio recuerda sus paneles y su historial. Los datos y conexiones son compartidos.">
        <form className="flex flex-col gap-3 p-4" onSubmit={e => {
          e.preventDefault()
          if (!name.trim() || duplicate) return
          if (dialog === 'create') apply(items.length, [...items, { ...emptySpace(name.trim()), ...draft }])
          else update({ ...draft, name: name.trim() })
          close()
        }}>
          <input className="bg-surface hairline rounded-lg px-3 py-2" aria-label="Nombre del espacio" placeholder="Ej. Winsystems"
            maxLength={40} value={name} onChange={e => setName(e.target.value)} />
          <div className="space-options flex items-center gap-1">
            {symbols.map(({id, icon: Icon}) => <button type="button" className={button} key={id} title={id} aria-label={id}
              aria-pressed={(draft.symbol ?? 'General') === id} onClick={() => setDraft({ ...draft, symbol: id })}><Icon size={18} /></button>)}
            <span className="flex-1" />
            {tones.map(t => <button type="button" key={t} title={t} aria-label={t} className="swatch" data-tone={t}
              aria-pressed={(draft.color ?? tones[0]) === t} onClick={() => setDraft({ ...draft, color: t })} />)}
          </div>
          <p className="font-semibold">Accesos rápidos · {draft.shortcuts?.length ?? 0}/5</p>
          <div className="space-options grid grid-cols-2 gap-1 max-h-[28vh] overflow-auto">
            {allPlugins.filter(p => !p.pinned && !state.disabledPlugins.includes(p.id)).map(p => {
              const ids = draft.shortcuts ?? []
              const on = ids.includes(p.id)
              return <button type="button" key={p.id} className="fl-row flex items-center gap-2 p-2" aria-pressed={on}
                disabled={!on && ids.length >= 5} onClick={() => setDraft({ ...draft, shortcuts: on ? ids.filter(id => id !== p.id) : [...ids, p.id] })}>
                <PluginIcon icon={p.icon} size={15} />{p.name}{on && <Check size={13} />}</button>
            })}
          </div>
          <div className="flex justify-between">
            {dialog === 'rename' && items.length > 1 && <button type="button" className="ui-btn text-error" onClick={async () => {
              close()
              if (await confirm({ title: '¿Eliminar ' + space.name + '?', message: 'Se eliminan la disposición y el historial de este espacio. Tus archivos y conexiones se conservan.', confirmLabel: 'Eliminar', destructive: true })) {
                dispatch({ type: 'SET_SPACES', spaces: removeSpace(state.spaces) })
              }
            }}>Eliminar espacio</button>}
            <button className="ui-btn ui-btn-primary ml-auto" disabled={!name.trim() || duplicate}>{duplicate ? 'Nombre en uso' : 'Guardar'}</button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
