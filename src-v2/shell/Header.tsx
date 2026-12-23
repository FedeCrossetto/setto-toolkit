import { MagnifyingGlass, Minus, Square, X } from '@phosphor-icons/react'
import { useNav } from '../lib/nav'
import { MODULES } from './modules'

const WIN = 'grid place-items-center w-11 h-12 text-ink-3 transition-colors'

export function Header({ onSearch }: { onSearch: () => void }): JSX.Element {
  const { module } = useNav()
  const m = MODULES.find((x) => x.id === module)!
  return (
    <header className="drag h-12 shrink-0 flex items-center pl-5 bg-side border-b border-line" onDoubleClick={(e) => { if (e.target === e.currentTarget) window.api.send('window:maximize') }}>
      <span key={module} className="fade flex items-center gap-2 text-ink-2 font-medium"><m.icon size={16} />{m.label}</span>
      <div className="flex-1" />
      <button type="button" onClick={onSearch} className="no-drag btn btn-outline h-[30px]! mr-3 text-ink-3!">
        <MagnifyingGlass size={14} /> Buscar <span className="kbd ml-3">Ctrl K</span>
      </button>
      {window.api.platform !== 'darwin' && (
        <div className="no-drag flex">
          <button type="button" aria-label="Minimizar" className={`${WIN} hover:bg-hover hover:text-ink`} onClick={() => window.api.send('window:minimize')}><Minus size={13} /></button>
          <button type="button" aria-label="Maximizar" className={`${WIN} hover:bg-hover hover:text-ink`} onClick={() => window.api.send('window:maximize')}><Square size={11} /></button>
          <button type="button" aria-label="Cerrar" className={`${WIN} hover:bg-[#d3372f] hover:text-white`} onClick={() => window.api.send('window:close')}><X size={13} /></button>
        </div>
      )}
    </header>
  )
}
