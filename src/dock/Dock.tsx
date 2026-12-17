import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion, useAnimationControls, type Variants } from 'framer-motion'
import { Mascot } from '../core/components/Mascot'
import {
  ArrowUpRight, AtSign, Braces, Check, Clock, ClipboardText, Code2, Copy, Columns2, Database, ExternalLink,
  Fingerprint, FolderOpen, Grid3x3, Images, KeyRound, LayoutGrid, Link, ListOrdered, Lock, LockOpen, NotebookPen, Pin, PinOff, Plus, ScanText, Search,
  Ticket, Toolbox, Trash2, TriangleAlert, Type, User, Wallet, Wand2, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { reloadAppearanceFromStorage } from '../core/hooks/useThemePalette'
import { normalize } from '../core/search'
import { KIND_LABEL, actionsFor } from '../core/clip-actions'
import { findTicket, transformsFor, type ClipKind, type ClipView } from '../core/clip-utils'
import { thumbUrl, type CaptureLite, type CaptureQueryResult } from '../plugins/captures/types'
import { splitHighlights, type ClipSearchField, type ClipSearchItem, type ClipSearchResult } from '../plugins/captures/clip-search'
import { hasVariables, stripDataUrls } from '../plugins/snippets/template'
import { recentSnippets } from '../plugins/snippets/search'
import type { Snippet } from '../plugins/snippets/types'
import type { Credential, CredentialsListResult } from '../plugins/credentials/types'
import { getMonthSummary } from '../plugins/gastos/summary'
import { classifyContext, isSqlSnippet } from './context'
import { Bloc, type BlocHandle } from './Bloc'
import { DockMinimal } from './DockMinimal'
import { libraryEntries, useDockSpace } from './DockLibrary'
import { ActiveTicketBar, FrequentRow, LastCopiedCard, TabsConfig, type FrequentItem } from './DockTop'
import type { QueryFavorite } from '../plugins/sql-runner/types'

/**
 * Isla flotante arriba al centro (ventana `#dock`, ver electron/core/dock.ts).
 * Plegada es una pestaña con el logo: se arrastra arriba/abajo (con guía e imán
 * al medio; doble clic la vuelve al medio), salta cuando copiás algo y al dejar
 * el mouse quieto encima (o con un clic) se despliega. Un clic en el panel pega
 * en la app que estabas usando (la barra no le roba el foco).
 *
 * La ventana es transparente y más grande que lo visible (`pad` en `dock:state`):
 * la sombra tiene que caber entera adentro, si no se ve un rectángulo gris.
 *
 * Panel: pestañas (Copiado · Capturas · Snippets · Tickets · Claves · Bloc), tarjetas con
 * el tipo en color, vista previa abajo (al pasar el mouse o con las flechas) y
 * teclado completo cuando se abre con el atajo: ↑↓ elegir, Enter pega, 1–9 pega
 * directo, Tab cambia de pestaña, escribir busca, Esc cierra. En Claves, Enter
 * copia la contraseña (main la borra del portapapeles a los 30 s) y Shift+Enter
 * el usuario; las contraseñas nunca llegan al renderer. Bloc es un anotador
 * (nota `Bloc.md`, ver ./Bloc.tsx): con esa pestaña activa, escribir va al texto.
 *
 * Animaciones: sólo transform/opacity. Main agranda la ventana antes de avisar
 * que abre, y al plegar espera ~380 ms (COLLAPSE_ANIM_MS) para que el panel alcance a salir.
 */
type Side = 'top' | 'right' | 'left'
interface Pad { top: number; bottom: number; edge: number; outer: number }
interface DockState {
  expanded: boolean; pinned: boolean; shortcut: string | null; side: Side; pad: Pad
  /** App externa que estaba adelante al abrir (para sugerir). */
  context?: { app: string; title: string } | null
  /** Pestaña pedida al abrir (`dock:open`, p. ej. Ctrl+K → Bloc). */
  tab?: string | null
}
const DEFAULT_PAD: Pad = { top: 14, bottom: 30, edge: 10, outer: 22 }

type TabId = 'clips' | 'caps' | 'snippets' | 'tickets' | 'keys' | 'bloc'
const TABS: { id: TabId; label: string }[] = [
  { id: 'clips', label: 'Copiado' },
  { id: 'caps', label: 'Capturas' },
  { id: 'snippets', label: 'Snippets' },
  { id: 'tickets', label: 'Tickets' },
  { id: 'keys', label: 'Claves' },
  { id: 'bloc', label: 'Bloc' },
]
const TAB_KEY = 'dock:tab'
const TAB_ICON: Record<TabId, LucideIcon> = {
  clips: ClipboardText, caps: Images, snippets: Code2, tickets: Ticket, keys: KeyRound, bloc: NotebookPen,
}

const HOVER_OPEN_MS = 280
const PREVIEW_HOVER_MS = 450
const TOP_CREDENTIALS = 8

const POP = { type: 'spring', stiffness: 520, damping: 22 } as const
/** Contenido del panel: entra apenas después del marco, con un fundido corto. */
const CONTENT_IN = (delay: number) => ({
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { delay, duration: 0.3, ease: [0.22, 1, 0.36, 1] as const } },
})
/** Desaceleración larga y suave (tipo iOS): entra rápido y se asienta sin rebotar. */
const EASE_OUT = [0.22, 1, 0.36, 1] as const
const EASE_IN = [0.4, 0, 0.7, 0.2] as const
/** Plegar: arranca y termina suave (el movimiento se ve de punta a punta). */
const EASE_CLOSE = [0.4, 0, 0.2, 1] as const
/** Abrir: rápido al principio y un pequeño rebote al final (como la isla dinámica). */
const EASE_MORPH = [0.3, 1.12, 0.45, 1] as const
/** Duración del despliegue desde la pastilla (los datos se refrescan al terminar). */
const OPEN_MORPH_MS = 500
/**
 * Recorte con la forma de la pastilla (arriba al centro de la ventana abierta): el panel
 * arranca así y crece hacia abajo y a los costados; al cerrar se encoge de vuelta hasta ella.
 */
function pillClip(): string {
  const W = Math.max(1, window.innerWidth), H = Math.max(1, window.innerHeight)
  const x = Math.max(0, (W - ISLAND_PILL.w) / 2), r = ISLAND_PILL.h / 2
  return `inset(0px ${x}px ${Math.max(0, H - ISLAND_PILL.h)}px ${x}px round 0px 0px ${r}px ${r}px)`
}
const FULL_CLIP = 'inset(0px 0px 0px 0px round 0px 0px 0px 0px)'
const listVariants: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.022, delayChildren: 0.08 } } }
const itemVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: { opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE_OUT } },
}

/** Isla: negra tipo vidrio siempre (aunque la app esté en claro), sin borde arriba: va pegada a la pantalla. */
const ISLAND_SURFACE = 'bg-[rgb(12_12_15/0.97)] border border-t-0 border-white/[0.09]'
/** Sombra que cae hacia abajo, dentro del aire transparente de la ventana (PAD en main). */
const ISLAND_SHADOW = 'shadow-[0_10px_30px_-10px_rgb(0_0_0/0.65),0_2px_6px_rgb(0_0_0/0.35)]'
const PANEL_SURFACE = ISLAND_SURFACE
/** Tarjeta de contenido dentro del marco: la misma que el panel de la ventana principal. */
const CARD_SURFACE = 'app-panel bg-background'
/** Pastilla plegada (dentro de la ventana chica de main, PILL_WINDOW). */
const ISLAND_PILL = { w: 168, h: 32 }

/** Ícono y color de cada tipo de copiado (colores de datos del tema: chart-N). */
/** Tile de tipo: gris, igual para todos (el ícono distingue el tipo). */
const KIND_TILE = 'bg-on-surface/[0.06] text-on-surface-variant'
/** La fila elegida: su tile toma el acento de la app. */
const ACTIVE_TILE = 'bg-primary/[0.13] text-primary'
const KIND_STYLE: Record<ClipKind, { icon: LucideIcon; cls: string; bar: string }> = {
  ticket: { icon: Ticket, cls: KIND_TILE, bar: 'bg-primary' },
  url: { icon: Link, cls: KIND_TILE, bar: 'bg-chart-3' },
  path: { icon: FolderOpen, cls: KIND_TILE, bar: 'bg-chart-4' },
  json: { icon: Braces, cls: KIND_TILE, bar: 'bg-chart-6' },
  jwt: { icon: KeyRound, cls: KIND_TILE, bar: 'bg-warning' },
  stacktrace: { icon: TriangleAlert, cls: KIND_TILE, bar: 'bg-error' },
  guid: { icon: Fingerprint, cls: KIND_TILE, bar: 'bg-chart-7' },
  timestamp: { icon: Clock, cls: KIND_TILE, bar: 'bg-chart-7' },
  sql: { icon: Grid3x3, cls: KIND_TILE, bar: 'bg-chart-2' },
  email: { icon: AtSign, cls: KIND_TILE, bar: 'bg-chart-3' },
  table: { icon: Columns2, cls: KIND_TILE, bar: 'bg-chart-8' },
  list: { icon: ListOrdered, cls: KIND_TILE, bar: 'bg-chart-8' },
  code: { icon: Code2, cls: KIND_TILE, bar: 'bg-chart-5' },
  text: { icon: Type, cls: KIND_TILE, bar: 'bg-primary' },
}
/** Iniciales de las claves: un color de datos por nombre (estable). */
const AVATAR_CLS = ['bg-on-surface/[0.07] text-on-surface-variant']
const MULTILINE_KINDS: ClipKind[] = ['code', 'sql', 'json', 'stacktrace', 'table', 'list']
/** Valores que se pegan tal cual: sin transformaciones genéricas (mayúsculas, string de C#…). */
const ID_KINDS: ClipKind[] = ['ticket', 'url', 'email', 'guid', 'timestamp', 'jwt']

const oneLine = (s: string, n = 90): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const cleanErr = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

function relTime(ts: number): string {
  const s = Math.max(0, (Date.now() - ts) / 1000)
  if (s < 45) return 'ahora'
  if (s < 3600) return `${Math.round(s / 60)} min`
  if (s < 86_400) return `${Math.round(s / 3600)} h`
  if (s < 172_800) return 'ayer'
  return new Date(ts).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })
}

/** La isla es oscura siempre (como la de la referencia); el color de acento sigue al de la app. */
function syncTheme(): void {
  document.documentElement.classList.add('dark')
  reloadAppearanceFromStorage()
}

function readTab(): TabId {
  try { const v = localStorage.getItem(TAB_KEY); if (TABS.some((t) => t.id === v)) return v as TabId } catch { /* nada */ }
  return 'clips'
}

// ── Claves ───────────────────────────────────────────────────────────────────

/** Lo que la barra recibe de una clave (nunca la contraseña). */
type CredItem = Credential & { useCount?: number; lastUsedAt?: number }
type CopyResult = { ok: true; usedAt?: number } | { ok: false; error?: string; locked?: boolean }

const initials = (name: string): string => {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')).toUpperCase()
}
const avatarCls = (key: string): string => {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return AVATAR_CLS[Math.abs(h) % AVATAR_CLS.length]!
}

/** Respaldo si `credentials:top` todavía no existe: favoritas primero, después las últimas usadas. */
function fallbackTop(r: CredentialsListResult): CredItem[] {
  const fav = new Set(r.favorites ?? [])
  const score = (c: Credential): number => (fav.has(c.id) ? 1e15 : 0) + (r.usedAt?.[c.id] ?? 0)
  return [...r.items].sort((a, b) => score(b) - score(a)).slice(0, TOP_CREDENTIALS)
    .map((c) => ({ ...c, lastUsedAt: r.usedAt?.[c.id] }))
}

