import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from '@phosphor-icons/react'
import { usePop } from '../lib/sound'
import { Button, cx, Mark } from '.'

const EASE = [0.22, 1, 0.36, 1] as const
/** Diálogos abiertos, el último arriba: sólo ese responde a Esc y Tab. */
const stack: symbol[] = []

interface Props {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  width?: number
  /** Si viene, el diálogo es un formulario y Enter lo envía */
  onSubmit?: () => void
  /** Sin relleno en el cuerpo (imágenes, videos) */
  flush?: boolean
  /** Ocupa la ventana, con el título en el marco y sin desplazamiento (editores) */
  full?: boolean
}

export function Modal(p: Props): JSX.Element {
  return createPortal(<AnimatePresence>{p.open && <Dialog key="d" {...p} />}</AnimatePresence>, document.body)
}

/** Marco gris con el logo y el cierre; adentro, una tarjeta para el contenido y otra para los botones. */
function Dialog({ onClose, title, subtitle, children, footer, width = 440, onSubmit, flush, full }: Props): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  usePop()
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const id = Symbol()
    stack.push(id)
    const before = document.activeElement as HTMLElement | null
    const el = ref.current!
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus], [data-body] :is(input, textarea)') ?? el).focus()
    const key = (e: KeyboardEvent): void => {
      if (stack[stack.length - 1] !== id) return
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close.current() }
      if (e.key === 'Tab') {
        const f = [...el.querySelectorAll<HTMLElement>('button, input, textarea, [tabindex="0"]')].filter((x) => !x.hasAttribute('disabled') && x.offsetParent)
        const first = f[0], last = f[f.length - 1]
        if (!first || !last) return
        if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      stack.splice(stack.indexOf(id), 1)
      before?.focus?.()
    }
  }, [])
  const body = full ? (
    <>
      <div className="flex-1 min-h-0 flex flex-col rounded-xl bg-card border border-line overflow-hidden" data-body>{children}</div>
      {footer && <div className="mt-1.5 rounded-xl bg-card border border-line px-3 py-2.5 flex items-center justify-end gap-2 shrink-0">{footer}</div>}
    </>
  ) : (
    <>
      <div className={cx('rounded-xl bg-card border border-line overflow-y-auto min-h-0', flush ? '' : 'px-4 py-4')} data-body>
        <div className={cx('rise', flush && 'px-4 pt-3.5')}>
          <h2 className="text-[16px] leading-6 font-semibold tracking-[-0.01em] break-words">{title}</h2>
          {subtitle && <div className="text-ink-3 mt-0.5">{subtitle}</div>}
        </div>
        {children && <div className="rise mt-4" style={{ ['--i' as string]: 3 }}>{children}</div>}
      </div>
      {footer && <div className="rise mt-1.5 rounded-xl bg-card border border-line px-3 py-2.5 flex items-center justify-end gap-2" style={{ ['--i' as string]: 6 }}>{footer}</div>}
    </>
  )
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-0 z-[60] grid place-items-center p-6 bg-(--scrim) backdrop-blur-[5px]">
      <motion.div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        initial={{ opacity: 0, scale: 0.955, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.975, y: 4 }}
        transition={{ duration: 0.28, ease: EASE }} style={full ? { width: 'min(1500px, 100%)', height: 'calc(100vh - 48px)' } : { width }}
        className="max-w-full max-h-[calc(100vh-48px)] flex flex-col p-1.5 pt-0 rounded-[17px] bg-canvas border border-line shadow-modal outline-none">
        <div className="flex items-center justify-between gap-2.5 h-10 px-1.5 shrink-0">
          <Mark size={24} />
          {full && <><h2 className="font-semibold shrink-0">{title}</h2><span className="flex-1 min-w-0 truncate text-ink-3">{subtitle}</span></>}
          <button type="button" aria-label="Cerrar" onClick={onClose} className="grid place-items-center w-6 h-6 rounded-md bg-card border border-line text-ink-3 hover:text-ink transition-colors"><X size={11} /></button>
        </div>
        {onSubmit
          ? <form className="contents" onSubmit={(e) => { e.preventDefault(); onSubmit() }}>{body}</form>
          : body}
      </motion.div>
    </motion.div>
  )
}

// ── Confirmación ─────────────────────────────────────────────────────────────

interface Ask { title: string; message: string; confirmLabel: string; danger?: boolean; resolve: (ok: boolean) => void }
let show: ((a: Ask) => void) | null = null

export const confirm = (a: Omit<Ask, 'resolve'>): Promise<boolean> =>
  new Promise((resolve) => { if (show) show({ ...a, resolve }); else resolve(false) })

export function ConfirmHost(): JSX.Element {
  const [ask, setAsk] = useState<Ask | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => { show = (a) => { setAsk(a); setOpen(true) }; return () => { show = null } }, [])
  const done = (ok: boolean): void => { setOpen(false); ask?.resolve(ok) }
  return (
    <Modal open={open} onClose={() => done(false)} title={ask?.title ?? ''} subtitle={ask?.message} width={400}
      footer={<>
        <Button onClick={() => done(false)} autoFocus>Cancelar</Button>
        <Button variant={ask?.danger ? 'danger' : 'primary'} onClick={() => done(true)}>{ask?.confirmLabel}</Button>
      </>} />
  )
}
