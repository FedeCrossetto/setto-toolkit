import { useSyncExternalStore } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal as XTerm, type ITheme } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { cdCommand, cleanPath, forget, isPosixShell, memorable, quotePath, rank, remember, togglePin, type Used } from '../../../src/plugins/terminal/memory'
import { TERMINAL_THEMES } from '../../../src/plugins/terminal/themes'
import { call, errText } from '../../lib/ipc'
import { isDark } from '../../lib/look'
import { confirm } from '../../ui/modal'
import { toast, toastError } from '../../ui/toast'

/**
 * Las consolas viven fuera de React: cada una es un xterm con su propio elemento, que la
 * pantalla sólo muestra. Las que se restauran al abrir no arrancan hasta que se las mira.
 */
export interface Term {
  id: string; sid: string | null; shell: string; cwd: string; name: string
  x: XTerm; fit: FitAddon; el: HTMLDivElement
  state: 'idle' | 'starting' | 'on' | 'ended'
  /** Ya mostró su prompt: la consola avisa carpeta y comandos */
  tracked: boolean
  /** Todavía no escribió nada (los perfiles de PowerShell tardan unos segundos) */
  blank: boolean
  /** Hay un comando corriendo (desde cuándo) */
  busy: boolean; since: number; last: string
  /** Terminó algo largo mientras no se la miraba */
  news: boolean
  queue: { text: string; submit: boolean }[]
}
export interface Shell { label: string; cmd: string }
interface Memory { folders: Used[]; commands: Used[]; learn: boolean; dark: boolean; panel: boolean; shell: string }

const MEMORY = 'setto2:terminal'
const ACTIVE = 'setto2:terminal-active'
const LONG_MS = 10_000
const HOME = /^([a-z]:\\users\\[^\\]+|\/(users|home)\/[^/]+|\/root)$/i
const WIN = window.api.platform === 'win32'

function load(): Memory {
  // Claude tenía su botón en la terminal clásica: acá arranca como un comando fijado más.
  const base: Memory = { folders: [], commands: [{ text: 'claude', n: 0, at: 0, pin: true }], learn: true, dark: false, panel: true, shell: '' }
  try {
    const s = JSON.parse(localStorage.getItem(MEMORY) ?? 'null') as Partial<Memory> | null
    if (s) return { ...base, ...s }
    // La primera vez, las carpetas que ya tiene abiertas en el Editor.
    const e = JSON.parse(localStorage.getItem('setto2:editor') ?? '{}') as { folders?: string[] }
    return { ...base, folders: (e.folders ?? []).map((text) => ({ text: cleanPath(text), n: 1, at: Date.now() })) }
  } catch { return base }
}

export const tm = { list: [] as Term[], active: null as string | null, ready: false, visible: false, shells: [WIN ? { label: 'PowerShell', cmd: 'powershell.exe' } : { label: 'bash', cmd: '/bin/bash' }] as Shell[], scripts: [] as string[] }
export let memory = load()

let version = 0
const subs = new Set<() => void>()
const emit = (): void => { version++; subs.forEach((f) => f()) }
export const useTerminals = (): void => { useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => version) }

export function setMemory(patch: Partial<Memory>): void {
  memory = { ...memory, ...patch }
  try { localStorage.setItem(MEMORY, JSON.stringify(memory)) } catch { /* sin lugar: sigue en memoria */ }
  emit()
}
export const pin = (kind: 'folders' | 'commands', text: string): void => setMemory({ [kind]: togglePin(memory[kind], text, Date.now()) })
export const drop = (kind: 'folders' | 'commands', text: string): void => setMemory({ [kind]: forget(memory[kind], text) })
export const topFolders = (): Used[] => rank(memory.folders, Date.now())
export const topCommands = (cwd: string): Used[] => rank(memory.commands, Date.now(), cwd)

