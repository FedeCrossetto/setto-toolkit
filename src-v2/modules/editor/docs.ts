import { useSyncExternalStore } from 'react'
import { EditorState, Text, Transaction, type StateEffect, type TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { EolKind, FileChangedEvent, FileEncoding, ReadFileResponse, WriteFileResponse } from '../../../src/plugins/file-editor/types'
import { setDirty } from '../../lib/dirty'
import { call, errText } from '../../lib/ipc'
import { confirm } from '../../ui/modal'
import { toast } from '../../ui/toast'
import { detect, type LangId } from './languages'
import { createState, langExt, parts, wrapExt } from './setup'

/**
 * Archivos abiertos. El texto vive en el `EditorState` de cada uno (con su deshacer) y no
 * en React: escribir en un archivo grande no copia todo el contenido en cada tecla.
 */
export interface Doc {
  id: string
  path: string | null
  name: string
  lang: LangId
  wrap: boolean
  encoding: FileEncoding
  eol: EolKind
  state: EditorState
  /** Texto que hay en el disco (o el inicial, si nunca se guardó). */
  saved: Text
  dirty: boolean
  /** Cambió la codificación o el fin de línea: hay que guardar aunque el texto sea el mismo. */
  meta: boolean
  readOnly: '' | 'binary' | 'huge' | 'version'
  /** Versión del disco que llegó mientras había cambios sin guardar. */
  conflict: { text: string; r: ReadFileResponse } | null
  gone: boolean
  saving: Promise<boolean> | null
  view: EditorView | null
  scroll: StateEffect<unknown> | null
}
/** Comparación: ocupa una pestaña y usa dos archivos abiertos. */
export interface Compare { id: string; a: string; b: string }

const KEY = 'setto2:editor'
const CLASSIC_KEY = 'file-editor:session'
const HUGE = 40 * 1024 * 1024
const AUTOSAVE_MS = 1500
const PERSIST_MS = 700
const DEFAULT_EOL: EolKind = window.api.platform === 'win32' ? 'crlf' : 'lf'

interface Saved { path: string | null; name: string; text?: string; disk?: string; mtime?: number; encoding?: FileEncoding; eol?: EolKind; lang?: LangId; wrap?: boolean }
interface Session { docs: Saved[]; active: number; folders: string[]; autosave: boolean; wrap: boolean }

export const ed = {
  docs: new Map<string, Doc>(),
  compares: new Map<string, Compare>(),
  /** Orden de las pestañas: ids de archivos y de comparaciones. */
  tabs: [] as string[],
  active: null as string | null,
  /** Últimas usadas primero (Ctrl+Tab). */
  recent: [] as string[],
  closed: [] as string[],
  folders: [] as string[],
  /** Archivo abierto al que se le está cambiando el nombre, y dónde se escribe. */
  renaming: null as { id: string; where: 'tab' | 'open' } | null,
  /** Ruta que el árbol tiene que mostrar. */
  reveal: null as string | null,
  autosave: true,
  wrap: false,
  ready: false,
}
let version = 0
let queued = false
const subs = new Set<() => void>()
/** Avisa a la pantalla, una sola vez aunque cambien varias cosas juntas. */
export function emit(): void {
  if (queued) return
  queued = true
  queueMicrotask(() => { queued = false; version++; subs.forEach((f) => f()) })
}
export const useEditor = (): number => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => version)

let seq = 0
const newId = (): string => `d${++seq}`
export const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p
export const dirName = (p: string): string => p.replace(/[\\/][^\\/]+$/, '')
export const samePath = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
export const activeDoc = (): Doc | undefined => ed.docs.get(ed.active ?? '')
export const tabName = (id: string): string => { const c = ed.compares.get(id); return c ? `${ed.docs.get(c.a)?.name} ↔ ${ed.docs.get(c.b)?.name}` : ed.docs.get(id)?.name ?? '' }
const textOf = (s: string): Text => Text.of(s.split(/\r\n?|\n/))

// ── Texto ────────────────────────────────────────────────────────────────────