const GASTOS_EVERY_MS = 60_000
const GASTOS_TIMEOUT_MS = 3_000

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) })
  })
}

/** Pagos del mes sin marcar: `gastos:summary(mes)` (liviano, en main) o, si no existe, el resumen completo. */
async function pendingPayments(): Promise<number> {
  try {
    const d = new Date()
    const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const r = await window.api.invoke<{ summary?: { pendientesCount?: number } | null } | null>('gastos:summary', mes)
    return r?.summary?.pendientesCount ?? 0
  } catch (e) {
    if (!/IPC blocked|No handler|unknown channel/i.test(cleanErr(e))) throw e
  }
  return (await getMonthSummary())?.pendientesCount ?? 0
}

/** Atajo de la franja "Para <app>": un clic pega o abre. */
interface Suggestion { key: string; label: string; icon: LucideIcon; hint?: string; run: () => void }

/** Un ítem navegable de la pestaña actual (lo que pega Enter / el número). */
type Item =
  | { type: 'clip'; key: string; clip: ClipView }
  | { type: 'cap'; key: string; cap: CaptureLite }
  | { type: 'snippet'; key: string; snippet: Snippet; content: string; vars: boolean }
  | { type: 'ticket'; key: string; ticket: string; caps: number; copied: boolean }
  | { type: 'cred'; key: string; cred: CredItem }
  | { type: 'hit'; key: string; hit: ClipSearchItem }

/** Buscando: qué mostrar de la búsqueda unificada (clipboard:search). */
type Scope = 'all' | 'text' | 'capture'
const SCOPES: { id: Scope; label: string }[] = [{ id: 'all', label: 'Todo' }, { id: 'text', label: 'Texto' }, { id: 'capture', label: 'Capturas' }]
const SEARCH_DEBOUNCE_MS = 160
const FIELD_LABEL: Record<ClipSearchField, string> = {
  text: 'Copiado', ocr: 'Texto de la imagen', note: 'Nota', title: 'Título', ticket: 'Ticket', app: 'App', window: 'Ventana',
}

function useDockDrag() {
  const start = useRef<{ x: number; y: number } | null>(null)
  const moved = useRef(false)
  return {
    moved,
    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      if (e.button !== 0) return
      e.preventDefault()
      moved.current = false
      start.current = { x: e.screenX, y: e.screenY }
      e.currentTarget.setPointerCapture(e.pointerId)
      window.api.send('dock:move', 'start')
    },
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      if (!start.current) return
      if (Math.hypot(e.screenX - start.current.x, e.screenY - start.current.y) > 4) moved.current = true
      if (moved.current) window.api.send('dock:move', 'move')
    },
    onLostPointerCapture() {
      start.current = null
      window.api.send('dock:move', 'end')
    },
  }
}

