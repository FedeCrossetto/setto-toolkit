import { ClipboardText, Code, Database, GearSix, GitBranch, House, Key, Notebook, TerminalWindow, Wallet, type Icon } from '@phosphor-icons/react'
import type { ModuleId } from '../lib/nav'

export const MODULES: { id: ModuleId; label: string; icon: Icon }[] = [
  { id: 'home', label: 'Inicio', icon: House },
  { id: 'editor', label: 'Editor', icon: Code },
  { id: 'clipboard', label: 'Portapapeles', icon: ClipboardText },
  { id: 'passwords', label: 'Claves', icon: Key },
  { id: 'sql', label: 'Consultas SQL', icon: Database },
  { id: 'notes', label: 'Notas', icon: Notebook },
  { id: 'expenses', label: 'Gastos', icon: Wallet },
  { id: 'terminal', label: 'Terminal', icon: TerminalWindow },
  { id: 'repos', label: 'Repositorios', icon: GitBranch },
  { id: 'settings', label: 'Ajustes', icon: GearSix },
]