const timers = new Map<string, ReturnType<typeof setTimeout>>()
function touched(d: Doc): void {
  d.dirty = d.meta || d.state.doc.length !== d.saved.length || !d.state.doc.eq(d.saved)
  persistSoon()
  clearTimeout(timers.get(d.id))
  if (ed.autosave && d.dirty && d.path && !d.conflict && !d.gone && !d.readOnly) timers.set(d.id, setTimeout(() => void save(d, { auto: true }), AUTOSAVE_MS))
  emit()
}
/** Cambia el archivo esté o no en pantalla. */
export function apply(d: Doc, spec: TransactionSpec): void {
  if (d.view) { d.view.dispatch(spec); return }
  const tr = d.state.update(spec)
  d.state = tr.state
  if (tr.docChanged) touched(d); else emit()
}
/** Pone el texto nuevo tocando sólo lo que cambió: el cursor y la vista quedan donde estaban. */
export function replaceText(d: Doc, text: string, undo = false): void {
  const next = text.replace(/\r\n?/g, '\n'), old = d.state.doc.toString()
  let a = 0
  while (a < old.length && a < next.length && old.charCodeAt(a) === next.charCodeAt(a)) a++
  let z = 0
  while (z < old.length - a && z < next.length - a && old.charCodeAt(old.length - 1 - z) === next.charCodeAt(next.length - 1 - z)) z++
  if (a === old.length && a === next.length) return
  const s = d.view?.scrollDOM
  const atEnd = !!s && s.scrollHeight > s.clientHeight && s.scrollHeight - s.scrollTop - s.clientHeight < 30
  apply(d, { changes: { from: a, to: old.length - z, insert: next.slice(a, next.length - z) }, annotations: Transaction.addToHistory.of(undo) })
  // Un log que crece: si estabas mirando el final, seguís mirando el final.
  if (atEnd) d.view?.dispatch({ effects: EditorView.scrollIntoView(d.state.doc.length, { y: 'end' }) })
}

function add(o: { path: string | null; name: string; text: string; encoding?: FileEncoding; eol?: EolKind; readOnly?: Doc['readOnly']; lang?: LangId; wrap?: boolean }): Doc {
  const id = newId()
  const language = o.lang ?? detect(o.name, o.text.slice(0, 200))
  const wrap = o.wrap ?? ed.wrap
  const state = createState(o.text, {
    lang: language, wrap, readOnly: !!o.readOnly,
    onUpdate: (u) => { const d = ed.docs.get(id); if (!d) return; d.state = u.state; if (u.docChanged) touched(d); else if (u.selectionSet) emit() },
  })
  const d: Doc = {
    id, path: o.path, name: o.name, lang: language, wrap, encoding: o.encoding ?? 'utf8', eol: o.eol ?? DEFAULT_EOL, state, saved: state.doc,
    dirty: false, meta: false, readOnly: o.readOnly ?? '', conflict: null, gone: false, saving: null, view: null, scroll: null,
  }
  ed.docs.set(id, d)
  if (o.path) call('editor:watch-start', o.path).catch(() => undefined)
  return d
}

async function read(path: string): Promise<ReadFileResponse> {
  const r = await call<ReadFileResponse>('editor:read-file', { path })
  // El motor corta los archivos de más de 2 MB: se piden enteros salvo que sean enormes.
  return r.truncated && r.size <= HUGE ? call<ReadFileResponse>('editor:read-file', { path, tailLinesCount: -1 }) : r
}

// ── Pestañas ─────────────────────────────────────────────────────────────────