export function Dock(): JSX.Element {
  const drag = useDockDrag()
  const space = useDockSpace()
  const [glass, setGlass] = useState(() => localStorage.getItem('dock:glass') === '1')
  const [st, setSt] = useState<DockState>({ expanded: false, pinned: false, shortcut: null, side: 'right', pad: DEFAULT_PAD })
  const [clips, setClips] = useState<ClipView[]>([])
  const [caps, setCaps] = useState<CaptureLite[]>([])
  const [capTickets, setCapTickets] = useState<string[]>([])
  const [snippets, setSnippets] = useState<Snippet[]>([])
  const [topCreds, setTopCreds] = useState<CredItem[]>([])
  const [allCreds, setAllCreds] = useState<CredItem[]>([])
  const [locked, setLocked] = useState(false)
  const [q, setQ] = useState('')
  /** Resultados de clipboard:search (null: sin buscar o main viejo → filtro local). */
  const [hits, setHits] = useState<ClipSearchItem[] | null>(null)
  const [scope, setScope] = useState<Scope>('all')
  const [tab, setTabState] = useState<TabId>(readTab)
  const [tabDir, setTabDir] = useState(1)
  const [active, setActive] = useState(0)
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  const [flash, setFlash] = useState<{ text: string; undo?: () => void } | null>(null)
  const [pastedKey, setPastedKey] = useState<string | null>(null)
  /** Último video copiado como archivo (Recortes → Ctrl+C) */
  const [copiedVideo, setCopiedVideo] = useState<{ path: string; name: string; saved?: boolean; at: number } | null>(null)
  useEffect(() => window.api.on('dock:video', (p) => {
    const v = p as { path: string; name: string; saved?: boolean }
    setCopiedVideo({ ...v, at: Date.now() })
  }), [])
  /** Modo mínimo (copiado + claves) o completo (pestañas, capturas, snippets…). Se recuerda. */
  const [minimal, setMinimal] = useState(() => { try { return localStorage.getItem('dock:mode') !== 'full' } catch { return true } })
  const toggleMinimal = (): void => setMinimal((v) => { try { localStorage.setItem('dock:mode', v ? 'full' : 'minimal') } catch { /* nada */ } return !v })
  /** Lo último que se hizo con el ítem marcado: copiar (clic) o pegar (doble clic / Enter) */
  const [doneHow, setDoneHow] = useState<How>('copy')
  const [unseen, setUnseen] = useState(0)
  const [bumpKey, setBumpKey] = useState(0)
  /** Pagos del mes sin marcar (Gastos), para el aviso de arriba. */
  const [pending, setPending] = useState(0)
  /** Consultas favoritas (para "Lo que más usás") */
  const [favs, setFavs] = useState<QueryFavorite[]>([])
  /** Ticket en curso: las capturas nuevas se le asignan solas (main) */
  const [activeTicket, setActiveTicketState] = useState(() => { try { return localStorage.getItem('dock:active-ticket') ?? '' } catch { return '' } })
  /** "Recién copiado" que el usuario ocultó */
  const [dismissedClip, setDismissedClip] = useState<string | null>(null)
  /** Pestañas visibles y su orden */
  const [tabPrefs, setTabPrefs] = useState<{ order: TabId[]; hidden: TabId[] }>(() => {
    try {
      const v = JSON.parse(localStorage.getItem('dock:tabs') ?? 'null') as { order?: TabId[]; hidden?: TabId[] } | null
      const known = TABS.map((t) => t.id)
      const order = [...(v?.order ?? []).filter((id) => known.includes(id)), ...known.filter((id) => !(v?.order ?? []).includes(id))]
      return { order, hidden: (v?.hidden ?? []).filter((id) => known.includes(id)) }
    } catch { return { order: TABS.map((t) => t.id), hidden: [] } }
  })
  const visible = useMemo(() => {
    const v = tabPrefs.order.filter((id) => !tabPrefs.hidden.includes(id)).map((id) => TABS.find((t) => t.id === id)!).filter(Boolean)
    return v.length ? v : TABS
  }, [tabPrefs])
  const saveTabPrefs = (order: TabId[], hidden: TabId[]): void => {
    setTabPrefs({ order, hidden })
    try { localStorage.setItem('dock:tabs', JSON.stringify({ order, hidden })) } catch { /* nada */ }
  }
  const setActiveTicket = (t: string): void => {
    setActiveTicketState(t)
    try { localStorage.setItem('dock:active-ticket', t) } catch { /* nada */ }
    void window.api.invoke('captures:active-ticket', t).catch(() => undefined)
  }
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const blocRef = useRef<BlocHandle>(null)

  /** Aviso en el pie; con `undo` muestra "Deshacer". */
  const [cheering, setCheering] = useState(false)
  const cheerTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const say = useCallback((m: string, ms = 2200, undo?: () => void): void => {
    setFlash({ text: m, undo })
    setCheering(true)
    if (cheerTimer.current) clearTimeout(cheerTimer.current)
    cheerTimer.current = setTimeout(() => setCheering(false), 4500)
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), ms)
  }, [])
  const markPasted = (key: string, how: How = 'copy'): void => { setDoneHow(how); setPastedKey(key); setTimeout(() => setPastedKey((v) => (v === key ? null : v)), 1100) }

  // Cambio de tema en la ventana principal (comparten localStorage): seguirlo también plegada.
  useEffect(() => {
    const onStorage = (e: StorageEvent): void => { if (!e.key || e.key.startsWith('app-')) syncTheme() }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Copia nueva con la barra plegada: la pestaña salta, suma al globito y toma el color del tipo.
  useEffect(() => window.api.on('dock:bump', () => {
    setUnseen((n) => Math.min(n + 1, 99))
    setBumpKey((k) => k + 1)
  }), [])

  const loadCreds = useCallback(async () => {
    // Los canales nuevos pueden no estar todavía en el preload (tira sincrónico): todo en try.
    let list: CredentialsListResult | null = null
    try { list = await window.api.invoke<CredentialsListResult>('credentials:list', { localOnly: true }) } catch { list = null }
    if (list) setAllCreds(list.items.map((c) => ({ ...c, lastUsedAt: (c as CredItem).lastUsedAt ?? list!.usedAt?.[c.id] })))
    try {
      const r = await window.api.invoke<CredItem[] | { items: CredItem[] }>('credentials:top', TOP_CREDENTIALS)
      setTopCreds(Array.isArray(r) ? r : r.items)
    } catch { setTopCreds(list ? fallbackTop(list) : []) }
    try {
      const s = await window.api.invoke<{ pinEnabled: boolean; unlocked: boolean }>('credentials:lock-status')
      setLocked(s.pinEnabled && !s.unlocked)
    } catch { /* sin PIN */ }
  }, [])

  /** Pagos pendientes (Gastos): a lo sumo cada minuto y con timeout, nunca bloquea lo demás. */
  const gastosAt = useRef(0)
  const loadPending = useCallback(async () => {
    if (Date.now() - gastosAt.current < GASTOS_EVERY_MS) return
    gastosAt.current = Date.now()
    const n = await withTimeout(pendingPayments(), GASTOS_TIMEOUT_MS).catch(() => null)
    if (n !== null) setPending(n)
  }, [])

  // Todo en paralelo: Claves no espera a Gastos (que puede ir a Supabase) ni a nadie.
  const load = useCallback(async () => {
    await Promise.allSettled([
      loadCreds(),
      window.api.invoke<ClipView[]>('clipboard:history').then(setClips, () => setClips([])),
      window.api.invoke<CaptureQueryResult>('captures:query', { limit: 12 }).then((r) => {
        setCaps(r.items)
        setCapTickets(r.facets.tickets.slice(0, 12))
      }, () => setCaps([])),
      window.api.invoke<{ snippets: Snippet[] }>('snippets:load').then((r) => setSnippets(r.snippets), () => setSnippets([])),
      window.api.invoke<QueryFavorite[]>('sql:favs-get').then(setFavs, () => setFavs([])),
      loadPending(),
    ])
  }, [loadCreds, loadPending])

  /**
   * Al abrir, el despliegue (OPEN_MORPH_MS) no tiene que competir con ~8 respuestas que llegan
   * sueltas y redibujan el panel cada una: lo copiado se pide ya (con 1–9 se pega lo último),
   * el resto y el tema se refrescan cuando termina, mostrando mientras tanto lo que ya había.
   */
  const loadedOnce = useRef(false)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refreshOnOpen = useCallback(() => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current)
    if (!loadedOnce.current) { loadedOnce.current = true; syncTheme(); void load(); return }
    window.api.invoke<ClipView[]>('clipboard:history').then(setClips, () => undefined)
    refreshTimer.current = setTimeout(() => { refreshTimer.current = null; syncTheme(); void load() }, OPEN_MORPH_MS + 40)
  }, [load])

  useEffect(() => {
    const apply =(s: Partial<DockState>): void => setSt((prev) => ({ ...prev, ...s, pad: s.pad ?? prev.pad, side: s.side ?? prev.side }))
    void window.api.invoke<DockState>('dock:state').then((s) => {
      apply(s)
      if (s.tab && TABS.some((t) => t.id === s.tab)) showTab(s.tab as TabId)
    }).catch(() => undefined)
    return window.api.on('dock:state', (s) => {
      const next = s as DockState
      apply(next)
      if (next.tab && TABS.some((t) => t.id === next.tab)) showTab(next.tab as TabId)
      if (next.expanded) { setUnseen(0); setActive(0); refreshOnOpen() } else {
        if (refreshTimer.current) { clearTimeout(refreshTimer.current); refreshTimer.current = null }
        setQ(''); setPreviewKey(null)
      }
    })
  }, [refreshOnOpen])

  // Buscar en todo lo copiado y en las capturas (incluye el texto de adentro, por OCR): en main.
  useEffect(() => {
    const query = q.trim()
    if (!query || !st.expanded) { setHits(null); return }
    let alive = true
    const t = setTimeout(() => {
      try {
        window.api.invoke<ClipSearchResult>('clipboard:search', query, { limit: 40 })
          .then((r) => { if (alive) setHits(r.items) }, () => { if (alive) setHits(null) })
      } catch { setHits(null) }
    }, SEARCH_DEBOUNCE_MS)
    return () => { alive = false; clearTimeout(t) }
  }, [q, st.expanded])

  // Mientras está abierta, refrescar (lo copiado cambia seguido).
  useEffect(() => {
    if (!st.expanded) return
    const t = setInterval(() => { void load() }, 2500)
    return () => clearInterval(t)
  }, [st.expanded, load])

  useEffect(() => { if (!visible.some((t) => t.id === tab)) showTab(visible[0]!.id) }, [visible]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Pestaña pedida desde afuera (sin animación de dirección). */
  function showTab(next: TabId): void {
    setTabState(next)
    setActive(0)
    setPreviewKey(null)
    try { localStorage.setItem(TAB_KEY, next) } catch { /* nada */ }
  }

  const setTab = (next: TabId): void => {
    const from = visible.findIndex((t) => t.id === tab)
    const to = visible.findIndex((t) => t.id === next)
    setTabDir(to >= from ? 1 : -1)
    setTabState(next)
    setActive(0)
    setPreviewKey(null)
    try { localStorage.setItem(TAB_KEY, next) } catch { /* nada */ }
  }

  /** Pegar directo en la app de adelante (doble clic, Enter, 1–9). */
  const paste = async (payload: { text?: string; clipId?: string; current?: boolean }, key?: string): Promise<void> => {
    try {
      await window.api.invoke('dock:paste', payload)
      if (key) markPasted(key, 'paste')
    } catch (e) { say(cleanErr(e)) }
  }
  /** Dejarlo en el portapapeles, como un Ctrl+C (clic). */
  const copy = async (payload: { text?: string; clipId?: string }, key?: string): Promise<void> => {
    try {
      if (payload.clipId) await window.api.invoke('clipboard:copy', payload.clipId)
      else await window.api.invoke('dock:copy-text', payload.text)
      if (key) markPasted(key, 'copy')
      say('Copiado · pegalo con Ctrl+V')
      void load()
    } catch (e) { say(cleanErr(e)) }
  }
  /** Captura: la imagen al portapapeles y, si se pide, pegarla. */
  const takeCapture = (id: string, key: string, how: How): void => {
    void window.api.invoke('captures:copy', id).then(
      () => (how === 'paste' ? paste({ current: true }, key) : (markPasted(key, 'copy'), say('Imagen copiada · pegala con Ctrl+V'))),
      (e: unknown) => say(cleanErr(e)))
  }
  const openMain = useCallback((a: { pluginId: string; action?: string; payload?: unknown }): void => window.api.send('app:open-in-main', a), [])
  const library = useMemo(() => libraryEntries(snippets, favs, openMain, (text, key) => void copy({ text }, key)),
    [snippets, favs, openMain]) // eslint-disable-line react-hooks/exhaustive-deps
  const collapse = (): void => { window.api.send('dock:pin', false); window.api.send('dock:collapse') }

  // ── Claves: copiar sin que la contraseña pase por acá ──────────────────────
  const openCredential = (c: CredItem): void => openMain({ pluginId: 'credentials', action: 'open', payload: c.id })
  /** Bloqueadas: abre Claves, que pide el PIN y copia esa contraseña. */
  const openToCopy = (c: CredItem): void => openMain({ pluginId: 'credentials', action: 'copy-password', payload: c.id })
  const copyUser = async (c: CredItem, key: string): Promise<void> => {
    if (!c.usuario) { say('Esta clave no tiene usuario'); return }
    try {
      let r: CopyResult
      try { r = await window.api.invoke<CopyResult>('credentials:copy-username', c.id) } catch (e) {
        if (!/unknown channel|No handler/i.test(cleanErr(e))) throw e
        r = await window.api.invoke<CopyResult>('credentials:copy-secret', c.usuario, 0)
      }
      if (r.ok) { markPasted(key); say('Usuario copiado') } else say(r.error ?? 'No se pudo copiar')
      void loadCreds()
    } catch (e) { say(cleanErr(e)) }
  }
  const copyPassword = async (c: CredItem, key: string): Promise<void> => {
    if (locked) { openToCopy(c); return }
    if (!c.hasPassword) { await copyUser(c, key); return }
    try {
      const r = await window.api.invoke<CopyResult>('credentials:copy-password', c.id)
      if (r.ok) { markPasted(key); say('Contraseña copiada · se borra en 30 s', 3200) } else if (r.locked) { setLocked(true); openToCopy(c) } else say(r.error ?? 'No se pudo copiar')
      void loadCreds()
    } catch (e) { say(cleanErr(e)) }
  }

  // ── Búsqueda y listas por pestaña ──────────────────────────────────────────
  const words = normalize(q.trim()).split(/\s+/).filter(Boolean)
  const match = (s: string): boolean => !words.length || words.every((w) => normalize(s).includes(w))

  const lists = useMemo(() => {
    let clipItems: Item[]
    let capItems: Item[]
    if (words.length && hits) {
      const hitItem = (h: ClipSearchItem): Item => ({ type: 'hit', key: `h:${h.kind}:${h.id}`, hit: h })
      clipItems = hits.filter((h) => scope === 'all' || h.kind === scope).map(hitItem)
      capItems = hits.filter((h) => h.kind === 'capture').map(hitItem)
    } else {
      const clipList = clips.filter((c) => !c.sensitive || !words.length).filter((c) => match(`${c.sensitive ? '' : c.text} ${c.app ?? ''} ${KIND_LABEL[c.kind]}`))
      clipItems = [...clipList.filter((c) => c.pinned), ...clipList.filter((c) => !c.pinned)].slice(0, 30)
        .map((c) => ({ type: 'clip', key: `c:${c.id}`, clip: c }))
      capItems = caps.filter((c) => match(`${c.title} ${c.ticket} ${c.app ?? ''}`))
        .map((c) => ({ type: 'cap', key: `i:${c.id}`, cap: c }))
    }
    const snipBase = words.length ? snippets.filter((s) => match(`${s.title} ${s.tags.join(' ')} ${stripDataUrls(s.content)}`)) : recentSnippets(snippets, 20)
    const snipItems: Item[] = (snipBase.length || words.length ? snipBase : snippets).slice(0, 20).map((s) => {
      const content = stripDataUrls(s.content)
      return { type: 'snippet', key: `s:${s.id}`, snippet: s, content, vars: hasVariables(content) }
    })
    // Tickets: los que copiaste (solos o dentro de un link/texto) más los de las capturas.
    const copied = new Set(clips.filter((c) => !c.sensitive).map((c) => (c.kind === 'ticket' ? c.text.trim() : findTicket(c.text))).filter((t): t is string => !!t))
    const all = [...new Set([...copied, ...capTickets])]
    const ticketItems: Item[] = all.filter((t) => match(t)).slice(0, 20).map((t) => ({
      type: 'ticket', key: `t:${t}`, ticket: t, caps: caps.filter((c) => c.ticket === t).length, copied: copied.has(t),
    }))
    // Claves: sin buscar, las más usadas; buscando, todas (nombre, usuario, sitio, categoría).
    const credBase = words.length ? allCreds.filter((c) => match(`${c.nombre} ${c.usuario} ${c.url ?? ''} ${c.categoria ?? ''}`)).slice(0, 20) : topCreds
    const credItems: Item[] = credBase.map((c) => ({ type: 'cred', key: `k:${c.id}`, cred: c }))
    return { clips: clipItems, caps: capItems, snippets: snipItems, tickets: ticketItems, keys: credItems, bloc: [] } satisfies Record<TabId, Item[]>
  }, [clips, caps, capTickets, snippets, topCreds, allCreds, q, hits, scope])

  // ── Arriba del widget: último copiado y lo que más usás ───────────────────
  const lastClip = useMemo(() => {
    const c = clips.find((x) => !x.sensitive)
    return c && c.id !== dismissedClip && Date.now() - c.at < 20 * 60_000 ? c : null
  }, [clips, dismissedClip])
  const frequent = useMemo((): FrequentItem[] => {
    const out: FrequentItem[] = []
    for (const c of topCreds.slice(0, 3)) out.push({ key: `k:${c.id}`, icon: KeyRound, label: c.nombre, sub: c.hasPassword ? 'Copiar contraseña' : 'Copiar usuario', run: () => activate({ type: 'cred', key: `k:${c.id}`, cred: c }) })
    const topSnips = [...snippets].filter((x) => (x.useCount ?? 0) > 0).sort((a, b) => (b.useCount ?? 0) - (a.useCount ?? 0)).slice(0, 2)
    for (const sn of topSnips) {
      const content = stripDataUrls(sn.content)
      out.push({ key: `s:${sn.id}`, icon: Code2, label: sn.title, sub: hasVariables(content) ? 'Completar' : 'Copiar', run: () => activate({ type: 'snippet', key: `s:${sn.id}`, snippet: sn, content, vars: hasVariables(content) }, false, false, 'copy') })
    }
    for (const f of favs.slice(0, 6 - out.length)) out.push({ key: `q:${f.id}`, icon: Database, label: f.title, sub: 'Abrir en SQL', run: () => openMain({ pluginId: 'sql-runner', action: 'open-sql', payload: { title: f.title, sql: f.sql, profileId: f.profileId, database: f.database } }) })
    return out.slice(0, 6)
  }, [topCreds, snippets, favs]) // eslint-disable-line react-hooks/exhaustive-deps
  const openJira = (t: string): void => {
    const a = actionsFor('ticket', t).find((x) => x.id === 'jira')
    if (a) Promise.resolve().then(() => a.run(t, openMain)).catch((e: unknown) => say(cleanErr(e)))
  }

  // ── Sugerencias según la app de adelante ─────────────────────────────────
  const ctx = useMemo(() => classifyContext(st.context?.app, st.context?.title), [st.context])
  const suggestions = useMemo((): Suggestion[] => {
    if (!ctx) return []
    const out: Suggestion[] = []
    const bySnippet = (pred: (sn: Snippet) => boolean): void => {
      for (const sn of [...snippets].filter(pred).sort((a, b) => (b.useCount ?? 0) - (a.useCount ?? 0) || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0)).slice(0, 3)) {
        const content = stripDataUrls(sn.content)
        out.push({
          key: `sg:s:${sn.id}`, label: sn.title || 'Snippet', icon: Code2,
          hint: hasVariables(content) ? 'tiene variables' : 'clic copia',
          run: () => (hasVariables(content) ? openMain({ pluginId: 'snippets', action: 'open', payload: sn.id }) : void copy({ text: content }, `sg:s:${sn.id}`)),
        })
      }
    }
    const byClip = (kinds: ClipKind[]): void => {
      for (const c of clips.filter((x) => !x.sensitive && kinds.includes(x.kind)).slice(0, 2)) {
        out.push({ key: `sg:c:${c.id}`, label: oneLine(c.text, 40), icon: KIND_STYLE[c.kind].icon, hint: 'clic copia', run: () => void copy({ clipId: c.id }, `sg:c:${c.id}`) })
      }
    }
    switch (ctx.kind) {
      case 'sql': bySnippet(isSqlSnippet); byClip(['sql']); break
      case 'code': bySnippet((sn) => !isSqlSnippet(sn)); byClip(['code', 'path']); break
      case 'ticket': {
        const t = ctx.ticket!
        const n = caps.filter((c) => c.ticket === t).length
        out.push({ key: 'sg:t:all', label: `Todo lo de ${t}`, icon: Ticket, hint: n ? `${n} captura${n === 1 ? '' : 's'}` : 'capturas y comentario', run: () => openMain({ pluginId: 'captures', action: 'ticket', payload: t }) })
        for (const c of caps.filter((x) => x.ticket === t).slice(0, 2)) {
          out.push({ key: `sg:i:${c.id}`, label: c.title || 'Captura', icon: Images, hint: 'clic copia', run: () => takeCapture(c.id, `sg:i:${c.id}`, 'copy') })
        }
        break
      }
      case 'chat':
        for (const c of caps.slice(0, 3)) {
          out.push({ key: `sg:i:${c.id}`, label: c.title || 'Captura', icon: Images, hint: 'clic copia', run: () => takeCapture(c.id, `sg:i:${c.id}`, 'copy') })
        }
        break
    }
    return out.slice(0, 4)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, snippets, clips, caps])

  const items = lists[tab]
  const gallery = tab === 'caps' && !(words.length && hits)
  const sidePreview = gallery || !!(words.length && hits)
  const safeActive = Math.min(active, Math.max(0, items.length - 1))
  const previewRaw = previewKey ? items.find((i) => i.key === previewKey) ?? null : null
  // Un resultado de búsqueda se previsualiza como el copiado o la captura que es.
  const preview: Item | null = previewRaw?.type === 'hit' ? hitAsItem(previewRaw.hit, clips) : previewRaw

  // Buscando: si la pestaña actual no tiene resultados y otra sí, saltar a esa.
  useEffect(() => {
    if (!words.length || items.length) return
    const other = visible.find((t) => lists[t.id].length)
    if (other) setTab(other.id)
  }, [q])

  /** Captura → su texto (OCR) al portapapeles. */
  const copyOcr = (id: string, key?: string): void => {
    try {
      void window.api.invoke<{ ok: boolean; reason?: string }>('captures:copy-ocr', id).then((r) => {
        if (r.ok) { if (key) markPasted(key); say('Texto de la captura copiado') } else say(r.reason ?? 'No se pudo leer')
      }, (e: unknown) => say(cleanErr(e)))
    } catch (e) { say(cleanErr(e)) }
  }

  /** Clic: copia. Doble clic, Enter o 1–9: pega en la app de adelante. */
  const activate = (item: Item | undefined, alt = false, altKey = false, how: How = 'paste'): void => {
    if (!item) return
    const put = (p: { text?: string; clipId?: string }): void => { void (how === 'copy' ? copy(p, item.key) : paste(p, item.key)) }
    switch (item.type) {
      case 'hit':
        if (item.hit.kind === 'text') put({ clipId: item.hit.id })
        else if (altKey) copyOcr(item.hit.id, item.key)
        else takeCapture(item.hit.id, item.key, how)
        break
      case 'clip': put({ clipId: item.clip.id }); break
      case 'cap': takeCapture(item.cap.id, item.key, how); break
      case 'snippet':
        if (item.vars) openMain({ pluginId: 'snippets', action: 'open', payload: item.snippet.id })
        else put({ text: item.content })
        break
      case 'ticket': openMain({ pluginId: 'captures', action: 'ticket', payload: item.ticket }); break
      case 'cred': void (alt ? copyUser(item.cred, item.key) : copyPassword(item.cred, item.key)); break
    }
  }

  const togglePin = async (c: ClipView): Promise<void> => {
    try { await window.api.invoke('clipboard:pin', c.id, !c.pinned); await load() } catch (e) { say(cleanErr(e)) }
  }
  const removeClip = async (c: ClipView): Promise<void> => {
    try { await window.api.invoke('clipboard:remove', c.id); if (previewKey === `c:${c.id}`) setPreviewKey(null); await load() } catch (e) { say(cleanErr(e)) }
  }

  const hoverItem = (i: number, item: Item): void => {
    setActive(i)
    if (previewTimer.current) clearTimeout(previewTimer.current)
    if (item.type === 'cred') return
    if (gallery) setPreviewKey(item.key)
    else previewTimer.current = setTimeout(() => setPreviewKey(item.key), PREVIEW_HOVER_MS)
  }
  const leaveList = (): void => {
    if (previewTimer.current) clearTimeout(previewTimer.current)
    if (!document.hasFocus()) setPreviewKey(null)
  }

  // Mantener el elegido a la vista al moverse con el teclado.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${safeActive}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [safeActive, tab])

  // ── Teclado (cuando se abrió con el atajo, la barra tiene el foco) ─────────
  useEffect(() => {
    if (!st.expanded) return
    if (minimal) return
    const onKey = (e: KeyboardEvent): void => {
      const inInput = document.activeElement === inputRef.current
      const plain = !e.ctrlKey && !e.altKey && !e.metaKey
      // Bloc: escribiendo en el texto sólo cuentan Esc (cierra) y Tab (pestaña); el resto es del textarea.
      if (tab === 'bloc' && !inInput) {
        const inBloc = document.activeElement instanceof HTMLTextAreaElement
        if (e.key === 'Escape') { e.preventDefault(); if (q) setQ(''); else collapse(); return }
        if (e.key === 'Tab') {
          e.preventDefault()
          setTab(visible[e.shiftKey ? Math.max(0, visible.length - 2) : 0]!.id)
          return
        }
        if (!inBloc && plain && (e.key.length === 1 || e.key === 'Enter')) {
          e.preventDefault()
          blocRef.current?.type(e.key === 'Enter' ? '\n' : e.key)
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        if (previewKey) setPreviewKey(null)
        else if (q) setQ('')
        else collapse()
        return
      }
      if (e.key === 'Tab') {
        e.preventDefault()
        const i = visible.findIndex((t) => t.id === tab)
        setTab(visible[(i + (e.shiftKey ? visible.length - 1 : 1)) % visible.length]!.id)
        return
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (gallery && !inInput && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
        e.preventDefault()
        const step = gallery && (e.key === 'ArrowDown' || e.key === 'ArrowUp') ? 3 : 1
        const next = Math.max(0, Math.min(items.length - 1, safeActive + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? step : -step)))
        setActive(next)
        const it = items[next]
        setPreviewKey(it && it.type !== 'cred' ? it.key : null)
        return
      }
      if (e.key === 'Enter') { e.preventDefault(); activate(items[safeActive], e.shiftKey, e.altKey); return }
      if (!inInput && plain && /^[1-9]$/.test(e.key)) { e.preventDefault(); activate(items[Number(e.key) - 1]); return }
      const cur = items[safeActive]
      if (cur && cur.type !== 'cred' && cur.type !== 'ticket' && e.ctrlKey && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) { e.preventDefault(); activate(cur, false, false, 'copy'); return }
      if (cur?.type === 'clip' && e.ctrlKey && e.key.toLowerCase() === 'p') { e.preventDefault(); void togglePin(cur.clip); return }
      if (cur?.type === 'clip' && !inInput && e.key === 'Delete') { e.preventDefault(); void removeClip(cur.clip); return }
      // Escribir en cualquier lado busca.
      if (!inInput && plain && e.key.length === 1) {
        e.preventDefault()
        setQ((v) => v + e.key)
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const { pad } = st
  const hint = tab === 'bloc'
    ? <>Se guarda solo · <Kbd>Esc</Kbd> cierra · <Kbd>Tab</Kbd> pestaña</>
    : tab === 'keys'
    ? <><Kbd>Enter</Kbd> copia la contraseña · <Kbd>⇧ Enter</Kbd> el usuario</>
    : words.length && hits && (tab === 'clips' || tab === 'caps')
    ? <>Clic copia · <Kbd>Enter</Kbd> pega · <Kbd>Alt Enter</Kbd> texto de la captura</>
    : tab === 'tickets'
      ? <><Kbd>↑↓</Kbd> elegir · <Kbd>Enter</Kbd> ver capturas · <Kbd>Tab</Kbd> pestaña</>
      : <>Clic copia · doble clic o <Kbd>Enter</Kbd> pega · <Kbd>1–9</Kbd> pega directo</>

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {!st.expanded && (
          <Pill key="pill" shortcut={st.shortcut} unseen={unseen} bumpKey={bumpKey} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {st.expanded && (
          // fixed: al cerrar, la pastilla vuelve a montarse mientras el panel sale; en el flujo normal
          // la pastilla (h-screen) lo empujaba fuera de la ventana y la salida no se veía.
          <motion.div key="panel" className="fixed inset-0"
            style={{ paddingTop: pad.top, paddingBottom: pad.bottom, paddingLeft: pad.edge, paddingRight: pad.outer }}
            // La pastilla crece hacia abajo y a los costados hasta ser el panel (con un rebote chico)
            // y el contenido entra un instante después, con fundido (ver CONTENT_IN). Al cerrar, al revés.
            initial={{ clipPath: pillClip() }}
            animate={{ clipPath: FULL_CLIP, transition: { duration: OPEN_MORPH_MS / 1000, ease: EASE_MORPH } }}
            // Cerrar: se encoge con una curva pareja (no "ease-in", que dejaba todo para el final y se
            // veía como un corte) y se funde al llegar a la pastilla. Main espera COLLAPSE_ANIM_MS.
            exit={{ clipPath: pillClip(), opacity: 0, transition: { duration: 0.3, ease: EASE_CLOSE, opacity: { delay: 0.16, duration: 0.14, ease: 'linear' } } }}>
            <div className={`relative h-full flex flex-col rounded-b-[26px] overflow-hidden text-on-surface ${PANEL_SURFACE} ${ISLAND_SHADOW}`}
              style={glass ? { backgroundColor: 'rgb(var(--c-surface) / .84)', backdropFilter: 'blur(20px)' } : undefined}>
              {/* Un toque del color de la app: brillo suave del acento arriba. */}
              <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-linear-to-b from-primary/[0.10] via-primary/[0.03] to-transparent" />

              {/* Encabezado */}
              <motion.div {...CONTENT_IN(0.06)} className="relative flex items-center gap-2 pl-3.5 pr-2.5 pt-3 pb-2.5 shrink-0">
                <button type="button" title="Arrastrar para mover · Doble clic para centrar" aria-label="Mover barra"
                  className="cursor-grab active:cursor-grabbing touch-none text-on-surface-variant hover:text-primary px-1"
                  onPointerDown={drag.onPointerDown} onPointerMove={drag.onPointerMove} onLostPointerCapture={drag.onLostPointerCapture}
                  onDoubleClick={() => window.api.send('dock:move', 'reset')}>
                  <svg width="12" height="20" viewBox="0 0 12 20" fill="currentColor" aria-hidden>
                    {[4,10,16].map(y => <g key={y}><circle cx="3" cy={y} r="1.5" /><circle cx="9" cy={y} r="1.5" /></g>)}
                  </svg>
                </button>
                <motion.span className="-my-2.5 -ml-1.5" initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.4, delay: 0.06, ease: EASE_OUT }}>
                  {/* La mascota del widget, sin fondo: mira con la lupa; festeja cuando copiás o pegás. */}
                  <Mascot bare size={44} interactive pose={cheering ? 'listo' : 'buscando'} fallback={
                    <img src="setto-logo.png" alt="" className="w-7 h-7 rounded-[8px] m-2.5 ml-1.5" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
                  } />
                </motion.span>
                {minimal ? (
                  <span className="flex-1 min-w-0 truncate text-[14px] font-semibold tracking-[-0.01em]" title={st.shortcut ? `${st.shortcut} abre y cierra` : undefined}>
                    Setto <span className="ml-1 text-xs font-normal text-on-surface-variant">/ {space?.name ?? 'Personal'}</span>
                  </span>
                ) : (
                  <div className="flex-1 min-w-0 flex items-center gap-1" role="tablist">
                    {visible.map((t) => {
                      const n = lists[t.id].length
                      const on = tab === t.id
                      const Icon = TAB_ICON[t.id]
                      return (
                        <motion.button key={t.id} type="button" layout role="tab" aria-selected={on} onClick={() => setTab(t.id)}
                          title={on ? undefined : t.id === 'bloc' ? 'Bloc: anotador rápido' : `${t.label}${n ? ` (${n})` : ''}`}
                          transition={{ duration: 0.28, ease: EASE_OUT }}
                          className={`relative h-8 flex items-center justify-center gap-1.5 rounded-[9px] transition-colors duration-150 ${
                            on ? 'px-2.5 text-on-surface' : 'w-8 text-on-surface-variant hover:text-on-surface hover:bg-on-surface/[0.05]'}`}>
                          {on && <motion.span layoutId="dock-tab" className="nav-active absolute inset-0 rounded-[9px]" transition={{ duration: 0.28, ease: EASE_OUT }} />}
                          <Icon size={15} weight={on ? 'fill' : 'regular'} className={`relative z-10 shrink-0 ${on ? 'text-primary' : ''}`} />
                          {on && <motion.span layout="position" className="relative z-10 text-[12px] font-medium whitespace-nowrap">{t.label}</motion.span>}
                          {!on && n > 0 && words.length > 0 && (
                            <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-primary text-on-primary text-[9px] font-semibold grid place-items-center">{n}</span>
                          )}
                        </motion.button>
                      )
                    })}
                    <TabsConfig tabs={TABS.map((t) => ({ ...t, icon: TAB_ICON[t.id] }))} order={tabPrefs.order} hidden={tabPrefs.hidden} onChange={saveTabPrefs} />
                  </div>
                )}
                <IslandClock />
                <QuickMenu items={[
                  { icon: LayoutGrid, label: 'Centrar barra arriba', run: () => window.api.send('dock:move', 'reset') },
                  { icon: LayoutGrid, label: glass ? 'Fondo sólido' : 'Fondo translúcido', run: () => {
                    setGlass(!glass)
                    try { localStorage.setItem('dock:glass', glass ? '0' : '1') } catch { /* sesión actual */ }
                  } },
                  { icon: NotebookPen, label: 'Nota rápida', run: () => window.api.send('dock:quick-capture') },
                  { icon: Wallet, label: 'Nuevo gasto', run: () => openMain({ pluginId: 'gastos', action: 'quick-add', payload: {} }) },
                  { icon: ScanText, label: 'Texto de imagen', hint: 'OCR de lo copiado', run: () => {
                    void window.api.invoke<{ ok: boolean; reason?: string }>('clipboard:ocr-image').then((r) => { say(r.ok ? 'Texto copiado: pegalo con Ctrl+V' : r.reason ?? 'No se pudo leer'); void load() })
                  } },
                  { divider: true, icon: ClipboardText, label: 'Abrir Portapapeles', run: () => openMain({ pluginId: 'captures', action: 'text' }) },
                  { icon: KeyRound, label: 'Abrir Claves', run: () => openMain({ pluginId: 'credentials' }) },
                  { icon: Code2, label: 'Abrir Snippets', run: () => openMain({ pluginId: 'snippets' }) },
                  { icon: Toolbox, label: 'Abrir Utilidades', run: () => openMain({ pluginId: 'utilities' }) },
                ]} />
                <IconBtn title={st.pinned ? 'Soltar (se esconde sola)' : 'Fijar abierta'} active={st.pinned} onClick={() => window.api.send('dock:pin', !st.pinned)}>
                  {st.pinned ? <PinOff size={14} weight="fill" /> : <Pin size={14} />}
                </IconBtn>
                <IconBtn title={minimal ? 'Widget completo (pestañas, capturas, snippets…)' : 'Widget compacto'} active={!minimal} onClick={toggleMinimal}>
                  <LayoutGrid size={14} />
                </IconBtn>
                <IconBtn title="Abrir Setto" onClick={() => openMain({ pluginId: 'dashboard' })}><ArrowUpRight size={14} /></IconBtn>
                <IconBtn title="Cerrar (Esc)" onClick={collapse}><X size={14} /></IconBtn>
              </motion.div>

              {minimal ? (
                <motion.div {...CONTENT_IN(0.09)} className="relative flex-1 min-h-0 flex flex-col">
                  <DockMinimal key={space?.dockId} spaceId={space?.dockId ?? 'default'} library={library}
                    openModule={pluginId => openMain({ pluginId })}
                    clips={clips} topCreds={topCreds} allCreds={allCreds} locked={locked}
                    doneKey={pastedKey} doneLabel={DONE_LABEL[doneHow]} flash={flash?.text ?? null}
                    onCopyClip={(id, key) => void copy({ clipId: id }, key)}
                    onPasteClip={(id, key) => void paste({ clipId: id }, key)}
                    onCopyPassword={(c, key) => void copyPassword(c, key)}
                    onCopyUser={(c, key) => void copyUser(c, key)}
                    onOpenCredential={(c) => openCredential(c)}
                    video={copiedVideo && Date.now() - copiedVideo.at < 30 * 60_000 ? copiedVideo : null}
                    onPasteVideo={() => void paste({ current: true }, 'video')}
                    onOpenVideos={() => openMain({ pluginId: 'captures', action: 'videos' })}
                    onDismissVideo={() => setCopiedVideo(null)}
                    onClose={collapse} />
                </motion.div>
              ) : (<>
              {/* Buscador */}
              <motion.div {...CONTENT_IN(0.09)} className="relative px-3.5 shrink-0">
                <Search size={14} className="absolute left-[26px] top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none" />
                <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setActive(0) }} placeholder="Buscar en todo…"
                  onFocus={() => window.api.send('dock:want-focus')}
                  className="w-full h-9 pl-[34px] pr-8 rounded-[10px] bg-on-surface/[0.025] border border-hairline-strong focus:bg-surface focus:border-primary/40 focus:shadow-[0_0_0_3px_rgb(var(--c-primary)/0.12)] outline-hidden text-[13px] text-on-surface placeholder:text-on-surface-variant/70 transition-[background-color,border-color,box-shadow] duration-200" />
                {q && (
                  <button type="button" title="Limpiar" onClick={() => { setQ(''); inputRef.current?.focus() }}
                    className="absolute right-5 top-1/2 -translate-y-1/2 grid place-items-center w-5 h-5 rounded-[5px] text-on-surface-variant hover:bg-on-surface/8">
                    <X size={11} />
                  </button>
                )}
              </motion.div>


              {/* Tarjeta de contenido (como el panel de la ventana principal) */}
              <motion.div {...CONTENT_IN(0.16)} className={`relative flex-1 min-h-0 flex flex-col mx-2 mb-2 rounded-[14px] overflow-hidden ${CARD_SURFACE}`}>
              {!words.length && tab !== 'bloc' && !gallery && (
                <div className="shrink-0">
                  {activeTicket && (
                    <ActiveTicketBar ticket={activeTicket} onJira={() => openJira(activeTicket)}
                      onOpen={() => openMain({ pluginId: 'captures', action: 'ticket', payload: activeTicket })} onClear={() => { setActiveTicket(''); say('Ya no hay ticket en curso') }} />
                  )}
                  {lastClip && (
                    <LastCopiedCard clip={lastClip} activeTicket={activeTicket}
                      onPaste={(text) => void copy({ text })} onOpen={openMain} onError={say}
                      onPinTicket={(t) => { setActiveTicket(t); say(`Trabajando en ${t}: las capturas nuevas se asignan solas`, 3200) }}
                      onDismiss={() => setDismissedClip(lastClip.id)} />
                  )}
                  {tab === 'clips' && <FrequentRow items={frequent} />}
                </div>
              )}
              {/* Para lo que estás usando (SSMS → SQL, Jira → el ticket…) y pagos pendientes */}
              <AnimatePresence initial={false}>
                {!words.length && !gallery && (suggestions.length > 0 || pending > 0) && (
                  <motion.div key="ctx" className="px-3.5 pt-2.5 shrink-0 overflow-hidden"
                    initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.24, ease: EASE_OUT }}>
                    {suggestions.length > 0 && ctx && (
                      <div className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-on-surface-variant/80 mb-1.5">Para {ctx.label}</div>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {pending > 0 && (
                        <button type="button" onClick={() => openMain({ pluginId: 'gastos' })}
                          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[8px] border border-warning/30 text-warning text-[12px] font-medium hover:bg-warning/8 transition-colors">
                          <Wallet size={12} /> {pending} pago{pending === 1 ? '' : 's'} pendiente{pending === 1 ? '' : 's'}
                        </button>
                      )}
                      {suggestions.map((sg) => (
                        <button key={sg.key} type="button" onClick={sg.run} title={sg.hint}
                          className={`inline-flex items-center gap-1.5 h-7 max-w-full px-2.5 rounded-[8px] border text-[12px] transition-colors ${
                            pastedKey === sg.key ? 'border-primary/30 bg-primary/8 text-primary' : 'border-hairline-strong text-on-surface hover:bg-on-surface/[0.04]'}`}>
                          {pastedKey === sg.key ? <Check size={12} /> : <sg.icon size={12} className="text-on-surface-variant shrink-0" />}
                          <span className="truncate">{sg.label}</span>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Buscando: filtrar la búsqueda unificada (copiado + capturas por su texto) */}
              {words.length > 0 && hits && tab === 'clips' && (
                <div className="flex items-center gap-1 px-3.5 pt-2 shrink-0">
                  {SCOPES.map((sc) => {
                    const n = sc.id === 'all' ? hits.length : hits.filter((h) => h.kind === sc.id).length
                    const on = scope === sc.id
                    return (
                      <button key={sc.id} type="button" aria-pressed={on} onClick={() => { setScope(sc.id); setActive(0) }}
                        className={`inline-flex items-center gap-1 h-6 px-2.5 rounded-[7px] border text-[11px] transition-colors ${
                          on ? 'border-primary/30 bg-primary/8 text-primary font-medium' : 'border-hairline-strong text-on-surface-variant hover:text-on-surface hover:bg-on-surface/[0.04]'}`}>
                        {sc.label}<span className="tabular-nums opacity-70">{n}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Lista + vista previa */}
              <div className={`relative flex-1 min-h-0 flex ${sidePreview ? 'flex-row' : 'flex-col'}`} onMouseLeave={leaveList}>
                <div ref={listRef} className={`flex-1 min-w-0 min-h-0 overflow-x-hidden px-2 pt-2 pb-2 ${tab === 'bloc' ? 'flex flex-col overflow-y-hidden' : 'overflow-y-auto'}`}>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div key={tab} className={tab === 'bloc' ? 'flex-1 min-h-0' : undefined}
                      initial={{ opacity: 0, x: tabDir * 12 }} animate={{ opacity: 1, x: 0, transition: { duration: 0.24, ease: EASE_OUT } }}
                      exit={{ opacity: 0, x: tabDir * -12, transition: { duration: 0.12, ease: EASE_IN } }}>
                      {tab === 'bloc' && (
                        <Bloc ref={blocRef} expanded={st.expanded} say={say} openMain={openMain} />
                      )}
                      {tab === 'keys' && locked && (
                        <button type="button" onClick={() => openMain({ pluginId: 'credentials' })}
                          className="w-[calc(100%-8px)] mx-1 mb-1.5 flex items-center gap-2.5 px-3 py-2.5 rounded-[12px] bg-warning/10 text-left hover:bg-warning/15 transition-colors">
                          <Lock size={15} className="text-warning shrink-0" />
                          <span className="flex-1 min-w-0">
                            <span className="block text-[12px] font-medium text-on-surface">Claves bloqueadas con PIN</span>
                            <span className="block text-[11px] text-on-surface-variant">Abrir Setto para desbloquear</span>
                          </span>
                          <ArrowUpRight size={14} className="text-on-surface-variant" />
                        </button>
                      )}
                      {tab === 'bloc' ? null : items.length === 0 ? <Empty tab={tab} searching={words.length > 0} /> : (
                        <motion.div variants={listVariants} initial="hidden" animate="show"
                          className={gallery ? 'grid grid-cols-3 gap-1.5 px-1' : 'flex flex-col gap-px'}>
                          {items.map((item, i) => (
                            <motion.div key={item.key} variants={itemVariants} data-idx={i} onMouseEnter={() => hoverItem(i, item)}>
                              {tab === 'clips' && item.type === 'clip' && groupOf(item.clip) !== (i > 0 && items[i - 1]!.type === 'clip' ? groupOf((items[i - 1] as { clip: ClipView }).clip) : null) && (
                                <div className={`px-2 pb-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-on-surface-variant/70 ${i ? 'pt-2.5' : 'pt-0.5'}`}>{groupOf(item.clip)}</div>
                              )}
                              {item.type === 'hit' ? (
                                <HitRow hit={item.hit} index={i} active={i === safeActive} done={pastedKey === item.key} doneLabel={DONE_LABEL[doneHow]}
                                  onActivate={() => activate(item, false, false, 'copy')} onPaste={() => activate(item)} onCopyOcr={() => copyOcr(item.hit.id, item.key)} />
                              ) : item.type === 'cred' ? (
                                <CredRow cred={item.cred} index={i} active={i === safeActive} done={pastedKey === item.key} locked={locked}
                                  onCopyPassword={() => activate(item)} onCopyUser={() => activate(item, true)} onOpen={() => openCredential(item.cred)} />
                              ) : (
                                <ItemView item={item} index={i} active={i === safeActive} done={pastedKey === item.key} doneLabel={DONE_LABEL[doneHow]}
                                  onActivate={() => activate(item, false, false, item.type === 'ticket' ? 'paste' : 'copy')}
                                  onPaste={item.type === 'ticket' || (item.type === 'snippet' && item.vars) ? undefined : () => activate(item)}
                                  onPin={item.type === 'clip' ? () => void togglePin(item.clip) : undefined}
                                  onRemove={item.type === 'clip' ? () => void removeClip(item.clip) : undefined} />
                              )}
                            </motion.div>
                          ))}
                        </motion.div>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>

                <div className={sidePreview ? 'w-[47%] min-h-0 pt-2 overflow-y-auto hairline-l' : 'contents'}>
                {sidePreview && !preview && <p className="h-full grid place-items-center text-center t-footnote text-on-surface-variant">Pasá el mouse para ver la vista previa</p>}
                <AnimatePresence>
                  {preview && (
                    <Preview key="preview" item={preview}
                      onPaste={(text) => (text === undefined ? activate(preview) : void paste({ text }, preview.key))}
                      onCopy={(text) => (text === undefined ? activate(preview, false, false, 'copy') : void copy({ text }, preview.key))}
                      onOpen={openMain} onError={say}
                      onCopyOcr={preview.type === 'cap' ? () => copyOcr(preview.cap.id) : undefined}
                      onClose={() => setPreviewKey(null)} />
                  )}
                </AnimatePresence>
                </div>
              </div>

              {/* Pie: avisos o ayuda de teclado */}
              <div className="px-3.5 h-9 flex items-center text-[11px] text-on-surface-variant shrink-0 hairline-t overflow-hidden">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span key={flash?.text ?? `hint-${tab}`} className={`flex-1 min-w-0 truncate inline-flex items-center gap-1.5 ${flash ? 'text-on-surface font-medium' : ''}`}
                    initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.16 }}>
                    {flash ? <><Check size={12} className="text-primary shrink-0" /><span className="truncate">{flash.text}</span>
                      {flash.undo && (
                        <button type="button" onClick={() => { const u = flash.undo; setFlash(null); u?.() }}
                          className="ml-auto shrink-0 h-6 px-2.5 rounded-[7px] border border-hairline-strong text-[11px] font-medium text-primary hover:bg-primary/8 transition-colors">
                          Deshacer
                        </button>
                      )}
                    </> : <span className="truncate">{hint}</span>}
                  </motion.span>
                </AnimatePresence>
              </div>
              </motion.div>
              </>)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  )
}

// ── Tarjetas ─────────────────────────────────────────────────────────────────

type How = 'copy' | 'paste'
const DONE_LABEL: Record<How, string> = { copy: 'Copiado', paste: 'Pegado' }

/** Grupo del historial: fijados arriba, después por antigüedad. */
function groupOf(c: ClipView): string {
  if (c.pinned) return 'Fijados'
  if (Date.now() - c.at < 15 * 60_000) return 'Recién'
  return new Date(c.at).toDateString() === new Date().toDateString() ? 'Hoy' : 'Antes'
}

/** Al pasar el mouse: copiar (lo mismo que el clic) y pegar en la app de adelante. */
function CopyPasteBtns({ onCopy, onPaste }: { onCopy: () => void; onPaste?: () => void }): JSX.Element {
  return (
    <>
      <MiniBtn title="Copiar (clic)" onClick={onCopy}><Copy size={13} /></MiniBtn>
      {onPaste && <MiniBtn title="Pegar en la app de adelante (doble clic)" onClick={onPaste}><ClipboardText size={13} /></MiniBtn>}
    </>
  )
}

interface ItemViewProps {
  item: Exclude<Item, { type: 'cred' } | { type: 'hit' }>
  index: number
  active: boolean
  done: boolean
  doneLabel: string
  /** Clic: copiar (o abrir, en tickets) */
  onActivate: () => void
  /** Doble clic: pegar en la app de adelante */
  onPaste?: () => void
  onPin?: () => void
  onRemove?: () => void
}

function rowCls(active: boolean, done: boolean): string {
  return `group relative flex items-center gap-2.5 px-2 py-[7px] rounded-[12px] border cursor-pointer transition-colors duration-150 ${
    done ? 'bg-primary/[0.08] border-primary/20' : active ? 'nav-active' : 'border-transparent hover:bg-on-surface/[0.03]'}`
}

function ItemView({ item, index, active, done, doneLabel, onActivate, onPaste, onPin, onRemove }: ItemViewProps): JSX.Element {
  if (item.type === 'cap') {
    const c = item.cap
    return (
      <motion.button type="button" title={`${c.title}${c.ticket ? ` · ${c.ticket}` : ''}`} draggable
        whileHover={{ y: -2 }} whileTap={{ scale: 0.96 }} transition={POP}
        onDragStart={(e) => { e.preventDefault(); window.api.send('captures:start-drag', [c.id]) }}
        onClick={onActivate} onDoubleClick={onPaste}
        className={`group relative w-full text-left rounded-[12px] overflow-hidden bg-surface border transition-[border-color,box-shadow] ${active ? 'border-primary/50 shadow-sm' : 'border-hairline-strong hover:shadow-sm'}`}>
        <div className="aspect-16/10 bg-surface-container overflow-hidden">
          <img src={thumbUrl(c.file)} alt="" draggable={false} className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.04]" />
        </div>
        <div className="px-2 py-1.5">
          <div className="text-[12px] font-medium text-on-surface truncate">{c.title || 'Captura'}</div>
          <div className="text-[11px] text-on-surface-variant truncate">{[c.ticket, c.app, relTime(c.createdAt)].filter(Boolean).join(' · ')}</div>
        </div>
        {index < 9 && <IndexBadge n={index + 1} className="absolute top-1.5 left-1.5 bg-surface/90" />}
        <DoneOverlay show={done} label={doneLabel} />
      </motion.button>
    )
  }

  let icon: React.ReactNode
  let iconCls = ''
  let title: React.ReactNode
  let meta: string
  let time: string | null = null
  let mono = false
  let extra: React.ReactNode = null

  switch (item.type) {
    case 'clip': {
      const c = item.clip
      const style = KIND_STYLE[c.kind]
      const Icon = c.sensitive ? Lock : style.icon
      icon = <Icon size={14} />
      iconCls = c.sensitive ? 'bg-warning/15 text-warning' : style.cls
      mono = !c.sensitive && (MULTILINE_KINDS.includes(c.kind) || c.kind === 'path' || c.kind === 'guid')
      title = c.sensitive ? (c.masked ?? '••••••') : MULTILINE_KINDS.includes(c.kind) ? c.text.trim() : oneLine(c.text, 160)
      meta = [c.sensitive ? 'Oculto' : KIND_LABEL[c.kind], c.app].filter(Boolean).join(' · ')
      time = relTime(c.at)
      if (c.pinned) extra = <Pin size={11} weight="fill" className="text-primary shrink-0" />
      break
    }
    case 'snippet': {
      icon = <Code2 size={14} />
      iconCls = KIND_STYLE.code.cls
      title = item.snippet.title || 'Sin título'
      meta = item.vars ? 'Tiene variables: se abre para completarlas' : oneLine(item.content, 70)
      break
    }
    case 'ticket': {
      icon = <Ticket size={14} />
      iconCls = KIND_STYLE.ticket.cls
      title = item.ticket
      meta = [item.caps ? `${item.caps} captura${item.caps === 1 ? '' : 's'}` : null, item.copied ? 'copiado' : null].filter(Boolean).join(' · ') || 'Ver capturas'
      break
    }
  }

  // Copiados y snippets se pueden arrastrar como texto a Jira, Teams, un mail… (nunca un secreto).
  const dragText = item.type === 'clip' ? (item.clip.sensitive ? null : item.clip.text) : item.type === 'snippet' && !item.vars ? item.content : null

  return (
    <div role="button" tabIndex={-1} onClick={onActivate} onDoubleClick={onPaste} className={rowCls(active, done)}
      draggable={dragText !== null}
      onDragStart={dragText !== null ? (e) => { e.dataTransfer.setData('text/plain', dragText); e.dataTransfer.effectAllowed = 'copy' } : undefined}
      title={item.type === 'ticket' ? 'Clic: ver sus capturas' : item.type === 'snippet' && item.vars ? 'Clic: completar las variables' : 'Clic copia · doble clic pega · arrastrá para soltarlo en otra app'}>
      {item.type === 'clip' && !item.clip.sensitive && <span aria-hidden className={`absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-full opacity-70 ${KIND_STYLE[item.clip.kind].bar}`} />}
      <span className={`relative grid place-items-center w-8 h-8 rounded-[9px] shrink-0 self-start mt-px transition-colors duration-150 ${active && !done ? ACTIVE_TILE : iconCls}`}>
        <AnimatePresence initial={false} mode="wait">
          {done
            ? <motion.span key="ok" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0 }} transition={POP}><Check size={14} /></motion.span>
            : <motion.span key="ic" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}>{icon}</motion.span>}
        </AnimatePresence>
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-start gap-1">
          <span className={`flex-1 min-w-0 text-on-surface line-clamp-2 wrap-break-word ${mono ? 'font-mono text-[12px] leading-[16px] whitespace-pre-wrap break-all' : 'text-[13px] leading-[18px]'}`}>{title}</span>
          {extra}
        </span>
        <span className="flex items-center gap-2 mt-0.5 text-[11px] leading-[14px] text-on-surface-variant">
          <span className={`truncate ${done ? 'text-primary font-medium' : ''}`}>{done ? doneLabel : meta}</span>
          {time && !done && <span className="ml-auto shrink-0 tabular-nums text-on-surface-variant/70">{time}</span>}
        </span>
      </span>

      {/* Derecha: número para el teclado; al pasar el mouse, acciones. */}
      <span className="shrink-0 flex items-center gap-0.5 min-w-[22px] justify-end">
        {(onPin || onRemove || onPaste) && (
          <span className="hidden group-hover:flex items-center gap-0.5">
            {item.type !== 'ticket' && !(item.type === 'snippet' && item.vars) && <CopyPasteBtns onCopy={onActivate} onPaste={onPaste} />}
            {onPin && item.type === 'clip' && !item.clip.sensitive && (
              <MiniBtn title={item.clip.pinned ? 'Soltar' : 'Fijar (Ctrl+P)'} onClick={onPin}>{item.clip.pinned ? <PinOff size={13} /> : <Pin size={13} />}</MiniBtn>
            )}
            {onRemove && <MiniBtn title="Quitar del historial (Supr)" onClick={onRemove}><Trash2 size={13} /></MiniBtn>}
          </span>
        )}
        {index < 9 && <IndexBadge n={index + 1} className={onPin || onRemove || onPaste ? 'group-hover:hidden' : ''} />}
      </span>
    </div>
  )
}

/** El resultado de búsqueda como copiado/captura (para la vista previa). */
function hitAsItem(h: ClipSearchItem, clips: ClipView[]): Item | null {
  if (h.kind === 'text') {
    const clip = clips.find((c) => c.id === h.id)
    return clip ? { type: 'clip', key: `h:text:${h.id}`, clip } : null
  }
  if (!h.file) return null
  const cap = {
    id: h.id, file: h.file, createdAt: h.at, width: 0, height: 0, bytes: 0, title: h.title ?? '', ticket: h.ticket ?? '', tags: [],
    pinned: !!h.pinned, app: h.app, hasNote: false, ocrState: h.ocrState ?? 'done',
  } satisfies CaptureLite
  return { type: 'cap', key: `h:capture:${h.id}`, cap }
}

/** Resultado de la búsqueda unificada: tipo (o miniatura), el texto que coincidió resaltado y cuándo. */
function HitRow({ hit, index, active, done, doneLabel, onActivate, onPaste, onCopyOcr }: {
  hit: ClipSearchItem; index: number; active: boolean; done: boolean; doneLabel: string
  onActivate: () => void; onPaste: () => void; onCopyOcr: () => void
}): JSX.Element {
  const isCap = hit.kind === 'capture'
  const style = KIND_STYLE[hit.clipKind ?? 'text']
  const Icon = isCap ? Images : style.icon
  const mono = !isCap && !!hit.clipKind && (MULTILINE_KINDS.includes(hit.clipKind) || hit.clipKind === 'path' || hit.clipKind === 'guid')
  const meta = isCap
    ? [hit.field === 'title' ? null : FIELD_LABEL[hit.field], hit.ticket, hit.title && hit.field !== 'title' ? hit.title : hit.app].filter(Boolean).join(' · ')
    : [KIND_LABEL[hit.clipKind ?? 'text'], hit.app].filter(Boolean).join(' · ')
  return (
    <div role="button" tabIndex={-1} onClick={onActivate} onDoubleClick={onPaste} className={rowCls(active, done)}
      title={isCap ? 'Clic copia la imagen · doble clic la pega · Alt+Enter copia su texto' : 'Clic copia · doble clic pega'}>
      {isCap && hit.file ? (
        <span className="relative w-12 h-9 rounded-[8px] overflow-hidden shrink-0 self-start mt-px border border-hairline bg-surface-container">
          <img src={thumbUrl(hit.file)} alt="" draggable={false} className="w-full h-full object-cover object-top" />
          <span className="absolute bottom-0.5 right-0.5 grid place-items-center w-4 h-4 rounded-[4px] bg-surface/90 text-chart-1">
            {done ? <Check size={10} /> : <Icon size={10} />}
          </span>
        </span>
      ) : (
        <span className={`relative grid place-items-center w-8 h-8 rounded-[9px] shrink-0 self-start mt-px transition-colors duration-150 ${active && !done ? ACTIVE_TILE : style.cls}`}>
          {done ? <Check size={14} /> : <Icon size={14} />}
        </span>
      )}
      <span className="flex-1 min-w-0">
        <span className="flex items-start gap-1">
          <span className={`flex-1 min-w-0 text-on-surface line-clamp-2 wrap-break-word ${mono ? 'font-mono text-[12px] leading-[16px] break-all' : 'text-[13px] leading-[18px]'}`}>
            {splitHighlights(hit.snippet, hit.ranges).map((p, i) => (p.hit
              ? <mark key={i} className="bg-primary/15 text-on-surface rounded-[3px] px-px">{p.text}</mark>
              : <span key={i}>{p.text}</span>))}
          </span>
          {hit.pinned && <Pin size={11} weight="fill" className="text-primary shrink-0" />}
        </span>
        <span className="flex items-center gap-2 mt-0.5 text-[11px] leading-[14px] text-on-surface-variant">
          <span className={`truncate ${done ? 'text-primary font-medium' : ''}`}>{done ? doneLabel : meta}</span>
          {!done && <span className="ml-auto shrink-0 tabular-nums text-on-surface-variant/70">{relTime(hit.at)}</span>}
        </span>
      </span>
      <span className="shrink-0 flex items-center gap-0.5 min-w-[22px] justify-end">
        <span className="hidden group-hover:flex items-center gap-0.5">
          <CopyPasteBtns onCopy={onActivate} onPaste={onPaste} />
          {isCap && <MiniBtn title="Copiar el texto de la imagen (Alt+Enter)" onClick={onCopyOcr}><ScanText size={13} /></MiniBtn>}
        </span>
        {index < 9 && <IndexBadge n={index + 1} className="group-hover:hidden" />}
      </span>
    </div>
  )
}

/** Fila de una clave: clic copia la contraseña (o abre Setto si está bloqueada); la contraseña nunca se muestra. */
function CredRow({ cred, index, active, done, locked, onCopyPassword, onCopyUser, onOpen }: {
  cred: CredItem; index: number; active: boolean; done: boolean; locked: boolean
  onCopyPassword: () => void; onCopyUser: () => void; onOpen: () => void
}): JSX.Element {
  const used = cred.lastUsedAt ? relTime(cred.lastUsedAt) : null
  const title = locked ? 'Abrir Setto para desbloquear' : cred.hasPassword ? 'Copiar contraseña (Enter)' : 'Sin contraseña en esta compu: copia el usuario'
  return (
    <div role="button" tabIndex={-1} onClick={onCopyPassword} title={title} className={rowCls(active, done)}>
      <span className={`relative grid place-items-center w-8 h-8 rounded-full shrink-0 text-[11px] font-semibold ${avatarCls(cred.nombre || cred.id)}`}>
        <AnimatePresence initial={false} mode="wait">
          {done
            ? <motion.span key="ok" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0 }} transition={POP}><Check size={14} /></motion.span>
            : <motion.span key="ic" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}>{initials(cred.nombre || '?')}</motion.span>}
        </AnimatePresence>
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] leading-[18px] font-medium text-on-surface">{cred.nombre || 'Sin nombre'}</span>
          {locked && <Lock size={11} className="text-warning shrink-0" />}
        </span>
        <span className="flex items-center gap-2 mt-0.5 text-[11px] leading-[14px] text-on-surface-variant">
          <span className="truncate">{done ? 'Copiado' : cred.usuario || 'Sin usuario'}</span>
          {used && !done && <span className="ml-auto shrink-0 tabular-nums text-on-surface-variant/70">{used}</span>}
        </span>
      </span>
      <span className="shrink-0 flex items-center gap-0.5 min-w-[22px] justify-end">
        <span className="hidden group-hover:flex items-center gap-0.5">
          {locked ? (
            <MiniBtn title="Abrir Setto para desbloquear" onClick={onOpen}><LockOpen size={13} /></MiniBtn>
          ) : (
            <>
              {cred.usuario && <MiniBtn title="Copiar usuario (Shift+Enter)" onClick={onCopyUser}><User size={13} /></MiniBtn>}
              {cred.hasPassword && <MiniBtn title="Copiar contraseña (Enter)" onClick={onCopyPassword}><KeyRound size={13} /></MiniBtn>}
              <MiniBtn title="Ver en Setto" onClick={onOpen}><ArrowUpRight size={13} /></MiniBtn>
            </>
          )}
        </span>
        {index < 9 && <IndexBadge n={index + 1} className="group-hover:hidden" />}
      </span>
    </div>
  )
}

// ── Vista previa ─────────────────────────────────────────────────────────────

function Preview({ item, onPaste, onCopy, onOpen, onError, onClose, onCopyOcr }: {
  item: Item
  /** Sin texto: copiar el ítem tal cual; con texto: copiar ese texto (transformado). */
  onCopy: (text?: string) => void
  /** Captura: copiar el texto de adentro (OCR). */
  onCopyOcr?: () => void
  /** Sin texto: pegar el ítem tal cual; con texto: pegar ese texto (transformado). */
  onPaste: (text?: string) => void
  onOpen: (a: { pluginId: string; action?: string; payload?: unknown }) => void
  onError: (m: string) => void
  onClose: () => void
}): JSX.Element | null {
  if (item.type === 'cred' || item.type === 'hit') return null
  const clip = item.type === 'clip' && !item.clip.sensitive ? item.clip : null
  // Primero las propias del tipo; después las genéricas (sin `for`). Nunca las de otro tipo,
  // y a los identificadores (ticket, link, GUID…) no se les ofrecen genéricas.
  const transforms = clip
    ? transformsFor(clip.kind).filter((t) => (t.for ? t.for.includes(clip.kind) : !ID_KINDS.includes(clip.kind))).slice(0, 4)
    : []
  const actions = clip ? actionsFor(clip.kind, clip.text).slice(0, 3) : item.type === 'ticket' ? actionsFor('ticket', item.ticket).slice(0, 2) : []

  let body: React.ReactNode
  switch (item.type) {
    case 'clip':
      body = item.clip.sensitive
        ? <p className="text-[12px] text-on-surface-variant">Parece una contraseña o token: no se muestra. Se puede pegar igual.</p>
        : <pre className={`text-[12px] leading-[16px] text-on-surface whitespace-pre-wrap wrap-break-word max-h-[150px] overflow-auto ${MULTILINE_KINDS.includes(item.clip.kind) || item.clip.kind === 'path' ? 'font-mono' : 'font-sans'}`}>{item.clip.text}</pre>
      break
    case 'cap':
      body = <img src={thumbUrl(item.cap.file)} alt="" className="w-full max-h-[170px] object-contain rounded-[8px] bg-surface-container" />
      break
    case 'snippet':
      body = <pre className="text-[12px] leading-[16px] font-mono text-on-surface whitespace-pre-wrap wrap-break-word max-h-[150px] overflow-auto">{item.content}</pre>
      break
    case 'ticket':
      body = <p className="text-[12px] text-on-surface-variant">{item.caps ? `${item.caps} captura${item.caps === 1 ? '' : 's'} con este ticket.` : 'Sin capturas todavía.'}</p>
      break
  }

  const direct = item.type === 'ticket' || (item.type === 'snippet' && item.vars)
  const mainLabel = item.type === 'ticket' ? 'Ver capturas' : item.type === 'snippet' && item.vars ? 'Completar' : 'Copiar'
  const runAction = (run: () => Promise<void> | void): void => { Promise.resolve().then(run).catch((e: unknown) => onError(cleanErr(e))) }
  const chip = 'inline-flex items-center gap-1 h-7 px-2.5 rounded-[8px] border border-hairline-strong hover:bg-on-surface/[0.04] text-[11px] text-on-surface transition-colors'

  return (
    <motion.div
      initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1, transition: { duration: 0.3, ease: EASE_OUT } }}
      exit={{ y: 16, opacity: 0, transition: { duration: 0.16, ease: EASE_IN } }}
      className="relative shrink-0 mx-2 mb-2 rounded-[14px] bg-surface border border-hairline-strong shadow-[0_6px_20px_-10px_rgb(0_0_0/0.25)] p-3 flex flex-col gap-2">
      <button type="button" onClick={onClose} title="Cerrar vista previa" className="absolute top-1.5 right-1.5 p-1 rounded-[6px] text-on-surface-variant hover:bg-on-surface/6">
        <X size={12} />
      </button>
      <div className="pr-5">{body}</div>
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={() => (direct ? onPaste() : onCopy())} className="inline-flex items-center gap-1 h-7 px-3 rounded-[8px] bg-primary text-on-primary text-[11px] font-semibold hover:brightness-110">
          {item.type === 'ticket' ? <Images size={12} /> : direct ? <ClipboardText size={12} /> : <Copy size={12} />} {mainLabel}
        </button>
        {!direct && (
          <button type="button" title="Pegar en la app de adelante" onClick={() => onPaste()} className={chip}>
            <ClipboardText size={11} className="text-on-surface-variant" /> Pegar
          </button>
        )}
        {clip && transforms.map((t) => (
          <button key={t.id} type="button" title={`Copiar: ${t.label}`} onClick={() => onCopy(t.apply(clip.text))} className={chip}>
            <Wand2 size={11} className="text-primary" /> {t.label}
          </button>
        ))}
        {actions.map((a) => (
          <button key={a.id} type="button" title={a.label}
            onClick={() => runAction(() => a.run(clip?.text ?? (item.type === 'ticket' ? item.ticket : ''), onOpen))} className={chip}>
            <a.icon size={11} className="text-on-surface-variant" /> {a.label}
          </button>
        ))}
        {item.type === 'cap' && onCopyOcr && (
          <button type="button" title="Copiar el texto de la imagen (Alt+Enter)" onClick={onCopyOcr} className={chip}>
            <ScanText size={11} className="text-on-surface-variant" /> Copiar texto
          </button>
        )}
        {item.type === 'cap' && (
          <button type="button" onClick={() => onOpen({ pluginId: 'captures' })} className={chip}>
            <ExternalLink size={11} className="text-on-surface-variant" /> Abrir en Setto
          </button>
        )}
      </div>
    </motion.div>
  )
}

// ── Piezas chicas ────────────────────────────────────────────────────────────

function IndexBadge({ n, className = '' }: { n: number; className?: string }): JSX.Element {
  return (
    // Mismo aspecto que .kbd-chip, pero con utilidades: .kbd-chip fija display y le ganaría a group-hover:hidden.
    <span className={`grid place-items-center min-w-[18px] h-[18px] px-1 rounded-[5px] border border-hairline-strong bg-surface dark:bg-white/[0.05] text-[10.5px] font-medium tabular-nums text-on-surface-variant ${className}`}>{n}</span>
  )
}

function MiniBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }): JSX.Element {
  return (
    <button type="button" title={title} onClick={(e) => { e.stopPropagation(); onClick() }}
      className="grid place-items-center w-6 h-6 rounded-[6px] text-on-surface-variant hover:text-on-surface hover:bg-on-surface/8">
      {children}
    </button>
  )
}

