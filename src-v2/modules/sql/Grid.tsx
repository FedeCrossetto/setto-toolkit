import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CaretDown, CaretUp, Copy, DownloadSimple } from '@phosphor-icons/react'
import { buildXlsx, isNumericType, toInsertSql } from '../../../src/plugins/sql-runner/export'
import { toCsv, toTsv } from '../../../src/plugins/sql-runner/sql-text'
import { compareCells, prettyValue, toJiraTable, toMarkdownTable } from '../../../src/plugins/sql-runner/sql-tools'
import type { QuerySet } from '../../../src/plugins/sql-runner/types'
import { plural } from '../../lib/format'
import { Button, cx, SearchInput } from '../../ui'
import { Modal } from '../../ui/modal'
import { Menu } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'

const ROW = 30
const OVER = 10
const copyText = (text: string, msg: string): void => { navigator.clipboard.writeText(text).then(() => toast(msg), toastError) }
function download(data: BlobPart, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** Resultado de una consulta. Sólo dibuja las filas a la vista, así 20.000 filas no pesan. */
export function Grid({ set, name }: { set: QuerySet; name: string }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null)
  const [scroll, setScroll] = useState({ top: 0, height: 400 })
  const [cell, setCell] = useState<{ r: number; c: number } | null>(null)
  const [full, setFull] = useState<{ column: string; value: string } | null>(null)

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    let list = t ? set.rows.filter((r) => r.some((v) => v !== null && v.toLowerCase().includes(t))) : set.rows
    if (sort) list = [...list].sort((a, b) => compareCells(a[sort.col] ?? null, b[sort.col] ?? null, set.types[sort.col], sort.dir))
    return list
  }, [set, q, sort])
  const widths = useMemo(() => set.columns.map((c, i) => {
    let n = c.length + 3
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
  useEffect(() => { setCell(null); if (box.current) box.current.scrollTop = 0 }, [set, q, sort])

  const from = Math.max(0, Math.floor(scroll.top / ROW) - OVER)
  const to = Math.min(rows.length, Math.ceil((scroll.top + scroll.height) / ROW) + OVER)
  const value = (p: { r: number; c: number }): string | null => rows[p.r]?.[p.c] ?? null

  const move = (e: React.KeyboardEvent): void => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && cell && !window.getSelection()?.toString()) { e.preventDefault(); copyText(value(cell) ?? 'NULL', 'Celda copiada'); return }
    if (e.key === 'Enter' && cell) { e.preventDefault(); setFull({ column: set.columns[cell.c]!, value: value(cell) ?? 'NULL' }); return }
    const d = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (!d || !rows.length) return
    e.preventDefault()
    const n = { r: Math.max(0, Math.min(rows.length - 1, (cell?.r ?? 0) + d[0])), c: Math.max(0, Math.min(set.columns.length - 1, (cell?.c ?? 0) + d[1])) }
    setCell(n)
    const el = box.current!, y = n.r * ROW
    if (y < el.scrollTop) el.scrollTop = y
    else if (y + ROW * 2 > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW * 2 - el.clientHeight
    const x = 52 + widths.slice(0, n.c).reduce((a, b) => a + b, 0)
    if (x < el.scrollLeft + 52) el.scrollLeft = x - 52
    else if (x + widths[n.c]! > el.scrollLeft + el.clientWidth) el.scrollLeft = x + widths[n.c]! - el.clientWidth
  }
  const file = name.replace(/[^\w-]+/g, '_').slice(0, 40) || 'resultado'
  const pretty = full && prettyValue(full.value)

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="flex items-center gap-2 pb-2">
        <SearchInput value={q} onChange={setQ} placeholder="Filtrar filas…" className="w-56" />
        <span className="text-ink-3 tabular-nums">
          {rows.length !== set.rows.length ? `${rows.length.toLocaleString('es-AR')} de ` : ''}{plural(set.rows.length, 'fila', 'filas')}
          {set.total > set.rows.length && <span className="text-amber"> · el servidor devolvió {set.total.toLocaleString('es-AR')}, se muestran las primeras</span>}
        </span>
        <span className="flex-1" />
        <Menu trigger={(p) => <Button {...p} icon={Copy}>Copiar</Button>} items={[
          { label: 'Para Excel', onClick: () => copyText(toTsv(set.columns, rows), 'Copiado para Excel') },
          { label: 'Tabla de Jira', onClick: () => copyText(toJiraTable(set.columns, rows), 'Copiado como tabla de Jira') },
          { label: 'Tabla de Markdown', onClick: () => copyText(toMarkdownTable(set.columns, rows, set.types), 'Copiado como Markdown') },
          { label: 'INSERT', onClick: () => copyText(toInsertSql('Tabla', set.columns, rows, set.types), 'Copiado como INSERT') },
        ]} />
        <Menu trigger={(p) => <Button {...p} icon={DownloadSimple}>Exportar</Button>} items={[
          { label: 'Excel (.xlsx)', onClick: () => download(buildXlsx(set.columns, rows, set.types), `${file}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') },
          { label: 'CSV', onClick: () => download('\ufeff' + toCsv(set.columns, rows), `${file}.csv`, 'text/csv') },
        ]} />
      </div>
      <div ref={box} role="grid" aria-rowcount={rows.length + 1} aria-colcount={set.columns.length} tabIndex={0} onKeyDown={move}
        onScroll={(e) => { const top = e.currentTarget.scrollTop; setScroll((s) => (s.top === top ? s : { ...s, top })) }}
        className="flex-1 min-h-0 overflow-auto rounded-lg border border-line outline-none text-[12.5px]">
        <div style={{ width: total, minWidth: '100%' }}>
          <div role="row" className="sticky top-0 z-[2] flex h-[30px] bg-well text-ink-3 font-medium">
            <span className="sticky left-0 z-[1] w-[52px] shrink-0 bg-well border-r border-line" />
            {set.columns.map((c, i) => (
              <button key={i} role="columnheader" type="button" title={`${c || '(sin nombre)'} · ${set.types[i] ?? ''}`} style={{ width: widths[i] }}
                aria-sort={sort?.col === i ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                onClick={() => setSort((s) => (s?.col !== i ? { col: i, dir: 1 } : s.dir === 1 ? { col: i, dir: -1 } : null))}
                className="shrink-0 flex items-center gap-1 px-2.5 border-r border-line hover:text-ink">
                <span className="truncate">{c || '(sin nombre)'}</span>{sort?.col === i && (sort.dir === 1 ? <CaretUp size={10} /> : <CaretDown size={10} />)}
              </button>
            ))}
          </div>
          <div style={{ height: rows.length * ROW, position: 'relative' }}>
            <div style={{ transform: `translateY(${from * ROW}px)` }}>
              {rows.slice(from, to).map((r, k) => {
                const ri = from + k
                return (
                  <div key={ri} role="row" aria-rowindex={ri + 2} style={{ height: ROW }} className="group flex border-b border-line hover:bg-hover">
                    <span className="sticky left-0 z-[1] w-[52px] shrink-0 grid place-items-center text-[11px] text-ink-3 tabular-nums bg-card group-hover:bg-hover border-r border-line">{ri + 1}</span>
                    {set.columns.map((c, ci) => {
                      const v = r[ci] ?? null
                      const on = cell?.r === ri && cell.c === ci
                      return (
                        <span key={ci} role="gridcell" aria-selected={on} style={{ width: widths[ci] }} onMouseDown={() => setCell({ r: ri, c: ci })}
                          onDoubleClick={() => setFull({ column: c, value: v ?? 'NULL' })}
                          className={cx('shrink-0 px-2.5 leading-[29px] truncate border-r border-line', numeric[ci] && 'text-right tabular-nums', v === null && 'text-ink-3 italic', on && 'bg-blue-soft shadow-[inset_0_0_0_1.5px_var(--blue)]')}>
                          {v === null ? 'NULL' : v.slice(0, 300)}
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
      <Modal open={!!full} onClose={() => setFull(null)} width={640} title={full?.column || 'Valor'} subtitle={full && plural(full.value.length, 'carácter', 'caracteres')}
        footer={<><Button onClick={() => setFull(null)}>Cerrar</Button><Button variant="primary" icon={Copy} onClick={() => { copyText(full!.value, 'Valor copiado'); setFull(null) }}>Copiar valor</Button></>}>
        <pre className="selectable max-h-[50vh] overflow-auto rounded-[10px] bg-well px-3 py-2.5 font-mono text-[12px] leading-[1.6] whitespace-pre-wrap break-words">{pretty?.text}</pre>
      </Modal>
    </div>
  )
}