export function activate(id: string): void {
  if (!ed.tabs.includes(id)) return
  ed.active = id
  ed.recent = [id, ...ed.recent.filter((x) => x !== id)]
  persistSoon(); emit()
}
/** Muestra una pestaña sin contarla como usada (mientras se mantiene Ctrl+Tab). */
export function peek(id: string): void { ed.active = id; emit() }
function insertTab(id: string): void {
  const i = ed.active ? ed.tabs.indexOf(ed.active) : -1
  ed.tabs.splice(i < 0 ? ed.tabs.length : i + 1, 0, id)
}
const loading = new Map<string, Promise<Doc | null>>()
/** Abre un archivo (o va a su pestaña). `line` lleva el cursor a esa línea. */
export async function openPath(path: string, o: { line?: number; quiet?: boolean; stay?: boolean } = {}): Promise<Doc | null> {
  await start()
  const k = path.toLowerCase()
  let d = [...ed.docs.values()].find((x) => x.path && samePath(x.path, path)) ?? null
  if (!d) {
    const p = loading.get(k) ?? read(path).then((r) => {
      const n = add({ path, name: baseName(path), text: r.content, encoding: r.encoding, eol: r.eol, readOnly: r.encodingWarning ? 'binary' : r.truncated ? 'huge' : '' })
      insertTab(n.id)
      return n
    }, (e: unknown) => { if (!o.quiet) toast(`No se pudo abrir ${baseName(path)}: ${errText(e)}`, 'error'); return null }).finally(() => loading.delete(k))
    loading.set(k, p)
    d = await p
  }
  if (!d) return null
  if (o.line) {
    const l = d.state.doc.line(Math.max(1, Math.min(o.line, d.state.doc.lines)))
    d.scroll = null
    apply(d, { selection: { anchor: l.from, head: l.to }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) })
    // Sin pantalla todavía: se aplica al mostrarlo.
    if (!d.view) d.scroll = EditorView.scrollIntoView(l.from, { y: 'center' })
  }
  if (!o.stay) activate(d.id)
  return d
}
export function newDoc(text = '', name?: string): Doc {
  const used = new Set([...ed.docs.values()].map((d) => d.name))
  let n = 1
  while (used.has(`Sin título ${n}`)) n++
  const d = add({ path: null, name: name ?? `Sin título ${n}`, text })
  if (text) { d.saved = Text.empty; d.dirty = true }
  insertTab(d.id); activate(d.id)
  return d
}
export async function openDialog(stay = false): Promise<Doc[]> {
  const out: Doc[] = []
  for (const p of await call<string[]>('editor:open-dialog')) { const d = await openPath(p, { stay }); if (d) out.push(d) }
  return out
}

/** Lo pone la pantalla: pregunta qué hacer con los cambios sin guardar. */
export const ask = { close: (_d: Doc): Promise<'save' | 'discard' | 'cancel'> => Promise.resolve('cancel') }

function drop(id: string): void {
  const i = ed.tabs.indexOf(id)
  ed.tabs = ed.tabs.filter((x) => x !== id)
  ed.recent = ed.recent.filter((x) => x !== id)
  if (ed.active === id) { ed.active = null; const next = ed.recent[0] ?? ed.tabs[Math.min(i, ed.tabs.length - 1)]; if (next) activate(next) }
  persistSoon(); emit()
}
function discardDoc(d: Doc): void {
  clearTimeout(timers.get(d.id)); timers.delete(d.id)
  ed.docs.delete(d.id)
  if (d.path) call('editor:watch-stop', d.path).catch(() => undefined)
}
export async function closeTab(id: string): Promise<boolean> {
  const c = ed.compares.get(id)
  if (c) {
    ed.compares.delete(id)
    drop(id)
    // Las versiones viejas sólo existen para comparar.
    for (const x of [c.a, c.b]) { const d = ed.docs.get(x); if (d?.readOnly === 'version' && ![...ed.compares.values()].some((o) => o.a === x || o.b === x)) discardDoc(d) }
    return true
  }
  const d = ed.docs.get(id)
  if (!d) return true
  if (d.saving) await d.saving
  if (d.dirty && (d.path || d.state.doc.length)) {
    activate(id)
    const r = await ask.close(d)
    if (r === 'cancel' || (r === 'save' && !await save(d))) return false
  }
  for (const x of [...ed.compares.values()]) if (x.a === id || x.b === id) await closeTab(x.id)
  if (d.path) ed.closed = [d.path, ...ed.closed.filter((p) => p !== d.path)].slice(0, 20)
  discardDoc(d); drop(id)
  return true
}
export async function closeMany(ids: string[]): Promise<void> { for (const id of ids) if (!await closeTab(id)) return }
export function reopen(): void { const p = ed.closed.shift(); if (p) void openPath(p) }
export function moveTab(id: string, before: string): void {
  if (id === before) return
  const from = ed.tabs.indexOf(id), to = ed.tabs.indexOf(before)
  if (from < 0 || to < 0) return
  ed.tabs.splice(to, 0, ed.tabs.splice(from, 1)[0]!)
  persistSoon(); emit()
}

// ── Guardar ──────────────────────────────────────────────────────────────────