export const current = (): Term | undefined => tm.list.find((t) => t.id === tm.active)
export const baseName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p
export const shellLabel = (cmd: string): string => tm.shells.find((s) => s.cmd.toLowerCase() === cmd.toLowerCase())?.label ?? baseName(cmd).replace(/\.exe$/i, '')
/** Guardada en otro sistema (un respaldo de Windows abierto en Mac, o al revés): acá no existe. */
const foreign = (shell: string): boolean => (WIN ? shell.startsWith('/') : /\.exe$/i.test(shell))
/** La que eligió el usuario o, si no, la primera de este equipo. */
export const defaultShell = (): string => (memory.shell && !foreign(memory.shell) ? memory.shell : tm.shells[0]!.cmd)
const plain = (t: Term): string => t.name || (!t.cwd || HOME.test(t.cwd) ? shellLabel(t.shell) : baseName(t.cwd))
/** El nombre que le puso el usuario, la carpeta o la consola; numerado si se repite. */
export function label(t: Term): string {
  const same = tm.list.filter((x) => plain(x) === plain(t)), i = same.indexOf(t)
  return i > 0 ? `${plain(t)} ${i + 1}` : plain(t)
}

// ── Aspecto ──────────────────────────────────────────────────────────────────

/** Los símbolos de los prompts (oh-my-posh y similares) salen de una fuente Nerd si hay alguna instalada. */
const SYMBOLS = "'Symbols Nerd Font Mono', 'CaskaydiaCove NF', 'CaskaydiaCove Nerd Font', 'JetBrainsMono Nerd Font', 'JetBrainsMono NF', 'MesloLGM Nerd Font', 'MesloLGM NF', 'Hack Nerd Font Mono', 'Hack NF', Consolas, monospace"
export const isNight = (): boolean => isDark() || memory.dark
export const background = (): string => (!isDark() && memory.dark ? '#1e1e1e' : getComputedStyle(document.documentElement).getPropertyValue('--card').trim())
function look(): { theme: ITheme; fontSize: number; fontFamily: string } {
  const css = getComputedStyle(document.documentElement), v = (n: string): string => css.getPropertyValue(n).trim()
  const own = !isDark() && memory.dark
  const bg = background(), ink = own ? '#ededed' : v('--ink')
  return {
    fontSize: parseInt(v('--code-size'), 10) || 13,
    fontFamily: `${v('--code-font') || "'JetBrains Mono'"}, ${SYMBOLS}`,
    theme: {
      ...TERMINAL_THEMES[isNight() ? 'dark' : 'light']!.theme,
      background: bg, foreground: ink, cursor: ink, cursorAccent: bg,
      selectionBackground: `${isNight() ? '#bfaef0' : '#5a4494'}44`,
      scrollbarSliderBackground: `${ink}22`, scrollbarSliderHoverBackground: `${ink}44`, scrollbarSliderActiveBackground: `${ink}55`,
    },
  }
}
export function restyle(): void {
  const l = look()
  for (const t of tm.list) Object.assign(t.x.options, l)
  refit()
}
export function refit(): void {
  const t = current()
  if (!t || !t.el.isConnected || !t.el.offsetWidth || !t.el.offsetHeight) return
  t.fit.fit()
}

// ── Portapapeles ─────────────────────────────────────────────────────────────

function copy(t: Term): void {
  navigator.clipboard.writeText(t.x.getSelection()).then(() => toast('Copiado'), toastError)
  t.x.clearSelection()
}
export async function paste(t: Term, text: string): Promise<void> {
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/).length
  // Sin «pegado entre marcas», cada renglón se ejecuta apenas llega.
  if (lines > 1 && !t.x.modes.bracketedPasteMode && !await confirm({ title: `¿Pegar ${lines} renglones?`, message: 'La consola los va a ejecutar uno atrás del otro apenas los pegues.', confirmLabel: 'Pegar' })) return
  t.x.paste(text)
  focusTerm()
}
const pasteClip = (t: Term): void => { navigator.clipboard.readText().then((s) => (s ? paste(t, s) : undefined)).catch(toastError) }

/** Atajos de la app: la consola no los usa y los deja pasar. */
function passes(e: KeyboardEvent): boolean {
  const k = e.key.toLowerCase()
  if (e.key === 'F2') return true
  if (!e.ctrlKey || e.altKey) return false
  if (e.key === 'Tab') return true
  if (e.shiftKey) return ['w', 'e', '+', '_'].includes(k)
  return /^[0-9]$/.test(k) || ['k', ',', '+', '-', '=', 't', 'f', 'p'].includes(k)
}

// ── Crear, arrancar y cerrar ─────────────────────────────────────────────────

let seq = 0
const bySid = new Map<string, Term>()
/** Salida que llega antes de saber de quién es */
const early = new Map<string, string>()

