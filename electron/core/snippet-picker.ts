import { BrowserWindow, clipboard, globalShortcut, Notification, screen } from 'electron'
import type { IpcMain, NativeImage } from 'electron'
import { execFile } from 'child_process'
import path from 'path'
import { logger } from './logger'
import { rememberTarget, sendPasteKeys } from './win-helper'
import { isPrivateClipboard, writeClipboardSilently } from './clipboard-history'
import { RESTORE_DELAY_MS, restorableText, shouldRestore } from './paste-restore'

/**
 * Textos guardados (snippets) desde cualquier app: un atajo global abre una ventanita
 * flotante con el buscador: `v2.html#picker` (src-v2/picker) o, con la interfaz clásica,
 * `index.html#snippet-picker`. Al elegir uno se copia, la ventanita se oculta (el foco vuelve a la app de antes) y, si
 * el usuario lo permite, se simula Ctrl+V / Cmd+V para pegarlo ahí.
 */

const SHORTCUTS = ['CommandOrControl+Alt+V', 'CommandOrControl+Shift+Alt+V', 'CommandOrControl+Alt+S']
// Tarjetas en fila sobre el escritorio (transparente alrededor); la clásica es un panel.
const CARDS = { width: 1180, height: 480 }
const CLASSIC = { width: 720, height: 500 }
/** Oculta y sin usar este rato → se destruye para liberar su memoria (se recrea en ~0,5 s). */
const IDLE_DESTROY_MS = 5 * 60_000

let picker: BrowserWindow | null = null
let activeShortcut: string | null = null
let idleTimer: ReturnType<typeof setTimeout> | null = null

let page = { file: 'v2.html', hash: 'picker' }
const classic = (): boolean => page.hash !== 'picker'

/** Atajo que quedó activo (null = lo usa otra app). */
export const pickerShortcut = (): string | null => activeShortcut

function createPicker(icon: NativeImage | string): BrowserWindow {
  const win = new BrowserWindow({
    ...(classic() ? CLASSIC : CARDS),
    show: false,
    frame: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // Transparente: la tarjeta redondeada con sombra la dibuja el renderer.
    transparent: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    icon,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      additionalArguments: ['--setto-role=picker'],   // canales del selector (electron/preload.ts)
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  win.setAlwaysOnTop(true, 'pop-up-menu')
  // Cualquier clic afuera la cierra, como un menú.
  win.on('blur', () => { if (!win.isDestroyed()) win.hide() })
  win.on('show', () => { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null } })
  win.on('hide', () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimer = null
      if (!win.isDestroyed() && !win.isVisible()) win.destroy()
    }, IDLE_DESTROY_MS)
  })
  win.on('closed', () => { if (picker === win) picker = null })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev) void win.loadURL(`${dev}/${page.file}#${page.hash}`)
  else void win.loadFile(path.join(__dirname, '../renderer', page.file), { hash: page.hash })
  return win
}

let pickerReady = false

function showPicker(icon: NativeImage | string): void {
  if (!picker || picker.isDestroyed()) {
    pickerReady = false
    picker = createPicker(icon)
    picker.once('ready-to-show', () => { pickerReady = true; reveal() })
    return
  }
  if (pickerReady) reveal()
}

let showTimer: ReturnType<typeof setTimeout> | null = null
function uncover(): void {
  if (showTimer) { clearTimeout(showTimer); showTimer = null }
  if (picker && !picker.isDestroyed()) picker.setOpacity(1)
}

function reveal(): void {
  if (!picker || picker.isDestroyed()) return
  // En la pantalla donde está el mouse: en el centro (la clásica, un poco más arriba, como Spotlight).
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const { x, y, width, height } = display.workArea
  const size = classic() ? CLASSIC : { width: Math.min(CARDS.width, width), height: Math.min(CARDS.height, height) }
  picker.setBounds({ x: Math.round(x + (width - size.width) / 2), y: Math.round(y + (classic() ? height * 0.2 : (height - size.height) / 2)), ...size })
  // Invisible hasta que la página dibuje el primer cuadro: si no, se ve un instante lo de la vez anterior.
  if (!classic()) picker.setOpacity(0)
  picker.show()
  picker.focus()
  picker.webContents.send('snippet-picker:opened')
  if (showTimer) clearTimeout(showTimer)
  showTimer = classic() ? null : setTimeout(uncover, 200)
}

// ── Pegado automático ────────────────────────────────────────────────────────

function run(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 5000 }, (err) => {
      if (err) logger.warn('snippet-picker', `auto-paste (${path.basename(cmd)}) failed`, err.message)
      resolve(!err)
    })
  })
}

const PASTE_KEYS = process.platform === 'darwin' ? 'Cmd+V' : 'Ctrl+V'
const live = new Set<Notification>()

/** No se pudo simular la tecla: el texto ya está en el portapapeles, avisar para pegarlo a mano. */
function notifyManualPaste(admin = false): void {
  try {
    if (!Notification.isSupported()) return
    const n = new Notification({ title: `Copiado — pegalo con ${PASTE_KEYS}`, body: admin ? 'Ese programa está abierto como administrador y Windows no deja que Setto pegue ahí.' : 'No se pudo pegar automáticamente en la app de adelante.', silent: true })
    live.add(n)
    n.on('close', () => live.delete(n))
    n.on('click', () => live.delete(n))
    n.show()
  } catch { /* sin notificaciones */ }
}

