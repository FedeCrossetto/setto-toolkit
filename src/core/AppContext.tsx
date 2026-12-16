import { useCallback, useContext, useReducer, useEffect, useRef, type ReactNode } from 'react'
import { AppContext, type AppContextValue } from './app-context-instance'
import { withViewTransition } from './fx'
import type { AppState, AppAction, Tab, Theme, PluginIntent } from './types'
import { allPlugins, getPlugin } from './plugin-registry'
import { touchMounted } from './navigation'

const THEME_KEY    = 'app-theme'
const SIDEBAR_KEY  = 'app-sidebar-collapsed'
const DISABLED_KEY = 'plugins-disabled'
const TABS_KEY     = 'app-open-tabs'
/** '1' once the welcome flow was completed or skipped. */
export const ONBOARDING_KEY = 'app-onboarding-done'
/** Rediseño v2: aplica una vez los módulos ocultos por defecto (defaultDisabled). */
const MODULES_V2_KEY = 'plugins-defaults-v2'

function getInitialTheme(): Theme {
  const stored = localStorage.getItem(THEME_KEY)
  if (stored === 'light' || stored === 'dark') return stored
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function getInitialSidebarCollapsed(): boolean {
  const stored = localStorage.getItem(SIDEBAR_KEY)
  return stored === null ? true : stored === 'true'
}

function getInitialDisabledPlugins(): string[] {
  let stored: string[] = []
  try {
    const raw = localStorage.getItem(DISABLED_KEY)
    stored = raw ? (JSON.parse(raw) as string[]) : []
  } catch { /* corrupt → defaults */ }
  if (!localStorage.getItem(MODULES_V2_KEY)) {
    localStorage.setItem(MODULES_V2_KEY, '1')
    // Los módulos de uso diario siempre visibles; los de desarrollo pesados, ocultos.
    const personal = new Set(allPlugins.filter(p => p.section === 'personal').map(p => p.id))
    const defaults = allPlugins.filter(p => p.defaultDisabled).map(p => p.id)
    stored = [...new Set([...stored.filter(id => !personal.has(id)), ...defaults])]
    // Persistir junto con el flag: si sólo se guardara en el useEffect, un cierre o
    // recarga antes del primer render dejaría el flag puesto con la lista vieja.
    localStorage.setItem(DISABLED_KEY, JSON.stringify(stored))
  }
  // v3: Notas pasa a estar oculto (se reactiva en Ajustes → Módulos)
  if (!localStorage.getItem('plugins-defaults-v3')) {
    localStorage.setItem('plugins-defaults-v3', '1')
    if (!stored.includes('notes')) stored = [...stored, 'notes']
    localStorage.setItem(DISABLED_KEY, JSON.stringify(stored))
  }
  return stored
}

function getInitialTabs(disabled: string[]): { openTabs: Tab[]; activeTabId: string | null } {
  // Se restaura sólo el último módulo usado: montar todos los recientes al
  // arrancar lo haría más lento. Los demás se montan al volver a ellos.
  const fallback = { openTabs: [{ tabId: 'dashboard', pluginId: 'dashboard' }], activeTabId: 'dashboard' }
  try {
    const raw = localStorage.getItem(TABS_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as { openTabs?: Tab[]; activeTabId?: string | null }
    const id = parsed.activeTabId
    if (!id || !getPlugin(id) || disabled.includes(id)) return fallback
    return { openTabs: [{ tabId: id, pluginId: id }], activeTabId: id }
  } catch {
    return fallback
  }
}

function getInitialOnboarding(): boolean {
  try {
    if (localStorage.getItem(ONBOARDING_KEY) === '1') return false
    // Quien ya usaba la app (hay un módulo guardado) no la ve al actualizar;
    // la puede abrir desde Ajustes → Acerca de.
    if (localStorage.getItem(TABS_KEY) !== null) {
      localStorage.setItem(ONBOARDING_KEY, '1')
      return false
    }
    return true
  } catch {
    return false
  }
}

/** Primer arranque en esta PC (se muestra la bienvenida). Se calcula una sola vez. */
export const IS_FRESH_INSTALL = getInitialOnboarding()

import { restoreSpaces, SPACE_KEY, visit } from './workspaces'

const initialDisabled = getInitialDisabledPlugins()
const initialTabs = getInitialTabs(initialDisabled)
const spaces = restoreSpaces(localStorage.getItem(SPACE_KEY), initialTabs.activeTabId ?? 'dashboard',
  (id) => !!getPlugin(id) && !initialDisabled.includes(id))
const first = spaces.items[spaces.current]!

const initialState: AppState = {
  spaces,
  openTabs: (first.side ? [first.side, first.main] : [first.main]).map(id => ({ tabId: id, pluginId: id })),
  activeTabId: first.main,
  commandPaletteOpen: false,
  keyboardShortcutsOpen: false,
  theme: getInitialTheme(),
  sidebarCollapsed: first.collapsed ?? getInitialSidebarCollapsed(),
  disabledPlugins: initialDisabled,
  dirtyPlugins: {},
  moduleSubtitles: {},
  onboardingOpen: IS_FRESH_INSTALL,
}

const keepAlive = (pluginId: string): boolean => !!getPlugin(pluginId)?.keepAlive

/**
 * Reducer del shell + LRU de módulos montados: cada vez que cambia el módulo
 * activo (o el estado "sin guardar"), se reordena y se desmontan los viejos.
 */
function rootReducer(state: AppState, action: AppAction): AppState {
  let next = appReducer(state, action)
  if (next.openTabs === state.openTabs && next.activeTabId === state.activeTabId && next.dirtyPlugins === state.dirtyPlugins && next.spaces === state.spaces) return next
  const { current, items } = next.spaces
  let space = items[current]!
  if (next.activeTabId && (next.activeTabId !== state.activeTabId || next.spaces.current !== state.spaces.current)) {
    space = visit(space, next.activeTabId, Date.now())
  }
  if (space.side && !next.openTabs.some(t => t.tabId === space.side)) space = { ...space, side: undefined }
  if (space !== items[current]) next = { ...next, spaces: { current, items: items.map((s,i) => i === current ? space : s) } }
  const openTabs = touchMounted(next.openTabs, next.activeTabId, next.dirtyPlugins, undefined, id => id === space.side || keepAlive(id))
  return openTabs === next.openTabs ? next : { ...next, openTabs }
}

function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_SPACES': {
      const { current, items } = action.spaces
      const space = items[current]!
      const enabled = (id: string) => !!getPlugin(id) && !state.disabledPlugins.includes(id)
      const main = enabled(space.main) ? space.main : 'dashboard'
      const side = space.side && enabled(space.side) && space.side !== main ? space.side : undefined
      const tabs = [...state.openTabs]
      for (const id of [main, side]) {
        if (id && !tabs.some(t => t.tabId === id)) tabs.push({ tabId: id, pluginId: id })
      }
      const sidebarCollapsed = space.collapsed ?? state.sidebarCollapsed
      return { ...state, openTabs: tabs, activeTabId: main, sidebarCollapsed,
        spaces: { current, items: items.map((s,i) => {
          if (i === current) return { ...s, main, side, collapsed: sidebarCollapsed }
          return s === state.spaces.items[state.spaces.current] ? { ...s, collapsed: state.sidebarCollapsed } : s
        }) } }
    }
    case 'OPEN_TAB': {
      const disabledPlugins = action.enable
        ? state.disabledPlugins.filter(id => id !== action.pluginId)
        : state.disabledPlugins
      const existing = state.openTabs.find((t) => t.pluginId === action.pluginId)
      if (existing) return { ...state, disabledPlugins, activeTabId: existing.tabId }
      const newTab: Tab = { tabId: action.pluginId, pluginId: action.pluginId }
      return {
        ...state,
        openTabs: [...state.openTabs, newTab],
        disabledPlugins,
        activeTabId: newTab.tabId,
      }
    }
    case 'CLOSE_TAB': {
      const tabs = state.openTabs.filter((t) => t.tabId !== action.tabId)
      const activeTabId =
        state.activeTabId === action.tabId
          ? (tabs[tabs.length - 1]?.tabId ?? null)
          : state.activeTabId
      return { ...state, openTabs: tabs, activeTabId }
    }
    case 'SET_ACTIVE_TAB':
      return { ...state, activeTabId: action.tabId }
    case 'TOGGLE_COMMAND_PALETTE':
      return { ...state, commandPaletteOpen: !state.commandPaletteOpen }
    case 'CLOSE_COMMAND_PALETTE':
      return { ...state, commandPaletteOpen: false }
    case 'OPEN_KEYBOARD_SHORTCUTS':
      return { ...state, keyboardShortcutsOpen: true, commandPaletteOpen: false }
    case 'CLOSE_KEYBOARD_SHORTCUTS':
      return { ...state, keyboardShortcutsOpen: false }
    case 'SET_THEME':
      return { ...state, theme: action.theme }
    case 'TOGGLE_SIDEBAR':
      return { ...state, sidebarCollapsed: !state.sidebarCollapsed, spaces: { ...state.spaces,
        items: state.spaces.items.map((s,i) => i === state.spaces.current ? { ...s, collapsed: !state.sidebarCollapsed } : s) } }
    case 'OPEN_IN_EDITOR': {
      // Open the file-editor tab and store the target path/line for the plugin to consume
      const existing = state.openTabs.find((t) => t.pluginId === 'file-editor')
      const tabId = existing?.tabId ?? 'file-editor'
      const openTabs = existing
        ? state.openTabs
        : [...state.openTabs, { tabId: 'file-editor', pluginId: 'file-editor' }]
      return {
        ...state,
        openTabs,
        activeTabId: tabId,
        editorTarget: { path: action.path, line: action.line },
      }
    }
    case 'SEND_TO_DIFF': {
      const existing = state.openTabs.find((t) => t.pluginId === 'smart-diff')
      const tabId    = existing?.tabId ?? 'smart-diff'
      const openTabs = existing
        ? state.openTabs
        : [...state.openTabs, { tabId: 'smart-diff', pluginId: 'smart-diff' }]
      return {
        ...state,
        openTabs,
        activeTabId: tabId,
        diffTarget: { name: action.name, path: action.path, content: action.content },
      }
    }
    case 'SEND_PAIR_TO_DIFF': {
      const existing = state.openTabs.find((t) => t.pluginId === 'smart-diff')
      const tabId    = existing?.tabId ?? 'smart-diff'
      const openTabs = existing
        ? state.openTabs
        : [...state.openTabs, { tabId: 'smart-diff', pluginId: 'smart-diff' }]
      return {
        ...state,
        openTabs,
        activeTabId: tabId,
        diffTarget:  action.file1,
        diffTarget2: action.file2,
      }
    }
    case 'CLEAR_EDITOR_TARGET':
      return { ...state, editorTarget: undefined }
    case 'CLEAR_DIFF_TARGET':
      return { ...state, diffTarget: undefined, diffTarget2: undefined }
    case 'OPEN_TERMINAL_HERE': {
      const existing = state.openTabs.find((t) => t.pluginId === 'terminal')
      const tabId    = existing?.tabId ?? 'terminal'
      const openTabs = existing
        ? state.openTabs
        : [...state.openTabs, { tabId: 'terminal', pluginId: 'terminal' }]
      return { ...state, openTabs, activeTabId: tabId, terminalTarget: { cwd: action.cwd } }
    }
    case 'RUN_IN_TERMINAL': {
      const existing = state.openTabs.find((t) => t.pluginId === 'terminal')
      const tabId    = existing?.tabId ?? 'terminal'
      const openTabs = existing
        ? state.openTabs
        : [...state.openTabs, { tabId: 'terminal', pluginId: 'terminal' }]
      return { ...state, openTabs, activeTabId: tabId, terminalCommand: { content: action.content, stamp: Date.now(), submit: action.submit } }
    }
    case 'CLEAR_TERMINAL_TARGET':
      return { ...state, terminalTarget: undefined, terminalCommand: undefined }
    case 'INTERRUPT_TERMINAL': {
      // Just activate the terminal tab — the Terminal component handles the actual signal
      const existing = state.openTabs.find((t) => t.pluginId === 'terminal')
      if (!existing) return state
      return { ...state, activeTabId: existing.tabId, terminalInterrupt: (state.terminalInterrupt ?? 0) + 1 }
    }
    case 'SET_PLUGIN_DIRTY': {
      const atRisk = action.dirty && (action.atRisk ?? true)
      if (state.dirtyPlugins[action.pluginId] === action.dirty && !!state.unsavedAtRisk?.[action.pluginId] === atRisk) return state
      return {
        ...state,
        dirtyPlugins: { ...state.dirtyPlugins, [action.pluginId]: action.dirty },
        unsavedAtRisk: { ...state.unsavedAtRisk, [action.pluginId]: atRisk },
      }
    }
    case 'MARK_PLUGIN_DIRTY': {
      if (state.dirtyPlugins[action.pluginId] && state.unsavedAtRisk?.[action.pluginId]) return state
      return { ...state, dirtyPlugins: { ...state.dirtyPlugins, [action.pluginId]: true }, unsavedAtRisk: { ...state.unsavedAtRisk, [action.pluginId]: true } }
    }
    case 'MARK_PLUGIN_CLEAN': {
      if (!state.dirtyPlugins[action.pluginId] && !state.unsavedAtRisk?.[action.pluginId]) return state
      return { ...state, dirtyPlugins: { ...state.dirtyPlugins, [action.pluginId]: false }, unsavedAtRisk: { ...state.unsavedAtRisk, [action.pluginId]: false } }
    }
    case 'OPEN_WITH_INTENT': {
      const existing = state.openTabs.find((t) => t.pluginId === action.pluginId)
      const tabId = existing?.tabId ?? action.pluginId
      const openTabs = existing ? state.openTabs : [...state.openTabs, { tabId, pluginId: action.pluginId }]
      const disabledPlugins = state.disabledPlugins.filter(id => id !== action.pluginId)
      return {
        ...state,
        openTabs,
        activeTabId: tabId,
        disabledPlugins,
        pluginIntent: { pluginId: action.pluginId, action: action.action, payload: action.payload, stamp: Date.now() },
      }
    }
    case 'CLEAR_PLUGIN_INTENT':
      return { ...state, pluginIntent: undefined }
    case 'SET_MODULE_SUBTITLE': {
      if (state.moduleSubtitles[action.pluginId] === action.subtitle) return state
      return { ...state, moduleSubtitles: { ...state.moduleSubtitles, [action.pluginId]: action.subtitle } }
    }
    case 'OPEN_ONBOARDING':
      return { ...state, onboardingOpen: true, commandPaletteOpen: false }
    case 'CLOSE_ONBOARDING':
      return { ...state, onboardingOpen: false }
    case 'TOGGLE_PLUGIN': {
      const isDisabled = state.disabledPlugins.includes(action.pluginId)
      const disabledPlugins = isDisabled
        ? state.disabledPlugins.filter(id => id !== action.pluginId)
        : [...state.disabledPlugins, action.pluginId]
      // Close the tab if disabling and it's open
      const openTabs = isDisabled
        ? state.openTabs
        : state.openTabs.filter(t => t.pluginId !== action.pluginId)
      const activeTabId =
        !isDisabled && state.activeTabId === action.pluginId
          ? (openTabs[openTabs.length - 1]?.tabId ?? null)
          : state.activeTabId
      return { ...state, disabledPlugins, openTabs, activeTabId }
    }
    default:
      return state
  }
}