let lastError = ''
export async function save(d: Doc, o: { as?: boolean; auto?: boolean } = {}): Promise<boolean> {
  if (d.saving) await d.saving
  if (!ed.docs.has(d.id)) return false
  if (d.readOnly && !o.as) { if (!o.auto) toast('Este archivo está abierto sólo para leer', 'info'); return false }
  if (o.auto && (!d.dirty || !d.path || d.conflict || d.gone)) return false
  let path = d.path
  if (!path || o.as) {
    path = await call<string | null>('editor:save-dialog', d.path ?? (/\.\w+$/.test(d.name) ? d.name : `${d.name}.txt`))
    if (!path) return false
    const other = [...ed.docs.values()].find((x) => x !== d && x.path && samePath(x.path, path!))
    if (other) { toast(`${other.name} ya está abierto en otra pestaña`, 'error'); return false }
  } else if (d.conflict && !await confirm({ title: `¿Pisar ${d.name}?`, message: 'El archivo cambió en el disco después de que lo abriste. Si guardás, esos cambios se pierden.', confirmLabel: 'Pisar', danger: true })) return false
  clearTimeout(timers.get(d.id))
  const target = path, doc = d.state.doc, { encoding, eol } = d
  const run = call<WriteFileResponse>('editor:write-file', target, doc.toString(), { encoding, eol, autosave: !!o.auto }).then(() => {
    lastError = ''
    if (d.path !== target) {
      if (d.path) call('editor:watch-stop', d.path).catch(() => undefined)
      d.path = target; d.name = baseName(target)
      setLang(d, detect(d.name, doc.sliceString(0, 200)))
    }
    call('editor:watch-start', target).catch(() => undefined)
    Object.assign(d, { saved: doc, conflict: null, gone: false, meta: d.encoding !== encoding || d.eol !== eol })
    touched(d)
    return true
  }, (e: unknown) => {
    // El guardado automático reintenta con cada cambio: el mismo error se avisa una vez.
    const m = `No se pudo guardar ${d.name}: ${errText(e)}`
    if (!o.auto || m !== lastError) toast(m, 'error')
    lastError = m
    return false
  })
  d.saving = run
  try { return await run } finally { d.saving = null; emit() }
}
export async function saveAll(): Promise<void> {
  const list = [...ed.docs.values()].filter((d) => d.dirty)
  let n = 0
  for (const d of list) if (await save(d)) n++
  if (n) toast(n === 1 ? 'Archivo guardado' : `${n} archivos guardados`)
}
export function setLang(d: Doc, id: LangId): void { d.lang = id; apply(d, { effects: parts.lang.reconfigure(langExt(id)) }); persistSoon() }
export function setWrap(d: Doc, on: boolean): void { d.wrap = ed.wrap = on; apply(d, { effects: parts.wrap.reconfigure(wrapExt(on)) }); persistSoon() }
export function setMeta(d: Doc, m: { encoding?: FileEncoding; eol?: EolKind }): void { Object.assign(d, m); d.meta = true; touched(d) }
export function setAutosave(on: boolean): void { ed.autosave = on; ed.docs.forEach(touched); persistSoon(); emit() }

// ── Cambios por fuera ────────────────────────────────────────────────────────

function takeDisk(d: Doc, r: ReadFileResponse): void {
  Object.assign(d, { encoding: r.encoding, eol: r.eol, conflict: null, gone: false, meta: false })
  replaceText(d, r.content)
  d.saved = d.state.doc
  touched(d)
}
/** Se queda con lo escrito acá; el próximo guardado pisa el disco. */
export function keepMine(d: Doc): void {
  if (d.conflict) d.saved = textOf(d.conflict.text)
  d.conflict = null
  touched(d)
}
async function onDisk(e: FileChangedEvent): Promise<void> {
  const d = [...ed.docs.values()].find((x) => x.path && samePath(x.path, e.path))
  if (!d?.path) return
  if (d.saving) await d.saving
  if (e.kind === 'deleted') {
    // Muchos programas guardan borrando y creando de nuevo: esperar antes de darlo por borrado.
    await new Promise((r) => setTimeout(r, 600))
    const there = (await call<Record<string, boolean>>('editor:exists', [d.path]))[d.path]
    if (!there) { d.gone = true; emit(); return }
    call('editor:watch-start', d.path).catch(() => undefined)
  }
  const r = await read(d.path)
  d.gone = false
  const disk = textOf(r.content)
  if (disk.eq(d.saved)) { if (!d.meta) { d.encoding = r.encoding; d.eol = r.eol } emit(); return }
  if (!d.dirty || disk.eq(d.state.doc)) takeDisk(d, r)
  else { d.conflict = { text: r.content, r }; clearTimeout(timers.get(d.id)); emit() }
}
export const takeTheirs = (d: Doc): void => { if (d.conflict) takeDisk(d, d.conflict.r) }