function DoneOverlay({ show, label }: { show: boolean; label: string }): JSX.Element {
  return (
    <AnimatePresence>
      {show && (
        <motion.span className="absolute inset-0 grid place-items-center bg-primary/70 text-on-primary backdrop-blur-[2px]"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={POP} className="flex flex-col items-center gap-0.5 text-[11px] font-semibold">
            <Check size={18} />{label}
          </motion.span>
        </motion.span>
      )}
    </AnimatePresence>
  )
}

function Kbd({ children }: { children: React.ReactNode }): JSX.Element {
  return <kbd className="kbd-chip">{children}</kbd>
}

function Empty({ tab, searching }: { tab: TabId; searching: boolean }): JSX.Element {
  const text = searching ? 'Sin resultados' : {
    clips: 'Lo que copies aparece acá',
    caps: 'Las capturas (Win+Shift+S) aparecen acá',
    snippets: 'Todavía no hay snippets',
    tickets: 'Los tickets que copies o pongas en capturas aparecen acá',
    keys: 'Las claves que más usás aparecen acá',
    bloc: '',
  }[tab]
  return <p className="text-[12px] text-on-surface-variant px-3 py-8 text-center">{text}</p>
}

function IconBtn({ title, active, onClick, children }: { title: string; active?: boolean; onClick: () => void; children: React.ReactNode }): JSX.Element {
  return (
    <motion.button type="button" title={title} aria-label={title} onClick={onClick} whileTap={{ scale: 0.9 }} transition={POP}
      className={`grid place-items-center w-7 h-7 rounded-[8px] transition-colors ${active ? 'text-primary bg-primary/10' : 'text-on-surface-variant hover:text-on-surface hover:bg-on-surface/[0.05]'}`}>
      {children}
    </motion.button>
  )
}