export function AppProvider({ children }: { children: ReactNode }): JSX.Element {
  const [state, rawDispatch] = useReducer(rootReducer, initialState)
  const stateRef = useRef(state)
  stateRef.current = state
  // Cambiar de módulo pasa por View Transitions (fundido corto del panel); el resto, directo.
  const dispatch = useCallback((action: AppAction) => {
    const prev = stateRef.current
    const next = rootReducer(prev, action)
    if (next.activeTabId !== prev.activeTabId && !prev.spaces.items[prev.spaces.current]?.side) withViewTransition(() => rawDispatch(action))
    else rawDispatch(action)
  }, [])

  useEffect(() => {
    try { localStorage.setItem(SPACE_KEY, JSON.stringify(state.spaces)) } catch { /* storage unavailable */ }
  }, [state.spaces])

  useEffect(() => {
    const html = document.documentElement
    if (state.theme === 'dark') {
      html.classList.add('dark')
    } else {
      html.classList.remove('dark')
    }
    localStorage.setItem(THEME_KEY, state.theme)
  }, [state.theme])

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, String(state.sidebarCollapsed))
  }, [state.sidebarCollapsed])

  useEffect(() => {
    localStorage.setItem(DISABLED_KEY, JSON.stringify(state.disabledPlugins))
  }, [state.disabledPlugins])

  // Main pregunta antes de cerrar la ventana si algún módulo tiene cambios que se perderían.
  useEffect(() => {
    const names = Object.entries(state.unsavedAtRisk ?? {}).filter(([, d]) => d).map(([id]) => getPlugin(id)?.name ?? id)
    try { window.api.send('app:dirty', names) } catch { /* ventana sin preload (tests) */ }
  }, [state.unsavedAtRisk])

  useEffect(() => {
    // Sólo importa el último módulo (se restaura al abrir la app).
    try { localStorage.setItem(TABS_KEY, JSON.stringify({ activeTabId: state.activeTabId })) } catch { /* cuota / modo privado */ }
  }, [state.activeTabId])

  return <AppContext.Provider value={{ state, dispatch }}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}