// ── Comparar ─────────────────────────────────────────────────────────────────

export function compare(a: string, b: string): void {
  if (a === b) return
  const same = [...ed.compares.values()].find((c) => c.a === a && c.b === b)
  if (same) { activate(same.id); return }
  const id = newId()
  ed.compares.set(id, { id, a, b })
  insertTab(id); activate(id)
}
/** Compara contra un texto que no es un archivo (versión anterior, git, disco), sólo para leer. */
export function compareWith(d: Doc, label: string, text: string): void {
  const v = add({ path: null, name: label, text, lang: d.lang, readOnly: 'version' })
  compare(v.id, d.id)
}
export function setSide(c: Compare, side: 'a' | 'b', id: string): void {
  const other = side === 'a' ? 'b' : 'a'
  // Elegir el que ya está del otro lado: se dan vuelta.
  if (c[other] === id) c[other] = c[side]
  c[side] = id
  emit()
}
/** El otro archivo que más probablemente se quiera comparar: el último usado. */
export const previousDoc = (id: string): Doc | undefined => { const p = ed.recent.find((x) => x !== id && ed.docs.has(x)); return p ? ed.docs.get(p) : undefined }

export function startRename(id: string | null, where: 'tab' | 'open' = 'tab'): void { ed.renaming = id ? { id, where } : null; emit() }
export function reveal(path: string | null): void { ed.reveal = path; emit() }
export const inFolders = (p: string): boolean => ed.folders.some((f) => p.toLowerCase().startsWith(f.toLowerCase().replace(/\\?$/, '\\')))

/** Cambia el nombre en el disco; si nunca se guardó, sólo el de la pestaña. */
export async function renameDoc(d: Doc, name: string): Promise<void> {
  if (d.path) {
    clearTimeout(timers.get(d.id))
    if (d.saving) await d.saving
    const from = d.path, to = from.slice(0, from.length - baseName(from).length) + name
    await call('editor:rename', from, to)
    moved(from, to)
    window.dispatchEvent(new Event('setto:files'))
  } else { follow(d, name); persistSoon() }
  touched(d)
}
/** Nombre nuevo; si cambió la extensión, también el lenguaje. */
function follow(d: Doc, name: string): void {
  const ext = (n: string): string => n.split('.').pop()!.toLowerCase(), other = ext(name) !== ext(d.name)
  d.name = name
  const id = other ? detect(name, d.state.doc.sliceString(0, 200)) : d.lang
  if (id !== d.lang) setLang(d, id)
}

/** Renombrar o mover un archivo abierto: la pestaña sigue al archivo. */
export function moved(from: string, to: string): void {
  for (const d of ed.docs.values()) {
    if (!d.path || !(samePath(d.path, from) || d.path.toLowerCase().startsWith(from.toLowerCase() + '\\'))) continue
    call('editor:watch-stop', d.path).catch(() => undefined)
    d.path = to + d.path.slice(from.length); follow(d, baseName(d.path)); d.gone = false
    call('editor:watch-start', d.path).catch(() => undefined)
  }
  ed.folders = ed.folders.map((f) => (samePath(f, from) || f.toLowerCase().startsWith(from.toLowerCase() + '\\') ? to + f.slice(from.length) : f))
  persistSoon(); emit()
}

// ── Carpetas ─────────────────────────────────────────────────────────────────

export async function addFolders(): Promise<void> { (await call<string[]>('editor:open-folder-dialog')).forEach(addFolder) }
export function addFolder(p: string): void {
  if (!ed.folders.some((f) => samePath(f, p))) ed.folders = [...ed.folders, p]
  window.api.send('editor:authorize-root', p)
  persistSoon(); emit()
}
export function removeFolder(p: string): void { ed.folders = ed.folders.filter((f) => f !== p); persistSoon(); emit() }

// ── Sesión ───────────────────────────────────────────────────────────────────

