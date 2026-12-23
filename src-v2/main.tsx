import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/opsz.css'
import '../src/styles/fonts.css'
import './styles.css'
import { applyTheme } from './lib/theme'

applyTheme()

// Errores fuera del render: al registro de main (app.log).
const report = (kind: string, e: unknown): void => {
  try { window.api.send('app:renderer-error', { kind, message: e instanceof Error ? e.message : String(e), stack: e instanceof Error ? e.stack : '' }) } catch { /* sin puente */ }
}
window.addEventListener('error', (e) => report('error', e.error ?? e.message))
window.addEventListener('unhandledrejection', (e) => report('unhandledrejection', e.reason))

// La misma página sirve para la ventana principal y para el widget (`v2.html#widget`).
const widget = window.location.hash === '#widget'
document.documentElement.classList.toggle('widget', widget)
const root = createRoot(document.getElementById('root')!)
void (widget ? import('./widget/Widget').then((m) => m.Widget) : import('./App').then((m) => m.App))
  .then((View) => root.render(<StrictMode><View /></StrictMode>))
