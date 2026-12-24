import { BrowserWindow, desktopCapturer, globalShortcut, screen } from 'electron'
import type { Display, IpcMain, NativeImage } from 'electron'
import os from 'os'
import path from 'path'
import { logger } from './logger'
import { openWindows, rememberTarget, restoreTarget, type OpenWindow } from './win-helper'
import { saveSnip } from '../plugins/captures/handlers'
import { toPixels, topmostAt, windowsUnder, type Box } from './snip-geometry'

/**
 * Recorte de pantalla (Ctrl+Alt+C): una ventana transparente tapa la pantalla donde está el mouse
 * (`v2.html#snip`, src-v2/snip). Arrastrar elige una zona, un clic elige la ventana de abajo. El
 * recorte se copia y se guarda en Capturas; la misma ventana queda un momento como vista previa.
 *
 * Pedir la foto en frío traba el proceso principal cerca de un segundo, mientras prepara la placa de
 * video. Por eso la ventana aparece antes (Windows la deja afuera de la foto: `setContentProtection`)
 * y la página abre un momento una captura de video, que la prepara sin trabar; recién ahí se saca la
 * foto (~0,15 s) y la pantalla queda quieta. Si se suelta antes, el recorte la espera.
 */

const SHORTCUTS = ['CommandOrControl+Alt+C', 'CommandOrControl+Shift+Alt+C', 'CommandOrControl+Alt+X']
const PREVIEW = { width: 304, height: 262 }
const IDLE_DESTROY_MS = 5 * 60_000
/** Si la página no llegó a dibujar, no puede quedar una ventana invisible tapando la pantalla. */
const READY_MS = 5000

interface Shot { photo: Promise<NativeImage>; display: Display; windows: OpenWindow[] }

/** Desde Windows 10 2004 una ventana protegida no sale en la foto; antes salía en negro. */
const HIDDEN_FROM_PHOTO = process.platform === 'win32' && Number(os.release().split('.')[2]) >= 19041

let win: BrowserWindow | null = null
let shot: Shot | null = null
let phase: 'idle' | 'opening' | 'pick' | 'taking' | 'preview' = 'idle'
let activeShortcut: string | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null
let readyTimer: ReturnType<typeof setTimeout> | null = null
/** Saca la foto: lo pide la página con la placa lista (`snip:photo`), o se saca igual si no avisa. */
let startPhoto: (() => void) | null = null
const WARM_MS = 1500
let keysHeld = false

/** Esc y Enter mientras se elige, aunque Windows no nos haya dado el teclado (si no, le llegan al programa de abajo). */
function holdKeys(on: boolean): void {
  if (on === keysHeld) return
  keysHeld = on
  const keys: Array<[string, () => void]> = [['Escape', close], ['Return', () => alive()?.webContents.send('snip:enter')]]
  for (const [key, run] of keys) {
    try { if (on) globalShortcut.register(key, run); else globalShortcut.unregister(key) } catch { /* queda el teclado de la ventana */ }
  }
}

/** Atajo que quedó activo (null = lo usa otra app). */
export const snipShortcut = (): string | null => activeShortcut

function createWindow(icon: NativeImage | string): BrowserWindow {
  const w = new BrowserWindow({
    ...PREVIEW,
    show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, transparent: true, hasShadow: false, enableLargerThanScreen: true, backgroundColor: '#00000000', icon,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      additionalArguments: ['--setto-role=snip'],   // canales del recorte (electron/preload.ts)
      sandbox: true, contextIsolation: true, nodeIntegration: false,
    },
  })
  w.setAlwaysOnTop(true, 'screen-saver')
  // Alt+Tab o cualquier otra cosa que le saque el foco mientras se elige: se cancela.
  w.on('blur', () => { if (phase === 'pick') close() })
  w.on('show', () => { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null } })
  w.on('hide', () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => { idleTimer = null; if (!w.isDestroyed() && !w.isVisible()) w.destroy() }, IDLE_DESTROY_MS)
  })
  w.on('closed', () => { if (win === w) { holdKeys(false); win = null; shot = null; phase = 'idle' } })
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev) void w.loadURL(`${dev}/v2.html#snip`)
  else void w.loadFile(path.join(__dirname, '../renderer/v2.html'), { hash: 'snip' })
  return w
}

const alive = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null)

/** Invisible hasta que la página avise que dibujó (`snip:ready`): si no, parpadea lo de la vez anterior. */
function cover(w: BrowserWindow, bounds: Electron.Rectangle, focus: boolean): void {
  w.setOpacity(0)
  // Dos veces: al pasar a una pantalla con otra escala, la primera queda con el tamaño de la anterior.
  w.setBounds(bounds); w.setBounds(bounds)
  if (focus) { w.show(); w.focus() } else w.showInactive()
  // Al esconderla Windows se olvida: hay que pedirlo cada vez.
  if (HIDDEN_FROM_PHOTO) w.setContentProtection(true)
  if (readyTimer) clearTimeout(readyTimer)
  readyTimer = setTimeout(() => { logger.warn('snip', 'la página no respondió'); close() }, READY_MS)
}

function close(): void {
  if (readyTimer) { clearTimeout(readyTimer); readyTimer = null }
  phase = 'idle'
  shot = null
  startPhoto = null
  holdKeys(false)
  alive()?.hide()
}

async function takePhoto(display: Display): Promise<NativeImage> {
  const size = { width: Math.round(display.size.width * display.scaleFactor), height: Math.round(display.size.height * display.scaleFactor) }
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })
  const image = (sources.find((s) => s.display_id === String(display.id)) ?? sources[0])?.thumbnail
  if (!image || image.isEmpty()) throw new Error('Windows no devolvió la imagen de la pantalla')
  return image
}