function make(shell: string, cwd: string, name = ''): Term {
  const x = new XTerm({ ...look(), cursorStyle: 'bar', cursorBlink: true, scrollback: 5000, minimumContrastRatio: 4.5, lineHeight: 1.15 })
  const fit = new FitAddon()
  x.loadAddon(fit)
  x.loadAddon(new WebLinksAddon())
  const el = document.createElement('div')
  el.className = 'absolute inset-0 pl-3 pr-1 py-2'
  const t: Term = { id: `t${++seq}`, sid: null, shell, cwd, name, x, fit, el, state: 'idle', tracked: false, blank: true, busy: false, since: 0, last: '', news: false, queue: [] }

  x.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true
    const k = e.key.toLowerCase()
    if (e.ctrlKey && !e.altKey && k === 'c' && (e.shiftKey || x.hasSelection())) { e.preventDefault(); if (x.hasSelection()) copy(t); return false }
    if (e.ctrlKey && !e.altKey && k === 'v') { e.preventDefault(); pasteClip(t); return false }
    return !passes(e)
  })
  // Botón derecho como en Windows Terminal: con texto elegido lo copia, si no pega.
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (x.hasSelection()) copy(t); else pasteClip(t); x.focus() })
  x.onData((data) => {
    if (t.state === 'ended') { if (data === '\r') void run(t); return }
    if (!t.sid) return
    if (data.includes('\r') && t.tracked && !t.busy) { t.busy = true; t.since = Date.now(); t.last = ''; emit() }
    window.api.send('terminal:input', { sessionId: t.sid, data })
  })
  x.onResize(({ cols, rows }) => { if (t.sid) window.api.send('terminal:resize', { sessionId: t.sid, cols, rows }) })
  x.parser.registerOscHandler(633, (d) => { if (!d.startsWith('E;')) return false; onCommand(t, d.slice(2)); return true })
  x.parser.registerOscHandler(9, (d) => { if (!d.startsWith('9;')) return false; onPrompt(t, d.slice(2).replace(/^"|"$/g, '')); return true })
  return t
}

function onCommand(t: Term, cmd: string): void {
  t.last = cmd.trim()
  if (memory.learn && memorable(t.last)) setMemory({ commands: remember(memory.commands, t.last, Date.now(), t.cwd) })
}

