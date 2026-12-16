import { createContext, type Dispatch } from 'react'
import type { AppAction, AppState } from './types'

export interface AppContextValue {
  state: AppState
  dispatch: Dispatch<AppAction>
}

// Lazy plugins and the mounted shell can load different HMR revisions of AppContext.tsx.
export const AppContext = createContext<AppContextValue | null>(null)
