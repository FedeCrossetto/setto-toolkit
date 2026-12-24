import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, ArrowUUpLeft, CaretUp, CheckCircle, Copy, PencilSimple, Plus, Trash, WarningCircle, X } from '@phosphor-icons/react'
import { buildStatements, type CellValue, type EditTarget } from '../../../src/plugins/sql-runner/edit-script'
import type { QueryResult, QuerySet } from '../../../src/plugins/sql-runner/types'
import { plural } from '../../lib/format'
import { Button, cx, IconButton } from '../../ui'
import { toast, toastError } from '../../ui/toast'
import { ConnDot } from './ConnColor'
import type { Edits, Ref } from './edits'

export interface SaveContext {
  /** "Local · wgdb_000" */
  where: string
  /** Conexión de producción, de cliente o marcada en rojo */
  risky: boolean; color: string | null
  readOnly: boolean
  /** `dry`: corre y se deshace */
  run: (script: string, dry: boolean) => Promise<QueryResult>
  /** Vuelve a leer el resultado sin redibujar la pantalla. `fresh`: como ejecución nueva. */
  refresh: (fresh: boolean) => Promise<QuerySet | null>
  rerun: () => void
}

export type SaveState = { kind: 'edit' } | { kind: 'busy'; what: 'dry' | 'save' | 'undo' } | { kind: 'saved'; count: number; undone?: boolean; undo?: () => void } | { kind: 'discarded'; count: number; undo: () => void }

const EASE = [0.22, 1, 0.36, 1] as const
const show = (v: CellValue): string => (v === null ? 'NULL' : v === '' ? '(vacío)' : v.replace(/\s+/g, ' ').slice(0, 120))
const Old = ({ v }: { v: CellValue }): JSX.Element => <span className="min-w-0 truncate text-ink-3 line-through decoration-ink-3/60">{show(v)}</span>
const New = ({ v }: { v: CellValue }): JSX.Element => <span className={cx('min-w-0 truncate font-medium text-accent', v === null && 'italic')}>{show(v)}</span>

/**
 * Los cambios pendientes, flotando sobre la grilla: qué cambió, deshacer y guardar en el lugar. Se despliega
 * para ver cada cambio (o su SQL) y para confirmar cuando hace falta mirar antes.
 */
