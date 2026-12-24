import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowsOut, ArrowUUpLeft, CaretDown, CaretUp, Copy, DownloadSimple, Funnel, Key, ListBullets, LockSimple, PencilSimple, Plus, Prohibit, Rows, Trash } from '@phosphor-icons/react'
import { buildApplyScript, cellInput, cellProblem, undoEdits, type CellValue, type EditTarget, type GridEdits } from '../../../src/plugins/sql-runner/edit-script'
import { buildXlsx, isNumericType, toInsertSql } from '../../../src/plugins/sql-runner/export'
import { toCsv, toTsv } from '../../../src/plugins/sql-runner/sql-text'
import { compareCells, prettyValue, toJiraTable, toMarkdownTable } from '../../../src/plugins/sql-runner/sql-tools'
import type { QuerySet } from '../../../src/plugins/sql-runner/types'
import { plural } from '../../lib/format'
import { useActive } from '../../lib/hooks'
import { errText } from '../../lib/ipc'
import { useLook } from '../../lib/look'
import { play } from '../../lib/sound'
import { Button, cx, IconButton, SearchInput } from '../../ui'
import { Modal } from '../../ui/modal'
import { ContextMenu, Menu, type MenuAction } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { CellInput } from './CellInput'
import { Changes, type SaveContext, type SaveState } from './Changes'
import { dropEdits, saving, useEdits, type Editable, type Ref } from './edits'

