/**
 * postinstall: el paquete de node-pty trae `spawn-helper` sin permiso de ejecución y en macOS
 * ninguna consola abre ("posix_spawnp failed"). Queda bien también para el instalador, que lo copia de acá.
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const prebuilds = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'node-pty', 'prebuilds')
for (const arch of ['darwin-arm64', 'darwin-x64']) {
  const helper = path.join(prebuilds, arch, 'spawn-helper')
  if (fs.existsSync(helper)) fs.chmodSync(helper, 0o755)
}