export function Changes({ edits, target, set, ctx, state, note, open, setOpen, room, onSave, onTry, onDiscard, onGo, onClose }: {
  edits: Edits; target: EditTarget; set: QuerySet; ctx: SaveContext; state: SaveState; note: { ok: boolean; text: string } | null
  open: boolean; setOpen: (v: boolean) => void
  /** Alto disponible para la lista */
  room: number
  onSave: () => void; onTry: () => void; onDiscard: () => void; onGo: (r: Ref) => void; onClose: () => void
}): JSX.Element {
  const [sql, setSql] = useState(false)
  const n = edits.count, busy = state.kind === 'busy' ? state.what : null
  const saved = state.kind === 'saved' && !n ? state : null
  useEffect(() => { if (!open) setSql(false) }, [open])
  const gone = state.kind === 'discarded' && !n ? state : null
  const visible = n > 0 || !!busy || !!saved || !!gone
  const updated = [...edits.all.updates].filter(([r]) => !edits.all.deleted.has(r)).sort((a, b) => a[0] - b[0])
  const added = edits.all.inserted.map((m, i) => ({ m, i })).filter(({ m }) => m.size)
  const col = (c: number): string => set.columns[c] ?? ''
  const keyOf = (r: number): string => (target.keyMode === 'all' ? `fila ${r + 1}` : target.pk.map((k) => `${k} ${set.rows[r]?.[set.columns.findIndex((c) => c.toLowerCase() === k.toLowerCase())] ?? ''}`).join(' · '))
  const only = n === 1 && updated.length === 1 && updated[0]![1].size === 1 ? { r: updated[0]![0], c: [...updated[0]![1]][0]![0], v: [...updated[0]![1]][0]![1] } : null
  const parts = [updated.length && plural(updated.length, 'fila editada', 'filas editadas'), added.length && plural(added.length, 'nueva', 'nuevas'), edits.all.deleted.size && plural(edits.all.deleted.size, 'para eliminar', 'para eliminar')].filter(Boolean).join(' · ')
  const statements = open && sql ? buildStatements(target, set.rows, edits.all).join('\n') : ''
  const line = 'group/line flex items-center gap-2 min-h-8.5 pl-2.5 pr-1 rounded-lg hover:bg-hover'
  const undo = (label: string, run: () => void): JSX.Element => <IconButton icon={ArrowUUpLeft} label={label} className="h-7! w-7! shrink-0 opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100" disabled={!!busy} onClick={run} />
  const where = <span className="flex items-center gap-1.5 min-w-0"><ConnDot color={ctx.color} /><span className={cx('truncate font-medium', ctx.risky ? 'text-red' : 'text-ink')}>{ctx.where}</span></span>

  return (
    <AnimatePresence>
      {visible && (
        <motion.div key="cambios" role="region" aria-label="Cambios sin guardar" initial={{ opacity: 0, y: 14, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }} transition={{ duration: 0.26, ease: EASE }}
          className={cx('absolute z-[4] inset-x-3 bottom-3 mx-auto flex flex-col rounded-[14px] border border-line-strong bg-card shadow-pop overflow-hidden transition-[max-width] duration-300', open ? 'max-w-[620px]' : 'max-w-[520px]')}>
          <AnimatePresence initial={false}>
            {open && n > 0 && (
              <motion.div key="detalle" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.24, ease: EASE }} className="overflow-hidden">
                <div className="flex items-center gap-2 h-10 pl-3.5 pr-2 border-b border-line">
                  <span className="text-ink-3 shrink-0">Se guarda en</span>{where}
                  <span className="flex-1" />
                  <div role="tablist" aria-label="Cómo ver los cambios" className="inline-flex p-0.5 rounded-lg bg-well shrink-0">
                    {[false, true].map((v) => <button key={String(v)} type="button" role="tab" aria-selected={sql === v} onClick={() => setSql(v)} className={cx('h-6 px-2.5 rounded-md text-[12px] font-medium transition-colors', sql === v ? 'bg-card text-ink shadow-card' : 'text-ink-3 hover:text-ink')}>{v ? 'SQL' : 'Cambios'}</button>)}
                  </div>
                  {sql && <IconButton icon={Copy} label="Copiar el SQL" className="h-7! w-7!" onClick={() => { navigator.clipboard.writeText(statements).then(() => toast('SQL copiado'), toastError) }} />}
                </div>
                <div className="overflow-y-auto p-1.5" style={{ maxHeight: room }}>
                  {sql ? <pre className="selectable px-2.5 py-1.5 font-mono text-[12px] leading-[1.7] whitespace-pre-wrap break-words">{statements}</pre> : (
                    <>
                      {updated.flatMap(([r, m]) => [...m].sort((a, b) => a[0] - b[0]).map(([c, v], k) => (
                        <div key={`${r}-${c}`} className={line}>
                          <PencilSimple size={13} className={cx('shrink-0 text-accent', k > 0 && 'opacity-0')} />
                          <button type="button" className="flex-1 min-w-0 flex items-center gap-2 text-left" onClick={() => onGo({ kind: 'row', i: r, c })}>
                            <span className="w-32 shrink-0 truncate text-ink-3 text-[12px]" title={keyOf(r)}>{k === 0 && keyOf(r)}</span>
                            <span className="shrink-0 max-w-36 truncate">{col(c)}</span>
                            <Old v={set.rows[r]?.[c] ?? null} /><ArrowRight size={11} className="shrink-0 text-ink-3" /><New v={v} />
                          </button>
                          {undo(`Deshacer el cambio de ${col(c)}`, () => edits.undo({ kind: 'row', i: r, c }))}
                        </div>
                      )))}
                      {added.map(({ m, i }) => (
                        <div key={`n${i}`} className={line}>
                          <Plus size={13} className="shrink-0 text-green" />
                          <button type="button" className="flex-1 min-w-0 truncate text-left" onClick={() => onGo({ kind: 'new', i, c: 0 })}><span className="text-green font-medium">Fila nueva</span><span className="text-ink-3"> · {[...m].sort((a, b) => a[0] - b[0]).map(([c, v]) => `${col(c)}: ${show(v)}`).join(', ')}</span></button>
                          {undo('Quitar la fila nueva', () => edits.toggleDelete({ kind: 'new', i, c: 0 }))}
                        </div>
                      ))}
                      {[...edits.all.deleted].sort((a, b) => a - b).map((r) => (
                        <div key={`d${r}`} className={line}>
                          <Trash size={13} className="shrink-0 text-red" />
                          <button type="button" className="flex-1 min-w-0 truncate text-left" onClick={() => onGo({ kind: 'row', i: r, c: 0 })}><span className="text-red font-medium">Eliminar</span><span className="text-ink-3"> · {keyOf(r)}</span></button>
                          {undo('No eliminar la fila', () => edits.toggleDelete({ kind: 'row', i: r, c: 0 }))}
                        </div>
                      ))}
                    </>
                  )}
                </div>
                {(note || target.keyMode === 'all' || ctx.readOnly) && (
                  <div className="flex flex-col gap-1.5 px-3.5 pb-2.5">
                    {note && <p role="status" className={cx('fade flex gap-2 rounded-lg px-2.5 py-1.5 break-words', note.ok ? 'bg-green-soft text-green' : 'bg-red-soft text-red')}>{note.ok ? <CheckCircle size={15} className="shrink-0 mt-px" /> : <WarningCircle size={15} className="shrink-0 mt-px" />}<span className="min-w-0 selectable">{note.text}</span></p>}
                    {target.keyMode === 'all' && <p className="text-[12px] text-amber">La tabla no tiene clave primaria: si hay dos filas iguales, no se guarda.</p>}
                    {ctx.readOnly && <p className="text-[12px] text-ink-3">La pestaña sigue en «Solo lectura»: se guarda esto y nada más.</p>}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          <div className="flex items-center gap-1.5 h-12 pl-3.5 pr-2">
            {gone ? (
              <>
                <Trash size={15} className="shrink-0 text-ink-3" />
                <span role="status" className="flex-1 min-w-0 truncate">{plural(gone.count, 'cambio descartado', 'cambios descartados')}</span>
                <Button variant="ghost" icon={ArrowUUpLeft} onClick={gone.undo}>Deshacer</Button>
                <IconButton icon={X} label="Cerrar el aviso" onClick={onClose} />
              </>
            ) : saved ? (
              <>
                <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 520, damping: 22 }} className="shrink-0 text-green"><CheckCircle size={18} weight="fill" /></motion.span>
                <span role="status" className="flex-1 min-w-0 truncate"><span className="font-medium">{saved.undone ? 'Volvió a como estaba' : saved.count === 1 ? 'Guardado' : `${saved.count} cambios guardados`}</span><span className="text-ink-3"> en {ctx.where}</span></span>
                {saved.undo && <Button variant="ghost" icon={ArrowUUpLeft} onClick={saved.undo}>Deshacer</Button>}
                <IconButton icon={X} label="Cerrar el aviso" onClick={onClose} />
              </>
            ) : (
              <>
                <button type="button" aria-expanded={open} title={open ? 'Ocultar los cambios' : 'Ver los cambios'} onClick={() => setOpen(!open)} className="flex-1 min-w-0 h-full flex items-center gap-2 text-left">
                  <span className="grid place-items-center min-w-5 h-5 px-1.5 rounded-full bg-ink text-card text-[11.5px] font-semibold tabular-nums shrink-0">{n}</span>
                  {only && !open ? <><span className="shrink-0 max-w-32 truncate text-ink-3">{col(only.c)}</span><Old v={set.rows[only.r]?.[only.c] ?? null} /><ArrowRight size={11} className="shrink-0 text-ink-3" /><New v={only.v} /></> : <span className="truncate">{parts}</span>}
                  <CaretUp size={11} className={cx('shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
                </button>
                {open && <Button variant="ghost" disabled={!!busy} title="Ejecuta los cambios y los deshace, para ver si dan error" onClick={onTry}>{busy === 'dry' ? 'Probando…' : 'Probar'}</Button>}
                <IconButton icon={ArrowUUpLeft} label="Deshacer lo último (Ctrl+Z)" disabled={!!busy || !edits.canUndo} onClick={edits.undoLast} />
                <IconButton icon={Trash} label="Descartar todo" disabled={!!busy} onClick={onDiscard} />
                <Button variant={ctx.risky && open ? 'danger' : 'accent'} title="Ctrl+S" disabled={!!busy} onClick={onSave}>{busy === 'save' || busy === 'undo' ? <><span className="spin w-3 h-3 rounded-full border-[1.5px] border-current border-t-transparent" />Guardando…</> : 'Guardar'}</Button>
              </>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