const OVER = 10
const copyText = (text: string, msg: string): void => { navigator.clipboard.writeText(text).then(() => toast(msg), toastError) }
function download(data: BlobPart, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** Resultado de una consulta. Sólo dibuja las filas a la vista, así 20.000 filas no pesan. */
export function Grid({ set, name, runId, edit, review, lead, tail, more }: { /** Cómo traer más filas cuando no vinieron todas */ more?: MenuAction[]; set: QuerySet; name: string; runId: string; edit?: Editable; review: SaveContext
  /** Qué va en la misma fila que las herramientas: las pestañas del resultado y cómo salió */
  lead?: ReactNode; tail?: ReactNode }): JSX.Element {
  const small = useLook().density === 'compact'
  /** Alto de las filas y del encabezado (nombre de la columna y, debajo, su tipo). */
  const ROW = small ? 26 : 30, HEAD = small ? 38 : 42
  const box = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null)
  const [scroll, setScroll] = useState({ top: 0, height: 400 })
  const [cell, setCell] = useState<{ r: number; c: number } | null>(null)
  const [full, setFull] = useState<{ column: string; value: string; at?: Ref; draft?: string } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; r: number; c: number } | null>(null)

  const target = edit?.target ?? null
  const edits = useEdits(runId, set)
  const [editing, setEditing] = useState<{ r: number; c: number; text: string } | null>(null)
  const typed = useRef('')
  const active = useActive()
  const [state, setState] = useState<SaveState>({ kind: 'edit' })
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [details, setDetails] = useState(false)
  /** Filas recién guardadas: se iluminan un momento. */
  const [lit, setLit] = useState<ReadonlySet<string>>(new Set())
  const busy = state.kind === 'busy'

  // Se filtra y ordena por lo que vino de la base: una fila no salta de lugar mientras se la edita.
  const order = useMemo(() => {
    const t = q.trim().toLowerCase()
    let list = set.rows.map((_, i) => i)
    if (t) list = list.filter((i) => set.rows[i]!.some((v) => v !== null && v.toLowerCase().includes(t)))
    if (sort) list.sort((a, b) => compareCells(set.rows[a]![sort.col] ?? null, set.rows[b]![sort.col] ?? null, set.types[sort.col], sort.dir))
    return list
  }, [set, q, sort])
  const rows = useMemo(() => order.map((i) => { const m = edits.all.updates.get(i); return m ? set.rows[i]!.map((v, c) => (m.has(c) ? m.get(c)! : v)) : set.rows[i]! }), [order, set, edits.all])
  /** Filas dibujadas: las del resultado y, al final, las agregadas. */
  const lines = rows.length + edits.all.inserted.length
  const refAt = (p: { r: number; c: number }): Ref => (p.r < rows.length ? { kind: 'row', i: order[p.r]!, c: p.c } : { kind: 'new', i: p.r - rows.length, c: p.c })
  const widths = useMemo(() => set.columns.map((c, i) => {
    let n = Math.max(c.length, (set.types[i]?.length ?? 0) - 1) + 3
    for (const r of set.rows.slice(0, 60)) n = Math.max(n, Math.min(44, r[i]?.length ?? 4))
    return Math.max(72, Math.round(n * 7.3) + 22)
  }), [set])
  const total = widths.reduce((a, b) => a + b, 0) + 52
  const numeric = useMemo(() => set.types.map(isNumericType), [set])

  useLayoutEffect(() => {
    const el = box.current!
    const measure = (): void => setScroll((s) => ({ ...s, height: el.clientHeight }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => { setCell(null); setEditing(null); if (box.current) box.current.scrollTop = 0 }, [q, sort])

  const from = Math.max(0, Math.floor(scroll.top / ROW) - OVER)
  const to = Math.min(lines, Math.ceil((scroll.top + scroll.height) / ROW) + OVER)
  const value = (p: { r: number; c: number }): string | null => edits.value(refAt(p))

  // ── Edición: todo queda pendiente en pantalla hasta revisarlo y aplicarlo ──
  /** Toma lo escrito; devuelve por qué no sirve, o null. */
  const take = (at: Ref, raw: string): string | null => {
    const prev = edits.value(at), type = set.types[at.c]
    const v = cellInput(raw, prev, type)
    if (v === prev) return null
    const why = cellProblem(v, type)
    if (!why) edits.set(at, v)
    return why
  }
  const startEdit = (p: { r: number; c: number }, first?: string): void => {
    const at = refAt(p), v = edits.value(at)
    if (busy) return
    if (edits.deleted(at)) { toast('Esa fila está marcada para eliminar.', 'info'); return }
    const why = cellProblem(null, set.types[p.c])
    if (why) { toast(why, 'info'); return }
    // Un campo de una línea se comería los saltos: los textos largos se editan en grande.
    if (first === undefined && v !== null && (v.length > 120 || /[\r\n]/.test(v))) { setFull({ column: set.columns[p.c]!, value: v, at, draft: v }); return }
    typed.current = first ?? v ?? ''
    setCell(p); setEditing({ ...p, text: typed.current })
  }
  /** Doble clic antes de saber si la tabla se puede editar: se abre cuando llega la respuesta. */
  const waiting = useRef<{ r: number; c: number } | null>(null)
  const open = (p: { r: number; c: number }): void => { if (!edit) waiting.current = p; else if (target) startEdit(p); else setFull({ column: set.columns[p.c]!, value: value(p) ?? 'NULL' }) }
  const openNow = useRef(open)
  openNow.current = open
  useEffect(() => { const p = waiting.current; waiting.current = null; if (edit && p) openNow.current(p) }, [edit])
  const stop = (): void => { setEditing(null); box.current?.focus({ preventScroll: true }) }
  const saveFull = (): void => {
    if (!full?.at || full.draft === undefined) return
    // El cuadro de texto convierte los saltos de Windows: se devuelven como estaban.
    const text = full.value.includes('\r\n') ? full.draft.replace(/\r?\n/g, '\r\n') : full.draft
    const why = take(full.at, text)
    if (why) toast(why, 'error'); else setFull(null)
  }
  // Si la fila en edición sale de la vista al desplazarse, lo escrito no se pierde.
  useEffect(() => {
    if (!editing || (editing.r >= from && editing.r < to)) return
    const why = take(refAt(editing), typed.current)
    if (why) toast(`No se cambió: ${why}`, 'error')
    setEditing(null)
  })
  const addRow = (): void => {
    const p = { r: rows.length + edits.add(), c: 0 }
    setCell(p)
    requestAnimationFrame(() => { const el = box.current; if (el) { el.scrollTop = el.scrollHeight; el.focus({ preventScroll: true }) } })
  }
  const discard = (): void => {
    const n = edits.count, before = edits.all
    edits.clear(); setCell(null); setDetails(false); setNote(null)
    setState({ kind: 'discarded', count: n, undo: () => { edits.restore(before); setState({ kind: 'edit' }) } })
  }

  // ── Guardar: en el lugar, y el resultado se vuelve a leer sin parpadeo ──
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const keyIn = (t: EditTarget, r: CellValue[]): string => JSON.stringify(t.keyMode === 'all' ? r : t.pk.map((k) => r[t.columns.findIndex((c) => c.toLowerCase() === k.toLowerCase())] ?? null))
  const send = async (what: 'dry' | 'save' | 'undo', from: CellValue[][], e: GridEdits, count: number): Promise<void> => {
    if (!target || saving.has(runId)) return
    const fail = (text: string): void => { play('error'); if (alive.current) { setState({ kind: 'edit' }); if (what === 'undo') toast(`No se pudo deshacer: ${text}`, 'error'); else { setNote({ ok: false, text }); setDetails(true) } } else toast(`No se guardaron los cambios en ${review.where}: ${text}`, 'error') }
    saving.add(runId); setState({ kind: 'busy', what }); setNote(null)
    try {
      const r = await review.run(buildApplyScript(target, from, e), what === 'dry')
      if (!r.ok) { fail(`${r.error ?? 'No se pudo ejecutar.'}${what === 'dry' || r.number != null ? '' : ' Antes de reintentar, volvé a ejecutar la consulta para ver si llegó a guardarse.'}`); return }
      if (what === 'dry') { setState({ kind: 'edit' }); setNote({ ok: true, text: 'Salió bien y se deshizo: todavía no se guardó nada.' }); return }
      dropEdits(runId); play('ok')
      const back = what === 'save' ? undoEdits(target, from, e) : null
      const next = await review.refresh(!alive.current)
      if (!alive.current) return
      edits.clear(); setDetails(false)
      if (!next) { toast(`Guardado en ${review.where}`); review.rerun(); return }
      const keys = new Set([...e.updates].map(([i, m]) => keyIn(target, from[i]!.map((v, c) => (m.has(c) ? m.get(c)! : v)))))
      if (e.inserted.some((m) => m.size)) { const old = new Set(from.map((x) => keyIn(target, x))); const fresh = next.rows.map((x) => keyIn(target, x)).filter((k) => !old.has(k)); if (fresh.length <= count) fresh.forEach((k) => keys.add(k)) }
      setLit(keys)
      setState({ kind: 'saved', count, undone: what === 'undo', undo: back ? () => void send('undo', back.rows, back.edits, count) : undefined })
    } catch (err) { fail(errText(err)) } finally { saving.delete(runId) }
  }
  /** Con solo lectura, en producción o si se elimina algo, primero se muestran los cambios y el segundo Guardar confirma. */
  const save = (): void => {
    if (busy || !target || !edits.count) return
    const look = review.readOnly || review.risky || edits.all.deleted.size > 0 || target.keyMode === 'all'
    if (look && !details) { setDetails(true); return }
    void send('save', set.rows, edits.all, edits.count)
  }
  const goTo = (at: Ref): void => {
    const r = at.kind === 'new' ? rows.length + at.i : order.indexOf(at.i)
    if (r < 0) { toast('Esa fila está oculta por el filtro.', 'info'); return }
    go({ r, c: at.c }, [0, 0]); box.current?.focus({ preventScroll: true })
  }
  useEffect(() => { if (state.kind !== 'saved' && state.kind !== 'discarded') return; const t = setTimeout(() => { setState({ kind: 'edit' }); setLit(new Set()) }, 8000); return () => clearTimeout(t) }, [state])
  useEffect(() => { if (edits.count && (state.kind === 'saved' || state.kind === 'discarded')) setState({ kind: 'edit' }) }, [edits.count, state.kind])
  useEffect(() => { if (!edits.count) { setDetails(false); setNote(null) } }, [edits.count])
  const saveNow = useRef(save), wantSave = useRef(false)
  saveNow.current = save
  // Después de tomar la celda en edición (Ctrl+S dentro de ella).
  useEffect(() => { if (wantSave.current && !editing) { wantSave.current = false; saveNow.current() } })
  const pending = !!target && edits.count > 0
  useEffect(() => {
    if (!pending || !active) return
    const key = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || !e.ctrlKey || e.shiftKey || e.altKey || e.key.toLowerCase() !== 's' || document.querySelector('[role="dialog"]')) return
      e.preventDefault(); saveNow.current()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [pending, active])

  const move = (e: React.KeyboardEvent): void => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && cell && !window.getSelection()?.toString()) { e.preventDefault(); copyText(value(cell) ?? 'NULL', 'Celda copiada'); return }
    if (cell && (e.key === 'Enter' || e.key === 'F2')) { e.preventDefault(); if (e.shiftKey) setFull({ column: set.columns[cell.c]!, value: value(cell) ?? 'NULL' }); else open(cell); return }
    if (target && e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (!busy) edits.undoLast(); return }
    if (e.key === 'Escape' && details) { e.preventDefault(); setDetails(false); return }
    if (cell && target && e.ctrlKey && e.key === '0') { e.preventDefault(); setNull(cell); return }
    if (cell && target && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); startEdit(cell, e.key); return }
    const d = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (!d || !lines) return
    e.preventDefault()
    go(cell ?? { r: 0, c: 0 }, d)
  }
  const setNull = (p: { r: number; c: number }): void => {
    const at = refAt(p), why = cellProblem(null, set.types[p.c])
    if (why) toast(why, 'info'); else if (!busy && !edits.deleted(at)) edits.set(at, null)
  }
  const go = (p: { r: number; c: number }, d: [number, number]): void => {
    const n = { r: Math.max(0, Math.min(lines - 1, p.r + d[0])), c: Math.max(0, Math.min(set.columns.length - 1, p.c + d[1])) }
    setCell(n)
    const el = box.current!, y = n.r * ROW
    if (y < el.scrollTop) el.scrollTop = y
    else if (y + ROW + HEAD > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW + HEAD - el.clientHeight
    const x = 52 + widths.slice(0, n.c).reduce((a, b) => a + b, 0)
    if (x < el.scrollLeft + 52) el.scrollLeft = x - 52
    else if (x + widths[n.c]! > el.scrollLeft + el.clientWidth) el.scrollLeft = x + widths[n.c]! - el.clientWidth
  }
  const file = name.replace(/[^\w-]+/g, '_').slice(0, 40) || 'resultado'
  /** Valores distintos de una columna, listos para un IN (…). */
  const inList = (c: number): string => `(${[...new Set(rows.map((r) => r[c]).filter((v): v is string => v != null))].map((v) => (numeric[c] ? v : `'${v.replace(/'/g, "''")}'`)).join(', ')})`
  const pretty = full && prettyValue(full.value)
  const part = `primeras ${set.rows.length.toLocaleString('es-AR')} de ${set.total.toLocaleString('es-AR')}`

  return (
    <div className="relative h-full flex flex-col min-h-0">
      <div className="flex items-center gap-1.5 pb-2.5">
        {lead}
        {rows.length !== set.rows.length && <span className="shrink-0 text-ink-3 tabular-nums">{rows.length.toLocaleString('es-AR')} de {set.rows.length.toLocaleString('es-AR')}</span>}
        {set.total > set.rows.length && (more?.length
          ? <Menu trigger={(p) => <button type="button" title="El servidor devolvió más filas de las que se muestran. Clic para traer más." className="shrink-0 flex items-center gap-1 h-7 px-1.5 rounded-md text-amber tabular-nums hover:bg-amber-soft" {...p}>{part}<CaretDown size={10} weight="bold" /></button>} items={more} />
          : <span title="El servidor devolvió más filas de las que se muestran" className="shrink-0 text-amber tabular-nums">{part}</span>)}
        {edit?.blocker && <button type="button" title={edit.blocker} onClick={() => toast(edit.blocker!, 'info', { ms: 6000 })} aria-label="No editable: ver por qué" className="fade shrink-0 btn btn-ghost btn-icon"><LockSimple size={14} /></button>}
        {target && <span className="fade shrink-0 flex items-center gap-1 text-ink-3" title="Doble clic, Enter o empezar a escribir para cambiar un valor"><PencilSimple size={12} className="text-accent" />Editable</span>}
        <span className="flex-1" />
        <SearchInput value={q} onChange={setQ} placeholder="Filtrar…" className="w-40 min-w-24" />
        {target && <IconButton icon={Plus} label="Agregar fila" disabled={busy} onClick={addRow} />}
        <Menu trigger={(p) => <button type="button" aria-label="Copiar" title="Copiar" className="btn btn-ghost btn-icon shrink-0" {...p}><Copy size={16} /></button>} items={[
          { label: 'Para Excel', onClick: () => copyText(toTsv(set.columns, rows), 'Copiado para Excel') },
          { label: 'Tabla de Jira', onClick: () => copyText(toJiraTable(set.columns, rows), 'Copiado como tabla de Jira') },
          { label: 'Tabla de Markdown', onClick: () => copyText(toMarkdownTable(set.columns, rows, set.types), 'Copiado como Markdown') },
          { label: 'INSERT', onClick: () => copyText(toInsertSql(target?.table ?? 'Tabla', set.columns, rows, set.types), 'Copiado como INSERT') },
        ]} />
        <Menu trigger={(p) => <button type="button" aria-label="Exportar" title="Exportar" className="btn btn-ghost btn-icon shrink-0" {...p}><DownloadSimple size={16} /></button>} items={[
          { label: 'Excel (.xlsx)', onClick: () => download(buildXlsx(set.columns, rows, set.types), `${file}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') },
          { label: 'CSV', onClick: () => download('\ufeff' + toCsv(set.columns, rows), `${file}.csv`, 'text/csv') },
        ]} />
        {tail}
      </div>
      <div ref={box} role="grid" aria-rowcount={lines + 1} aria-colcount={set.columns.length} tabIndex={0} onKeyDown={move}
        onScroll={(e) => { const top = e.currentTarget.scrollTop; setScroll((s) => (s.top === top ? s : { ...s, top })) }}
        className="flex-1 min-h-0 overflow-auto rounded-lg border border-line outline-none text-[12.5px]">
        <div style={{ width: total, minWidth: '100%' }}>
          <div role="row" style={{ height: HEAD }} className="sticky top-0 z-[2] flex bg-well border-b border-line-strong">
            <span className="sticky left-0 z-[1] w-[52px] shrink-0 bg-well" />
            {set.columns.map((c, i) => (
              <button key={i} role="columnheader" type="button" title={`${c || '(sin nombre)'} · ${set.types[i] ?? ''}`} style={{ width: widths[i] }}
                aria-sort={sort?.col === i ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                onClick={() => setSort((s) => (s?.col !== i ? { col: i, dir: 1 } : s.dir === 1 ? { col: i, dir: -1 } : null))}
                className={cx('shrink-0 flex flex-col justify-center px-2.5 text-left transition-colors hover:bg-hover', numeric[i] && 'items-end')}>
                <span className={cx('max-w-full flex items-center gap-1 font-semibold leading-[17px]', sort?.col === i && 'text-accent')}>{target?.keyMode === 'pk' && target.pk.some((k) => k.toLowerCase() === c.toLowerCase()) && <Key size={11} weight="fill" className="shrink-0 text-accent" aria-label="Clave primaria" />}<span className="truncate">{c || '(sin nombre)'}</span>{sort?.col === i && (sort.dir === 1 ? <CaretUp size={10} weight="bold" /> : <CaretDown size={10} weight="bold" />)}</span>
                <span className="max-w-full truncate font-mono text-[10.5px] leading-[14px] text-ink-3">{set.types[i]}</span>
              </button>
            ))}
          </div>
          <div style={{ height: lines * ROW + (pending || state.kind !== 'edit' ? 72 : 0), position: 'relative' }}>
            <div style={{ transform: `translateY(${from * ROW}px)` }}>
              {Array.from({ length: Math.max(0, to - from) }, (_, k) => {
                const ri = from + k
                const row = refAt({ r: ri, c: 0 })
                const gone = edits.deleted(row), added = row.kind === 'new'
                return (
                  <div key={ri} role="row" aria-rowindex={ri + 2} style={{ height: ROW }} className={cx('group flex border-b border-line', gone ? 'bg-red-soft' : added ? 'bg-green-soft' : 'hover:bg-hover', lit.size > 0 && target && row.kind === 'row' && set.rows[row.i] && lit.has(keyIn(target, set.rows[row.i]!)) && 'just-saved')}>
                    <span className={cx('sticky left-0 z-[1] w-[52px] shrink-0 grid place-items-center text-[11px] tabular-nums', cell?.r === ri ? 'bg-accent-soft text-accent font-semibold' : 'text-ink-3 bg-card group-hover:bg-hover')}>{gone ? <Trash size={12} className="text-red" aria-label="Se va a eliminar" /> : added ? <Plus size={12} className="text-green" aria-label="Fila nueva" /> : ri + 1}</span>
                    {set.columns.map((c, ci) => {
                      const at: Ref = { ...row, c: ci }
                      const v = edits.value(at), changed = edits.changed(at)
                      const on = cell?.r === ri && cell.c === ci
                      if (editing?.r === ri && editing.c === ci) return (
                        <span key={ci} role="gridcell" style={{ width: widths[ci] }} className="shrink-0">
                          <CellInput initial={editing.text} label={c} right={!!numeric[ci]} onText={(t) => { typed.current = t }}
                            onDone={(t, d) => { const why = take(at, t); if (!why) { if (d) { stop(); go({ r: ri, c: ci }, d) } else setEditing(null) } return why }}
                            onSave={() => { wantSave.current = true }}
                            onCancel={(why) => { if (why) { setEditing(null); toast(`No se cambió: ${why}`, 'error') } else stop() }} />
                        </span>
                      )
                      return (
                        <span key={ci} role="gridcell" aria-selected={on} style={{ width: widths[ci], lineHeight: `${ROW - 1}px` }} onMouseDown={() => setCell({ r: ri, c: ci })}
                          title={changed && row.kind === 'row' ? `Antes: ${(set.rows[row.i]?.[ci] ?? 'NULL').slice(0, 200)}` : undefined} onDoubleClick={() => open({ r: ri, c: ci })}
                          onContextMenu={(e) => { e.preventDefault(); setCell({ r: ri, c: ci }); setMenu({ x: e.clientX, y: e.clientY, r: ri, c: ci }) }}
                          className={cx('shrink-0 px-2.5 truncate', numeric[ci] && 'text-right tabular-nums', v === null && 'text-ink-3 italic text-[11.5px]', gone && 'line-through text-ink-3', changed && !gone && !added && 'cell-changed font-medium text-accent', on && 'bg-accent-soft', on && 'rounded-[5px] shadow-[inset_0_0_0_1.5px_var(--accent)]')}>
                          {v === null ? (added && !changed ? 'por defecto' : 'NULL') : v.slice(0, 300)}
                        </span>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
      {target && <Changes edits={edits} target={target} set={set} ctx={review} state={state} note={note} open={details} setOpen={setDetails} room={Math.max(76, Math.min(320, scroll.height - 170))} onSave={save} onTry={() => void send('dry', set.rows, edits.all, edits.count)} onDiscard={discard} onGo={goTo} onClose={() => setState({ kind: 'edit' })} />}
      {menu && <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={[
        ...(target ? [
          { label: 'Editar', icon: PencilSimple, hint: 'Enter', disabled: edits.deleted(refAt(menu)), onClick: () => startEdit(menu) },
          { label: 'Poner NULL', icon: Prohibit, hint: 'Ctrl+0', disabled: edits.deleted(refAt(menu)), onClick: () => setNull(menu) },
          { label: 'Deshacer este cambio', icon: ArrowUUpLeft, disabled: busy || !edits.changed(refAt(menu)), onClick: () => edits.undo(refAt(menu)) },
          { label: menu.r >= rows.length ? 'Quitar la fila nueva' : edits.deleted(refAt(menu)) ? 'No eliminar la fila' : 'Eliminar la fila', icon: Trash, disabled: busy, onClick: () => edits.toggleDelete(refAt(menu)) },
          null,
        ] : []),
        { label: 'Copiar la celda', icon: Copy, hint: 'Ctrl+C', onClick: () => copyText(value(menu) ?? 'NULL', 'Celda copiada') },
        { label: 'Copiar la fila', icon: Rows, onClick: () => copyText(toTsv(set.columns, [set.columns.map((_, c) => value({ r: menu.r, c }))]), 'Fila copiada, con encabezados') },
        { label: 'Copiar la columna para un IN (…)', icon: ListBullets, onClick: () => copyText(inList(menu.c), 'Copiado para un IN') },
        null,
        { label: 'Filtrar por este valor', icon: Funnel, disabled: !value(menu), onClick: () => setQ(value(menu) ?? '') },
        { label: 'Ver el valor completo', icon: ArrowsOut, hint: 'Shift+Enter', onClick: () => setFull({ column: set.columns[menu.c]!, value: value(menu) ?? 'NULL' }) },
      ]} />}
      <Modal open={!!full} onClose={() => setFull(null)} width={640} title={full?.column || 'Valor'} subtitle={full && plural(full.value.length, 'carácter', 'caracteres')}
        onSubmit={full?.draft === undefined ? undefined : saveFull}
        footer={full?.draft !== undefined ? <><Button onClick={() => setFull(null)}>Cancelar</Button><Button variant="primary" type="submit">Listo</Button></> : <><Button onClick={() => setFull(null)}>Cerrar</Button><Button variant="primary" icon={Copy} onClick={() => { copyText(full!.value, 'Valor copiado'); setFull(null) }}>Copiar valor</Button></>}>
        {full?.draft !== undefined ? <textarea autoFocus aria-label={full.column} spellCheck={false} value={full.draft} onChange={(e) => setFull({ ...full, draft: e.target.value })} className="field w-full h-[46vh]! resize-none py-2! font-mono text-[12px] leading-[1.6]" /> :
        <pre className="selectable max-h-[50vh] overflow-auto rounded-[10px] bg-well px-3 py-2.5 font-mono text-[12px] leading-[1.6] whitespace-pre-wrap break-words">{pretty?.text}</pre>}
      </Modal>
    </div>
  )
}