interface QuickItem { icon: LucideIcon; label: string; hint?: string; divider?: boolean; run: () => void }

/** Acciones rápidas en un menú "+" con nombres (antes eran 7 íconos sueltos). */
function QuickMenu({ items }: { items: QuickItem[] }): JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', esc, true)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true) }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <IconBtn title="Acciones rápidas" active={open} onClick={() => setOpen((v) => !v)}><Plus size={15} /></IconBtn>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" className="ui-menu absolute right-0 top-full mt-1.5 z-30 w-[220px] p-1"
            initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: EASE_OUT }} style={{ transformOrigin: 'top right' }}>
            {items.map((it) => (
              <div key={it.label}>
                {it.divider && <div className="hairline-t my-1 mx-1" role="separator" />}
                <button type="button" role="menuitem" onClick={() => { setOpen(false); it.run() }}
                  className="w-full flex items-center gap-2.5 h-[30px] px-2.5 rounded-[7px] text-left text-[13px] text-on-surface hover:bg-on-surface/[0.07] transition-colors">
                  <it.icon size={14} className="text-on-surface-variant shrink-0" />
                  <span className="flex-1 truncate">{it.label}</span>
                  {it.hint && <span className="text-[11px] text-on-surface-variant/80 shrink-0">{it.hint}</span>}
                </button>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Hora y fecha a la derecha del encabezado, como en la isla de referencia. */
function IslandClock(): JSX.Element {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t) }, [])
  return (
    <span className="shrink-0 flex items-baseline gap-1.5 px-2 select-none" title={now.toLocaleDateString('es-AR', { dateStyle: 'full' })}>
      <span className="text-[13px] font-semibold tabular-nums text-on-surface">{now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
      <span className="text-[11px] text-on-surface-variant">{now.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
    </span>
  )
}

/**
 * La isla plegada: una pastilla negra pegada al borde de arriba, al centro (como la isla
 * dinámica), con la mascota y lo nuevo sin ver. Se ensancha al pasar el mouse; clic o el
 * mouse quieto encima la abre; con copias nuevas rebota y la mascota festeja.
 */
function Pill({ shortcut, unseen, bumpKey }: { shortcut: string | null; unseen: number; bumpKey: number }): JSX.Element {
  const drag = useDockDrag()
  const pill = useAnimationControls()
  const [hover, setHover] = useState(false)
  /** Entró algo copiado: la mascota festeja unos segundos. */
  const [cheer, setCheer] = useState(false)
  /** Cada tanto mira un rato con la lupa, para que no parezca colgada. */
  const [peek, setPeek] = useState(false)
  useEffect(() => {
    let off: ReturnType<typeof setTimeout> | null = null
    const t = setInterval(() => { setPeek(true); off = setTimeout(() => setPeek(false), 5000) }, 40_000)
    return () => { clearInterval(t); if (off) clearTimeout(off) }
  }, [])
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopOpen = (): void => { if (openTimer.current) { clearTimeout(openTimer.current); openTimer.current = null } }
  const armOpen = (): void => { stopOpen(); openTimer.current = setTimeout(() => window.api.send('dock:expand'), HOVER_OPEN_MS) }
  useEffect(() => () => stopOpen(), [])
  useEffect(() => {
    if (!bumpKey) return
    void pill.start({ scaleX: [1, 1.12, 0.97, 1.02, 1], scaleY: [1, 0.9, 1.06, 1], transition: { duration: 0.55 } })
    setCheer(true)
    const t = setTimeout(() => setCheer(false), 5000)
    return () => clearTimeout(t)
  }, [bumpKey, pill])

  return (
    <div className="h-screen w-screen relative select-none">
      <motion.div
        data-dock-handle
        role="button"
        aria-label="Abrir Setto"
        title={`Setto${shortcut ? ` · ${shortcut}` : ''}`}
        className={`absolute left-1/2 top-0 -translate-x-1/2 flex items-center gap-2 pl-1.5 pr-3 rounded-b-[16px] cursor-pointer ${ISLAND_SURFACE} ${ISLAND_SHADOW}`}
        style={{ height: ISLAND_PILL.h, originY: 0 }}
        initial={{ opacity: 0, scale: 0.9, width: ISLAND_PILL.w }}
        animate={{ opacity: 1, scale: 1, width: hover ? ISLAND_PILL.w + 22 : ISLAND_PILL.w }}
        exit={{ opacity: 1, transition: { duration: 0.05 } }}
        transition={{ type: 'spring', stiffness: 420, damping: 30 }}
        onPointerEnter={e => { setHover(true); if (!e.buttons) armOpen() }}
        onPointerDown={e => { stopOpen(); drag.onPointerDown(e) }}
        onPointerMove={e => {
          drag.onPointerMove(e)
          if (!e.buttons && !openTimer.current) armOpen()
        }}
        onLostPointerCapture={drag.onLostPointerCapture}
        onPointerLeave={() => { setHover(false); stopOpen() }}
        onClick={() => { stopOpen(); if (!drag.moved.current) window.api.send('dock:expand') }}
      >
        <motion.span animate={pill} className="flex items-center gap-2 w-full min-w-0">
          <Mascot bare size={30} className="-my-1 shrink-0" pose={cheer ? 'listo' : 'buscando'} paused={!cheer && !peek && !hover} fallback={
            <img src="setto-logo.png" alt="" draggable={false} className="w-[18px] h-[18px] rounded-[5px] mx-1.5" />
          } />
          <span className="flex-1 min-w-0 text-[12px] font-semibold text-white/90 tracking-[-0.01em] truncate">Setto</span>
          {/* Copias y capturas nuevas sin ver: contador neutro (blanco sobre la isla negra) */}
          <AnimatePresence initial={false}>
            {unseen > 0 && (
              <motion.span key="new" title={`${unseen} ${unseen === 1 ? 'cosa nueva' : 'cosas nuevas'} sin ver`}
                className="shrink-0 min-w-[18px] h-[18px] px-1.5 rounded-full bg-white/85 text-[rgb(12_12_15)] text-[10.5px] font-bold leading-[18px] text-center tabular-nums"
                initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={POP}>
                <motion.span key={unseen} className="inline-block" initial={{ y: 5, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>{unseen}</motion.span>
              </motion.span>
            )}
          </AnimatePresence>
          <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-success/80" title="Setto está andando" />
        </motion.span>
      </motion.div>
    </div>
  )
}
