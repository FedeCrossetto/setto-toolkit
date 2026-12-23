/**
 * electron-builder (`build.beforePack`): compila el ayudante de Windows (electron/core/setto-fg.cs)
 * en out/native/setto-fg.exe para que viaje hecho en el instalador, con el csc.exe que trae Windows.
 * Si falla, el armado falla: un instalador sin ayudante no pega desde el widget ni lee archivos copiados.
 */
import { execFileSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

export default async function beforePack(context) {
  if (context.electronPlatformName !== 'win32') return
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
  const out = path.join(root, 'out', 'native', 'setto-fg.exe')
  const csc = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.rmSync(out, { force: true })
  execFileSync(csc, ['/nologo', '/codepage:65001', '/optimize+', '/target:exe', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', `/out:${out}`, path.join(root, 'electron', 'core', 'setto-fg.cs')], { stdio: 'inherit', windowsHide: true })
  if (!fs.existsSync(out)) throw new Error('No se generó setto-fg.exe')
  console.log(`  • ayudante de Windows compilado  ${path.relative(root, out)}`)
}