let persistTimer: ReturnType<typeof setTimeout> | undefined
let warned = false
function persistSoon(): void { clearTimeout(persistTimer); persistTimer = setTimeout(persist, PERSIST_MS) }
export function persist(): void {
  if (!ed.ready) return
  clearTimeout(persistTimer)
  const docs = ed.tabs.map((id) => ed.docs.get(id)).filter((d): d is Doc => !!d)
  const session: Session = {
    folders: ed.folders, autosave: ed.autosave, wrap: ed.wrap, active: docs.findIndex((d) => d.id === ed.active),
    docs: docs.map((d) => ({ path: d.path, name: d.name, lang: d.lang, wrap: d.wrap, ...(d.dirty || !d.path ? { text: d.state.doc.toString(), encoding: d.encoding, eol: d.eol } : {}), ...(d.dirty && d.path ? { disk: hash(d.saved.toString()) } : {}) })),
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(session))
    if (warned) { warned = false; setDirty('editor', []) }
  } catch {
    // No entra: si se cierra la app se pierde lo que no esté guardado. Que main pregunte antes.
    const names = docs.filter((d) => d.dirty).map((d) => d.name)
    setDirty('editor', names)
    if (!warned) { warned = true; toast('Hay cambios demasiado grandes para respaldarlos solos. Guardá los archivos antes de cerrar.', 'error', { ms: 10_000 }) }
  }
}
function hash(s: string): string { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return `${s.length}:${h}` }

/** La primera vez trae lo que había abierto en el editor anterior (sin modificarlo). */
function load(): Session | null {
  try {
    const own = localStorage.getItem(KEY)
    if (own) return JSON.parse(own) as Session
    const prefs = JSON.parse(localStorage.getItem('file-editor:prefs') ?? '{}') as { autoSave?: boolean; autoSaveMigrated?: boolean }
    const old = JSON.parse(localStorage.getItem(CLASSIC_KEY) ?? '{}') as { tabs?: { path: string | null; name: string; content?: string; dirtyContent?: string; mtime?: number; encoding?: FileEncoding; eol?: EolKind }[] }
    return { folders: [], active: 0, wrap: false, autosave: !(prefs.autoSaveMigrated && prefs.autoSave === false), docs: (old.tabs ?? []).map((t) => ({ path: t.path, name: t.name, text: t.path === null ? t.content ?? '' : t.dirtyContent, mtime: t.mtime, encoding: t.encoding, eol: t.eol })) }
  } catch { return null }
}
let started: Promise<void> | null = null
export function start(): Promise<void> {
  return started ??= (async () => {
    window.api.on('editor:file-changed', (e) => { onDisk(e as FileChangedEvent).catch(() => undefined) })
    window.addEventListener('beforeunload', persist)
    window.addEventListener('blur', persist)
    const s = load()
    if (s) {
      Object.assign(ed, { autosave: s.autosave !== false, wrap: !!s.wrap })
      for (const f of s.folders ?? []) addFolder(f)
      const list = await Promise.all((s.docs ?? []).map(async (x): Promise<Doc | null> => {
        const style = { lang: x.lang, wrap: x.wrap }
        if (!x.path) {
          const d = add({ path: null, name: x.name, text: x.text ?? '', encoding: x.encoding, eol: x.eol, ...style })
          if (x.text) { d.saved = Text.empty; d.dirty = true }
          return d
        }
        const open = [...ed.docs.values()].find((d) => d.path && samePath(d.path, x.path!))
        if (open) return null
        let r: ReadFileResponse | null = null
        try { r = await read(x.path) } catch { if (x.text === undefined) return null }
        const d = add({ path: x.path, name: x.name, text: r?.content ?? '', encoding: x.encoding ?? r?.encoding, eol: x.eol ?? r?.eol, readOnly: r?.encodingWarning ? 'binary' : r?.truncated ? 'huge' : '', ...style })
        if (!r) d.gone = true
        if (x.text !== undefined) {
          // Sin forma de saber si el disco sigue igual, se pregunta: nunca se pisa solo.
          const moved = !!r && (x.disk ? x.disk !== hash(d.saved.toString()) : x.mtime !== r.mtime)
          if (r && ((x.encoding && x.encoding !== r.encoding) || (x.eol && x.eol !== r.eol))) d.meta = true
          if (moved) d.conflict = { text: r!.content, r: r! }
          replaceText(d, x.text)
          touched(d)
        }
        return d
      }))
      const ids = list.map((d) => d?.id)
      ed.tabs = [...ids.filter((x): x is string => !!x), ...ed.tabs]
      ed.recent = [...ed.recent, ...ids.filter((x): x is string => !!x)]
      const first = ed.active ?? ids[s.active] ?? ed.tabs[0]
      if (first) activate(first)
    }
    ed.ready = true
    emit()
  })()
}
