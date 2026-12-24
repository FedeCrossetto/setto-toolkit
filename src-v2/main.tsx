import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/opsz.css'
import '../src/styles/fonts.css'
import './styles.css'
import { applyLook } from './lib/look'

applyLook()

// Errores fuera del render: al registro de main (app.log).
const report = (kind: string, e: unknown): void => {
  try { window.api.send('app:renderer-error', { kind, message: e instanceof Error ? e.message : String(e), stack: e instanceof Error ? e.stack : '' }) } catch { /* sin puente */ }
}
window.addEventListener('error', (e) => report('error', e.error ?? e.message))
window.addEventListener('unhandledrejection', (e) => report('unhandledrejection', e.reason))

// La misma página sirve para la ventana principal, el widget (`v2.html#widget`), los textos guardados (`#picker`) y el recorte (`#snip`).
const { hash } = window.location
document.documentElement.classList.toggle('widget', ['#widget', '#picker', '#snip'].includes(hash))
const root = createRoot(document.getElementById('root')!)
void (hash === '#widget' ? import('./widget/Widget').then((m) => m.Widget)
  : hash === '#picker' ? import('./picker/Picker').then((m) => m.Picker)
  : hash === '#snip' ? import('./snip/Snip').then((m) => m.Snip)
  : import('./App').then((m) => m.App))
  .then((View) => root.render(<StrictMode><View /></StrictMode>))