/**
 * Simula Ctrl+V (Cmd+V) en la app que tiene el foco. En Windows usa el ayudante
 * que ya está corriendo (rápido) y, si no está disponible, PowerShell SendKeys.
 * Si nada funciona avisa con una notificación. Devuelve si se pudo.
 * `back`: una ventana de Setto tenía el foco; volver antes a la anotada con `rememberTarget`.
 */
export async function simulatePaste(back = false): Promise<boolean> {
  let ok: boolean
  if (process.platform === 'win32') {
    // No usar wscript + .js: CrowdStrike mata Setto.exe con ese patrón (ver sendPasteKeys).
    const r = await sendPasteKeys(back)
    logger.info('snippet-picker', `pegar: ${r}`)
    // Sin la ventana correcta adelante no se manda nada: iría a parar a cualquier lado.
    if (r === 'lost' || r === 'admin') { notifyManualPaste(r === 'admin'); return false }
    ok = r === 'ok'
    if (!ok) {
      ok = await run('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
        "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^v')",
      ])
    }
  } else if (process.platform === 'darwin') {
    // Requiere permiso de Accesibilidad para Setto (Ajustes del sistema → Privacidad).
    ok = await run('osascript', ['-e', 'tell application "System Events" to keystroke "v" using command down'])
  } else {
    ok = await run('xdotool', ['key', '--clearmodifiers', 'ctrl+v'])
  }
  if (!ok) notifyManualPaste()
  return ok
}

/** Texto que había en el portapapeles antes de pegar (null = no restaurar: imagen, privado, vacío). */
export function snapshotClipboardText(): string | null {
  try {
    return restorableText(clipboard.availableFormats(), clipboard.readText(), isPrivateClipboard())
  } catch {
    return null
  }
}

/** Después de pegar `pasted`, devolver el texto previo (si el portapapeles no cambió entretanto). */
export function restoreClipboardLater(prev: string | null, pasted: string): void {
  if (prev === null || prev === pasted) return
  setTimeout(() => {
    try { if (shouldRestore(prev, pasted, clipboard.readText())) writeClipboardSilently(prev) } catch { /* nada */ }
  }, RESTORE_DELAY_MS)
}

/** Copiar `text`, simular el pegado y restaurar lo que había. Si no se pudo pegar, el texto queda copiado. */
export async function pasteKeepingClipboard(text: string, delayMs: number, back = false): Promise<boolean> {
  const prev = snapshotClipboardText()
  clipboard.writeText(text)
  await new Promise((r) => setTimeout(r, delayMs))
  const ok = await simulatePaste(back)
  if (ok) restoreClipboardLater(prev, text)
  return ok
}

export function registerSnippetPicker(ipcMain: IpcMain, icon: NativeImage | string, classicUi: boolean): void {
  if (classicUi) page = { file: 'index.html', hash: 'snippet-picker' }
  for (const accel of SHORTCUTS) {
    try {
      if (globalShortcut.register(accel, () => {
        // El mismo atajo la cierra.
        if (picker && !picker.isDestroyed() && picker.isVisible()) { picker.hide(); return }
        void rememberTarget().then(() => showPicker(icon))
      })) {
        activeShortcut = accel
        logger.info('snippet-picker', `Atajo global: ${accel}`)
        break
      }
      logger.warn('snippet-picker', `No se pudo registrar ${accel} (lo usa otra app)`)
    } catch (err) {
      logger.warn('snippet-picker', 'globalShortcut.register failed', err instanceof Error ? err.message : String(err))
    }
  }

  ipcMain.handle('snippet-picker:shortcut', () => activeShortcut?.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl') ?? null)

  ipcMain.handle('snippet-picker:paste', async (_e, text: unknown, autoPaste: unknown) => {
    if (typeof text !== 'string') throw new Error('Texto inválido')
    if (picker && !picker.isDestroyed()) picker.hide()
    if (autoPaste !== true) {
      clipboard.writeText(text)
      return { ok: true, pasted: false }
    }
    // Esperar a que el SO devuelva el foco a la app anterior; después se restaura lo que había copiado.
    const pasted = await pasteKeepingClipboard(text, 140, true)
    return { ok: true, pasted }
  })

  /** El renderer ya dejó algo en el portapapeles (imagen, texto sensible): ocultar y pegar. */
  ipcMain.handle('snippet-picker:paste-current', async (_e, autoPaste: unknown) => {
    if (picker && !picker.isDestroyed()) picker.hide()
    if (autoPaste === true) {
      await new Promise((r) => setTimeout(r, 140))
      return { ok: true, pasted: await simulatePaste(true) }
    }
    return { ok: true, pasted: false }
  })

  ipcMain.on('snippet-picker:ready', uncover)
  ipcMain.on('snippet-picker:close', () => { if (picker && !picker.isDestroyed()) picker.hide() })
}

export function teardownSnippetPicker(): void {
  if (activeShortcut) globalShortcut.unregister(activeShortcut)
  activeShortcut = null
  if (picker && !picker.isDestroyed()) picker.destroy()
  picker = null
}
