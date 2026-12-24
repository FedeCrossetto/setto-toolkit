import { useSyncExternalStore } from 'react'

export type ModuleId = 'home' | 'clipboard' | 'passwords' | 'sql' | 'notes' | 'editor' | 'expenses' | 'terminal' | 'repos' | 'settings'

/** Pedido puntual al abrir un módulo ("nueva clave", "abrí este SQL"…). */
export interface Intent { action: string; payload?: unknown; at: number }

interface NavState { module: ModuleId; intents: Partial<Record<ModuleId, Intent>> }

const KEY = 'setto2:module'
const IDS: ModuleId[] = ['home', 'clipboard', 'passwords', 'sql', 'notes', 'editor', 'expenses', 'terminal', 'repos', 'settings']
const saved = localStorage.getItem(KEY) as ModuleId | null

let state: NavState = { module: saved && IDS.includes(saved) ? saved : 'home', intents: {} }
const subs = new Set<() => void>()
const set = (next: NavState): void => { state = next; subs.forEach((f) => f()) }
const subscribe = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f) } }

export const useNav = (): NavState => useSyncExternalStore(subscribe, () => state)

export function go(module: ModuleId, action?: string, payload?: unknown): void {
  localStorage.setItem(KEY, module)
  set({ module, intents: action ? { ...state.intents, [module]: { action, payload, at: Date.now() } } : state.intents })
}

export function clearIntent(module: ModuleId): void {
  if (!state.intents[module]) return
  const intents = { ...state.intents }
  delete intents[module]
  set({ ...state, intents })
}

/** Módulos del motor que tienen pantalla en la v2. */
const HERE: Record<string, ModuleId> = { dashboard: 'home', captures: 'clipboard', credentials: 'passwords', 'sql-runner': 'sql', notes: 'notes', 'file-editor': 'editor', 'smart-diff': 'editor', gastos: 'expenses', terminal: 'terminal', 'repo-search': 'repos', settings: 'settings' }

/** Abre un módulo por su id del motor. Lo que la v2 todavía no tiene, no hace nada. */
export function openPlugin(a: { pluginId: string; action?: string; payload?: unknown }): void {
  // Los textos guardados son una pestaña de Portapapeles.
  if (a.pluginId === 'snippets') { go('clipboard', `saved-${a.action ?? 'list'}`, a.payload); return }
  const here = HERE[a.pluginId]
  if (here) go(here, a.action, a.payload)
}