/** Ventanas a la vista, con la posición medida desde la esquina de esa pantalla. */
async function windowsOn(display: Display): Promise<OpenWindow[]> {
  return (await openWindows()).map((w) => {
    const r = process.platform === 'win32' ? screen.screenToDipRect(null, { x: w.x, y: w.y, width: w.w, height: w.h }) : { x: w.x, y: w.y, width: w.w, height: w.h }
    return { ...w, x: r.x - display.bounds.x, y: r.y - display.bounds.y, w: r.width, h: r.height }
  })
}

async function open(icon: NativeImage | string): Promise<void> {
  if (phase === 'pick') { close(); return }
  if (phase === 'opening' || phase === 'taking') return
  // La vista previa del recorte anterior no tiene que salir en la foto.
  if (alive()?.isVisible()) { close(); if (!HIDDEN_FROM_PHOTO) await new Promise((r) => setTimeout(r, 60)) }
  phase = 'opening'
  const t0 = Date.now()
  try {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const photo = HIDDEN_FROM_PHOTO
      ? new Promise<void>((r) => { startPhoto = r }).then(() => takePhoto(display))
      : takePhoto(display)
    photo.catch(() => undefined)   // el error se atiende abajo o en snip:take
    const [windows] = await Promise.all([windowsOn(display), rememberTarget()])
    if (!HIDDEN_FROM_PHOTO) await photo
    const mine: Shot = { photo, display, windows }
    shot = mine
    const fresh = !alive()
    win ??= createWindow(icon)
    phase = 'pick'
    holdKeys(true)
    // Sin foco hasta tener la foto: tomarlo cierra los menús abiertos, que quizá son lo que se quiere recortar.
    cover(win, display.bounds, !HIDDEN_FROM_PHOTO)
    if (!fresh) win.webContents.send('snip:open')   // recién creada, la página la pide sola
    await photo
    logger.info('snip', `foto en ${Date.now() - t0} ms`)
    if (shot === mine && phase === 'pick') alive()?.focus()
  } catch (err) {
    logger.warn('snip', 'no se pudo abrir', err instanceof Error ? err.message : String(err))
    close()
  }
}

export function registerSnip(ipcMain: IpcMain, icon: NativeImage | string): void {
  for (const accel of SHORTCUTS) {
    try {
      if (globalShortcut.register(accel, () => { void open(icon) })) {
        activeShortcut = accel
        logger.info('snip', `Atajo global: ${accel}`)
        break
      }
      logger.warn('snip', `No se pudo registrar ${accel} (lo usa otra app)`)
    } catch (err) {
      logger.warn('snip', 'globalShortcut.register failed', err instanceof Error ? err.message : String(err))
    }
  }

  ipcMain.handle('snip:shot', () => (shot && phase === 'pick'
    ? { scale: shot.display.scaleFactor, windows: shot.windows.map(({ x, y, w, h }): Box => ({ x, y, w, h })) }
    : null))

  /** La foto en crudo (BGRA): sin comprimir se ve idéntica y es más rápido que armar un PNG. */
  ipcMain.handle('snip:photo', async () => {
    const mine = shot
    startPhoto?.()
    const image = await mine?.photo
    // Ya se eligió o se canceló: no hace falta mandar 11 MB.
    return image && shot === mine && phase === 'pick' ? { data: image.toBitmap(), ...image.getSize() } : null
  })

  ipcMain.handle('snip:take', async (_e, box: Box) => {
    if (!shot || phase !== 'pick') return null
    const mine = shot
    const { photo, display, windows } = mine
    phase = 'taking'
    const image = await photo
    if (shot !== mine) return null
    const rect = toPixels(box, display.size, image.getSize())
    if (!rect) return null
    const cut = image.crop(rect)
    const from = topmostAt(windows, box.x + box.w / 2, box.y + box.h / 2)
    const entry = saveSnip(cut, from && { app: from.app, title: from.title }, windowsUnder(windows, box).map((w) => w.app))
    shot = null
    // El doble de lo que se ve: nítida con la pantalla escalada.
    const k = Math.min(1, 560 / rect.width, 320 / rect.height)
    const small = k < 1 ? cut.resize({ width: Math.max(1, Math.round(rect.width * k)), quality: 'best' }) : cut
    return { id: entry?.id ?? null, width: rect.width, height: rect.height, thumb: small.toDataURL() }
  })

  ipcMain.handle('snip:preview', async () => {
    const w = alive()
    if (!w || phase !== 'taking') return false
    const { workArea: a } = screen.getDisplayMatching(w.getBounds())
    w.hide()
    // El foco vuelve a donde estaba antes de mostrar la vista previa: Ctrl+V tiene que ir ahí.
    await restoreTarget()
    if (w.isDestroyed() || phase !== 'taking') return false
    phase = 'preview'
    holdKeys(false)
    cover(w, { x: a.x + a.width - PREVIEW.width, y: a.y + a.height - PREVIEW.height, ...PREVIEW }, false)
    return true
  })

  ipcMain.on('snip:ready', () => {
    if (readyTimer) { clearTimeout(readyTimer); readyTimer = null }
    if (phase === 'pick' || phase === 'preview') alive()?.setOpacity(1)
    const start = startPhoto
    if (phase === 'pick' && start) setTimeout(start, WARM_MS)
  })
  ipcMain.on('snip:close', close)
}

export function teardownSnip(): void {
  holdKeys(false)
  if (activeShortcut) globalShortcut.unregister(activeShortcut)
  activeShortcut = null
  if (readyTimer) clearTimeout(readyTimer)
  if (idleTimer) clearTimeout(idleTimer)
  alive()?.destroy()
  win = null
}
