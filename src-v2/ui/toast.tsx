import { useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle, Info, WarningCircle } from '@phosphor-icons/react'
import { errText } from '../lib/ipc'
import { play } from '../lib/sound'

type Kind = 'ok' | 'error' | 'info'
interface Toast { id: number; text: string; kind: Kind; action?: { label: string; run: () => void } }

let list: Toast[] = []
let seq = 0
const subs = new Set<() => void>()
const emit = (next: Toast[]): void => { list = next; subs.forEach((f) => f()) }
export const dismiss = (id: number): void => emit(list.filter((t) => t.id !== id))

export function toast(text: string, kind: Kind = 'ok', opts: { action?: Toast['action']; ms?: number } = {}): number {
  const id = ++seq
  // Los avisos informativos no suenan.
  if (kind === 'error') play('error')
  else if (kind === 'ok') play(/copiad/i.test(text) ? 'copy' : 'ok')
  emit([...list, { id, text, kind, action: opts.action }].slice(-3))
  setTimeout(() => dismiss(id), opts.ms ?? (kind === 'error' ? 6000 : 2400))
  return id
}
export const toastError = (e: unknown): void => { toast(errText(e), 'error') }

// ── Borrar con «Deshacer» ────────────────────────────────────────────────────
// El ítem se oculta al instante y se borra de verdad cuando vence el aviso (o al cerrar la app).

const UNDO_MS = 6000
let hidden: ReadonlySet<string> = new Set()
const pending = new Map<string, () => void>()
const hideSubs = new Set<() => void>()
const setHidden = (next: Set<string>): void => { hidden = next; hideSubs.forEach((f) => f()) }

/** Ids borrados que todavía se pueden deshacer: las listas no los muestran. */
export const useHidden = (): ReadonlySet<string> =>
  useSyncExternalStore((f) => { hideSubs.add(f); return () => { hideSubs.delete(f) } }, () => hidden)

export function removeWithUndo(id: string, text: string, commit: () => Promise<unknown>): void {
  if (pending.has(id)) return
  setHidden(new Set(hidden).add(id))
  play('remove')
  const show = (): void => { const n = new Set(hidden); n.delete(id); setHidden(n) }
  const run = (): void => {
    if (!pending.delete(id)) return
    clearTimeout(timer)
    commit().catch((e) => { show(); toastError(e) })
  }
  const timer = setTimeout(run, UNDO_MS)
  pending.set(id, run)
  const t = toast(text, 'info', { ms: UNDO_MS, action: { label: 'Deshacer', run: () => {
    if (!pending.delete(id)) return
    clearTimeout(timer); show(); dismiss(t); play('undo')
  } } })
}
window.addEventListener('beforeunload', () => { for (const run of [...pending.values()]) run() })

const ICON = { ok: CheckCircle, error: WarningCircle, info: Info }
const COLOR = { ok: 'text-green', error: 'text-red', info: 'text-ink-3' }

export function ToastHost(): JSX.Element {
  const items = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => list)
  return createPortal(
    <div role="status" aria-live="polite" className="fixed z-[90] bottom-5 inset-x-0 flex flex-col items-center gap-2 pointer-events-none">
      <AnimatePresence initial={false}>
        {items.map((t) => {
          const I = ICON[t.kind]
          return (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-auto flex items-center gap-2 max-w-[520px] min-h-10 pl-3 pr-3 py-2 rounded-[11px] bg-card border border-line shadow-pop">
              <I size={16} weight="fill" className={`${COLOR[t.kind]} shrink-0`} />
              <span className="break-words min-w-0">{t.text}</span>
              {t.action && <button type="button" onClick={t.action.run} className="ml-1 font-medium text-blue hover:underline">{t.action.label}</button>}
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>, document.body)
}