/**
 * Consume intents addressed to `pluginId` (sent with OPEN_WITH_INTENT).
 * The handler runs once per intent; the intent is cleared afterwards.
 */
export function usePluginIntent(pluginId: string, handler: (intent: PluginIntent) => void): void {
  const { state, dispatch } = useApp()
  const handlerRef = useRef(handler)
  handlerRef.current = handler
  const intent = state.pluginIntent
  useEffect(() => {
    if (!intent || intent.pluginId !== pluginId) return
    handlerRef.current(intent)
    dispatch({ type: 'CLEAR_PLUGIN_INTENT' })
  }, [intent, pluginId, dispatch])
}

/**
 * Subtítulo o "migas" que el módulo muestra junto a su nombre en la barra
 * superior (p. ej. la nota abierta). Se limpia al desmontar.
 */
export function useModuleSubtitle(pluginId: string, subtitle: string | null | undefined): void {
  const { dispatch } = useApp()
  const value = subtitle || undefined
  useEffect(() => {
    dispatch({ type: 'SET_MODULE_SUBTITLE', pluginId, subtitle: value })
  }, [dispatch, pluginId, value])
  useEffect(() => () => dispatch({ type: 'SET_MODULE_SUBTITLE', pluginId, subtitle: undefined }), [dispatch, pluginId])
}