function onPrompt(t: Term, dir: string): void {
  const first = !t.tracked
  if (t.busy && Date.now() - t.since > LONG_MS && !(tm.visible && tm.active === t.id && document.hasFocus())) {
    t.news = tm.active !== t.id || !tm.visible
    if (t.news) toast(`Terminó ${t.last ? `«${t.last.slice(0, 40)}»` : 'un comando'} en ${label(t)}`, 'ok', { ms: 6000 })
  }
  t.tracked = true; t.busy = false
  if (WIN ? /^([a-z]:|\\\\)/i.test(dir.replace(/\//g, '\\')) : dir.startsWith('/')) {
    const cwd = cleanPath(dir)
    if (cwd !== t.cwd) {
      t.cwd = cwd
      if (!HOME.test(cwd)) setMemory({ folders: remember(memory.folders, cwd, Date.now()) })
      persist(); void loadScripts()
    }
  }
  emit()
  if (first && t.queue.length) setTimeout(() => flush(t), 60)
}

async function run(t: Term): Promise<void> {
  t.state = 'starting'; t.tracked = false; t.busy = false; t.blank = !t.x.buffer.active.length || t.x.buffer.active.baseY + t.x.buffer.active.cursorY === 0
  emit()
  try {
    const r = await call<{ ok: boolean; sessionId?: string; cwd?: string; build?: number; error?: string }>('terminal:create', { shell: t.shell, cwd: t.cwd || undefined, cols: t.x.cols, rows: t.x.rows, track: true })
    if (!r.ok || !r.sessionId) throw new Error(r.error ?? 'No se pudo abrir la consola')
    // Se cerró la pestaña mientras arrancaba.
    if (!tm.list.includes(t)) { await call('terminal:kill', r.sessionId); return }
    if (r.build) t.x.options.windowsPty = { backend: 'conpty', buildNumber: r.build }
    if (t.cwd && r.cwd && cleanPath(r.cwd) !== t.cwd) toast(`La carpeta ${t.cwd} no está: la consola abrió en ${r.cwd}`, 'info', { ms: 5000 })
    t.cwd = cleanPath(r.cwd ?? t.cwd)
    t.sid = r.sessionId; t.state = 'on'
    bySid.set(r.sessionId, t)
    const text = early.get(r.sessionId)
    if (text) { early.delete(r.sessionId); output(t, text) }
    // Una consola sin seguimiento no avisa cuándo está lista.
    setTimeout(() => { if (!t.tracked) flush(t) }, 6000)
    persist(); void loadScripts()
  } catch (e) {
    t.state = 'ended'
    t.x.writeln(`\x1b[31m${errText(e)}\x1b[0m\r\n\x1b[2mEnter para probar de nuevo.\x1b[0m`)
  }
  emit()
}

/** Deja de decir «Abriendo…» con lo primero que se vea (los títulos y colores no cuentan). */
function output(t: Term, chunk: string): void {
  t.x.write(chunk)
  // eslint-disable-next-line no-control-regex
  if (t.blank && chunk.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b\[[\x20-\x3f]*[\x40-\x7e]/g, '').trim()) { t.blank = false; emit() }
}

function onExit(sid: string, code: number | null): void {
  const t = bySid.get(sid)
  early.delete(sid)
  if (!t) return
  bySid.delete(sid)
  t.sid = null; t.busy = false; t.tracked = false; t.state = 'ended'
  // `exit` cierra la pestaña; si se cayó, queda a la vista qué pasó.
  if (!code) { remove(t); return }
  t.x.writeln(`\r\n\x1b[2mLa consola se cerró (código ${code}). Enter la vuelve a abrir.\x1b[0m`)
  emit()
}

export function open(o: { cwd?: string; shell?: string; text?: string; submit?: boolean } = {}): Term {
  const cur = current()
  const t = make(o.shell ?? defaultShell(), cleanPath(o.cwd ?? cur?.cwd ?? ''))
  if (o.text) t.queue.push({ text: o.text, submit: o.submit !== false })
  tm.list.splice(cur ? tm.list.indexOf(cur) + 1 : tm.list.length, 0, t)
  if (o.cwd && !HOME.test(t.cwd)) setMemory({ folders: remember(memory.folders, t.cwd, Date.now()) })
  activate(t.id)
  return t
}

export function activate(id: string): void {
  tm.active = id
  const t = current()
  if (t) t.news = false
  localStorage.setItem(ACTIVE, String(tm.list.findIndex((x) => x.id === id)))
  emit(); persist(); void loadScripts()
}

/** La pantalla ya puso la consola en su lugar: medirla y, si hace falta, arrancarla. */
export function mounted(t: Term): void {
  if (!t.x.element) t.x.open(t.el)
  refit()
  if (t.state === 'idle') void run(t)
}

export async function close(t: Term): Promise<void> {
  if (t.busy && !await confirm({ title: `¿Cerrar ${label(t)}?`, message: 'Hay algo corriendo en esta consola y se va a cortar.', confirmLabel: 'Cerrar', danger: true })) return
  if (t.sid) { bySid.delete(t.sid); call('terminal:kill', t.sid).catch(() => undefined) }
  remove(t)
}
export async function closeOthers(keep: Term): Promise<void> {
  const rest = tm.list.filter((t) => t !== keep), busy = rest.filter((t) => t.busy).length
  if (busy && !await confirm({ title: `¿Cerrar ${rest.length === 1 ? 'la otra' : `las otras ${rest.length}`}?`, message: busy === 1 ? 'En una hay algo corriendo y se va a cortar.' : `En ${busy} hay algo corriendo y se va a cortar.`, confirmLabel: 'Cerrar', danger: true })) return
  for (const t of rest) { t.busy = false; await close(t) }
}
function remove(t: Term): void {
  const i = tm.list.indexOf(t)
  if (i < 0) return
  tm.list.splice(i, 1)
  t.el.remove(); t.x.dispose()
  const next = tm.active === t.id ? tm.list[Math.min(i, tm.list.length - 1)] : undefined
  if (next) activate(next.id)
  else { if (tm.active === t.id) { tm.active = null; tm.scripts = [] } emit(); persist() }
}

export function moveTab(id: string, target: string): void {
  const from = tm.list.findIndex((t) => t.id === id), to = tm.list.findIndex((t) => t.id === target)
  if (from < 0 || to < 0 || from === to) return
  tm.list.splice(to, 0, ...tm.list.splice(from, 1))
  emit(); persist()
}
export function rename(t: Term, name: string): void { t.name = name.trim(); emit(); persist() }

// ── Escribir comandos ────────────────────────────────────────────────────────

function write(t: Term, text: string, submit: boolean): void {
  if (!t.sid) return
  // Borra lo que haya a medio escribir (Fin y Ctrl+Inicio; en bash y zsh, Ctrl+U).
  const clear = isPosixShell(t.shell) ? '\x05\x15' : '\x1b[F\x1b[1;5H'
  if (submit) { t.busy = t.tracked; t.since = Date.now(); t.last = '' }
  window.api.send('terminal:input', { sessionId: t.sid, data: clear + text + (submit ? '\r' : '') })
  t.x.scrollToBottom()
  emit()
}
function flush(t: Term): void { for (const q of t.queue.splice(0)) write(t, q.text, q.submit) }

/** Corre (o deja escrito) un comando en la consola a la vista. Si está ocupada, en una nueva de la misma carpeta. */
export function send(text: string, submit: boolean): void {
  const t = current()
  if (!t || t.state === 'ended' || t.busy) { open({ cwd: t?.cwd, shell: t?.shell, text, submit }); return }
  if (t.state === 'on' && t.tracked) write(t, text, submit); else t.queue.push({ text, submit })
  focusTerm()
}
export const goTo = (dir: string): void => { const t = current(); if (!t || t.busy || t.state === 'ended') open({ cwd: dir }); else send(cdCommand(t.shell, dir), true) }
export const insertPaths = (t: Term, paths: string[]): void => { t.x.paste(paths.map(quotePath).join(' ')); t.x.focus() }
let waiting: ReturnType<typeof setTimeout> | undefined
/** Al cerrarse, un diálogo devuelve el foco adonde estaba: se espera a que termine para que quede en la consola. */
export function focusTerm(): void {
  clearTimeout(waiting)
  if (document.querySelector('[role=dialog]')) { waiting = setTimeout(focusTerm, 60); return }
  if (tm.visible) current()?.x.focus()
}
export const setVisible = (v: boolean): void => { tm.visible = v; const t = current(); if (v && t?.news) { t.news = false; emit() } }
export const isFree = (): boolean => { const t = current(); return !!t && !t.busy && t.state === 'on' }

async function loadScripts(): Promise<void> {
  const cwd = current()?.cwd
  const list = cwd ? await call<string[]>('terminal:scripts', cwd).catch(() => []) : []
  if (current()?.cwd !== cwd || list.join() === tm.scripts.join()) return
  tm.scripts = list
  emit()
}

// ── Pestañas entre un arranque y otro ────────────────────────────────────────

let saving: ReturnType<typeof setTimeout> | undefined
function persist(): void {
  if (!tm.ready) return
  clearTimeout(saving)
  saving = setTimeout(() => { call('terminal:startup-set', tm.list.map((t) => ({ shell: t.shell, cwd: t.cwd, ...(t.name && { name: t.name }) }))).catch(() => undefined) }, 300)
}

let started: Promise<void> | null = null
export function start(): Promise<void> {
  return started ??= (async () => {
    window.api.on('terminal:data', (p) => {
      const { sessionId, chunk } = p as { sessionId: string; chunk: string }
      const t = bySid.get(sessionId)
      if (t) output(t, chunk); else early.set(sessionId, ((early.get(sessionId) ?? '') + chunk).slice(-100_000))
    })
    window.api.on('terminal:exit', (p) => { const { sessionId, exitCode } = p as { sessionId: string; exitCode: number | null }; setTimeout(() => onExit(sessionId, exitCode), 30) })
    const [shells, saved] = await Promise.all([call<Shell[]>('terminal:shells').catch(() => tm.shells), call<{ shell: string; name?: string; cwd?: string }[]>('terminal:startup-get').catch(() => [])])
    tm.shells = shells
    const at = Number(localStorage.getItem(ACTIVE)) || 0
    const back = saved.slice(0, 20).map((s) => (s.shell && !foreign(s.shell) ? make(s.shell, cleanPath(s.cwd ?? ''), s.name) : make(defaultShell(), '', s.name)))
    tm.list = [...back, ...tm.list]
    tm.ready = true
    if (!tm.active && !tm.list.length) open()
    else if (!tm.active) activate((back[at] ?? back[0]!).id)
    emit()
  })()
}
