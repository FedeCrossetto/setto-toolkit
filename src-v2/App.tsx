import { lazy, Suspense, useEffect, useState } from 'react'
import { MotionConfig } from 'framer-motion'
import { ActiveContext } from './lib/hooks'
import { go, openPlugin, useNav, type ModuleId } from './lib/nav'
import { call } from './lib/ipc'
import { sizeShortcuts, useLook } from './lib/look'
import { clickSounds } from './lib/sound'
import { Header } from './shell/Header'
import { MODULES } from './shell/modules'
import { Palette } from './shell/Palette'
import { QuickNote } from './shell/QuickNote'
import { Sidebar } from './shell/Sidebar'
import { ConfirmHost } from './ui/modal'
import { useDueAlarm } from './modules/expenses/reminders'
import { useReminderAlarm } from './modules/notes/reminders'
import { PinHost } from './modules/passwords/Pin'
import { usePasswordSync } from './modules/passwords/sync'
import { toast, toastError, ToastHost } from './ui/toast'
import { Boundary } from './shell/Boundary'

const VIEWS: Record<ModuleId, React.LazyExoticComponent<() => JSX.Element>> = {
  home: lazy(() => import('./modules/home/Home').then((m) => ({ default: m.Home }))),
  clipboard: lazy(() => import('./modules/clipboard/Clipboard').then((m) => ({ default: m.Clipboard }))),
  passwords: lazy(() => import('./modules/passwords/Passwords').then((m) => ({ default: m.Passwords }))),
  sql: lazy(() => import('./modules/sql/Sql').then((m) => ({ default: m.Sql }))),
  editor: lazy(() => import('./modules/editor/Editor').then((m) => ({ default: m.Editor }))),
  notes: lazy(() => import('./modules/notes/Notes').then((m) => ({ default: m.Notes }))),
  expenses: lazy(() => import('./modules/expenses/Expenses').then((m) => ({ default: m.Expenses }))),
  terminal: lazy(() => import('./modules/terminal/Terminal').then((m) => ({ default: m.Terminal }))),
  repos: lazy(() => import('./modules/repos/Repos').then((m) => ({ default: m.Repos }))),
  settings: lazy(() => import('./modules/settings/Settings').then((m) => ({ default: m.Settings }))),
}
const NARROW_KEY = 'setto2:sidebar'

export function App(): JSX.Element {
  const { module } = useNav()
  useReminderAlarm()
  useDueAlarm()
  usePasswordSync()
  const { motion } = useLook()
  useEffect(clickSounds, [])
  useEffect(sizeShortcuts, [])
  const [seen, setSeen] = useState<ModuleId[]>([module])
  const [palette, setPalette] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(NARROW_KEY) === '1')
  useEffect(() => setSeen((s) => (s.includes(module) ? s : [...s, module])), [module])
  useEffect(() => localStorage.setItem(NARROW_KEY, collapsed ? '1' : '0'), [collapsed])

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      // `defaultPrevented`: el editor de notas o el de archivos ya lo usó (Ctrl+B ahí es negrita).
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      const k = e.key.toLowerCase()
      const m = MODULES[Number(e.key) - 1]
      if (k === 'k') { e.preventDefault(); setPalette((v) => !v) }
      else if (k === 'b') { e.preventDefault(); setCollapsed((v) => !v) }
      else if (k === ',') { e.preventDefault(); go('settings') }
      else if (m) { e.preventDefault(); go(m.id) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  // Avisos de main: archivos abiertos desde Windows, clic en notificaciones y actualizaciones.
  useEffect(() => {
    const openFile = (p: unknown): void => {
      if (typeof p !== 'string') return
      go('editor')
      import('./modules/editor/docs').then((m) => m.openPath(p)).catch(toastError)
    }
    // Además avisa a main que la interfaz ya está lista (si no, a los 25 s recarga la ventana).
    call('app:pending-file').then(openFile, () => undefined)
    const offs = [
      window.api.on('open-file', openFile),
      window.api.on('app:notification-click', (a) => { if (a && typeof (a as { pluginId?: unknown }).pluginId === 'string') openPlugin(a as { pluginId: string }) }),
      window.api.on('updater:status', (raw) => {
        const s = raw as { type: string; version?: string }
        if (s.type === 'available') toast(`Hay una versión nueva${s.version ? `: ${s.version}` : ''}`, 'info', { ms: 15_000, action: { label: 'Descargar', run: () => { call('updater:download').catch(toastError) } } })
        if (s.type === 'ready') toast('Actualización lista', 'ok', { ms: 60_000, action: { label: 'Reiniciar e instalar', run: () => window.api.send('updater:install') } })
      }),
    ]
    return () => offs.forEach((f) => f())
  }, [])

  return (
    <MotionConfig reducedMotion={motion ? 'user' : 'always'}>
      <div className="h-full flex bg-canvas">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)} />
        <div className="flex-1 min-w-0 flex flex-col">
          <Header onSearch={() => setPalette(true)} />
          <main className="flex-1 min-h-0 relative">
            {MODULES.filter((m) => seen.includes(m.id) || m.id === module).map(({ id, label }) => {
              const View = VIEWS[id]
              return (
                <ActiveContext.Provider key={id} value={id === module}>
                  <section aria-label={label} hidden={id !== module} data-view={id} className="absolute inset-0 overflow-y-auto">
                    <Boundary><Suspense fallback={null}><View /></Suspense></Boundary>
                  </section>
                </ActiveContext.Provider>
              )
            })}
          </main>
        </div>
      </div>
      <Palette open={palette} onClose={() => setPalette(false)} />
      <QuickNote />
      <PinHost />
      <ConfirmHost />
      <ToastHost />
    </MotionConfig>
  )
}
