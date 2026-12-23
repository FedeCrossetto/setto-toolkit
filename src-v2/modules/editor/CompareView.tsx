import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { unfoldAll } from '@codemirror/language'
import { RangeSetBuilder, StateEffect, StateField, type Extension, type Text } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowsLeftRight, ArrowUp, Check, FolderOpen, SlidersHorizontal, X } from '@phosphor-icons/react'
import { copyChunk, diffChunks, diffInline, type Chunk } from '../../../src/plugins/file-editor/compare'
import { plural } from '../../lib/format'
import { useActive } from '../../lib/hooks'
import { codeLine, useLook } from '../../lib/look'
import { play } from '../../lib/sound'
import { cx, IconButton } from '../../ui'
import { Menu, Select } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { CodeView } from './CodeView'
import { apply, closeTab, dirName, ed, openDialog, setSide, useEditor, type Compare, type Doc } from './docs'
import { parts, wrapExt } from './setup'

type Side = 'a' | 'b'
const PAD = 10
/** Hasta este largo se marcan las palabras que cambian; en tramos enormes alcanza con la línea. */
const INLINE_LINES = 400
const INLINE_CHARS = 2000

const setDeco = StateEffect.define<DecorationSet>()
const field = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (v, tr) => { v = v.map(tr.changes); for (const e of tr.effects) if (e.is(setDeco)) v = e.value; return v },
  provide: (f) => EditorView.decorations.from(f),
})
/** Hueco a rayas que empareja las líneas de los dos lados. */
class Gap extends WidgetType {
  constructor(readonly px: number) { super() }
  eq(o: Gap): boolean { return o.px === this.px }
  get estimatedHeight(): number { return this.px }
  toDOM(): HTMLElement { const d = document.createElement('div'); d.className = 'cm-gap'; d.style.height = `${this.px}px`; return d }
  ignoreEvent(): boolean { return false }
}
const LINE = { a: Decoration.line({ class: 'cm-diff-a' }), b: Decoration.line({ class: 'cm-diff-b' }) }
const WORD = { a: Decoration.mark({ class: 'cm-word-a' }), b: Decoration.mark({ class: 'cm-word-b' }) }

function decorate(doc: Text, other: Text, side: Side, chunks: Chunk[], LH: number): DecorationSet {
  const o: Side = side === 'a' ? 'b' : 'a'
  const out = new RangeSetBuilder<Decoration>()
  for (const c of chunks) {
    const [from, to] = c[side], [of, ot] = c[o]
    const n = to - from, m = ot - of
    for (let i = 0; i < n; i++) {
      const line = doc.line(from + i + 1)
      out.add(line.from, line.from, LINE[side])
      if (i < m && n <= INLINE_LINES && line.length <= INLINE_CHARS) {
        const t = other.line(of + i + 1).text
        if (t.length > INLINE_CHARS || !t.trim() || !line.text.trim()) continue
        const marks = (side === 'a' ? diffInline(line.text, t) : diffInline(t, line.text))[side]
        // Si cambió casi todo, la línea entera ya lo dice.
        if (marks.reduce((s, [x, y]) => s + y - x, 0) > line.length * 0.8) continue
        for (const [x, y] of marks) out.add(line.from + x, line.from + y, WORD[side])
      }
    }
    if (m > n) {
      const gap = new Gap((m - n) * LH)
      if (to < doc.lines) { const p = doc.line(to + 1).from; out.add(p, p, Decoration.widget({ widget: gap, block: true, side: -1 })) }
      else out.add(doc.length, doc.length, Decoration.widget({ widget: gap, block: true, side: 1 }))
    }
  }
  return out.finish()
}

export function CompareView({ c }: { c: Compare }): JSX.Element | null {
  useEditor()
  const a = ed.docs.get(c.a), b = ed.docs.get(c.b)
  return a && b ? <Pair key={`${c.id}-${a.id}-${b.id}`} c={c} a={a} b={b} /> : null
}

const opts = { ignoreSpace: false, ignoreCase: false }

function Pair({ c, a, b }: { c: Compare; a: Doc; b: Doc }): JSX.Element {
  const active = useActive()
  /** Alto de línea fijo en la comparación (`.cmp` en styles.css): así los huecos miden justo lo que falta. */
  const LH = codeLine(useLook().code)
  const [views, setViews] = useState<{ a: EditorView | null; b: EditorView | null }>({ a: null, b: null })
  const [chunks, setChunks] = useState<Chunk[] | null>(null)
  const [o, setO] = useState(opts)
  const [cur, setCur] = useState(-1)
  const [box, setBox] = useState({ top: 0, h: 0 })
  const extra = useMemo<Extension>(() => field, [])
  const jumped = useRef(false)
  const docs = { a, b }
  const textA = a.state.doc, textB = b.state.doc

  // Sin ajuste de línea ni pliegues: las líneas de los dos lados tienen que medir lo mismo.
  useEffect(() => {
    for (const d of [a, b]) apply(d, { effects: parts.wrap.reconfigure(wrapExt(false)) })
    return () => { for (const d of [a, b]) if (ed.docs.has(d.id)) apply(d, { effects: parts.wrap.reconfigure(wrapExt(d.wrap)) }) }
  }, [a, b])
  useEffect(() => { if (views.a) unfoldAll(views.a); if (views.b) unfoldAll(views.b) }, [views])

  // Las diferencias se recalculan al dejar de escribir un instante.
  useEffect(() => {
    if (!views.a || !views.b) return
    const run = (): void => {
      const list = diffChunks(textA.toJSON(), textB.toJSON(), o)
      views.a!.dispatch({ effects: setDeco.of(decorate(textA, textB, 'a', list, LH)) })
      views.b!.dispatch({ effects: setDeco.of(decorate(textB, textA, 'b', list, LH)) })
      setChunks((prev) => { if (prev?.length && !list.length) play('done'); return list })
    }
    if (!jumped.current) { run(); return }
    const t = setTimeout(run, 140)
    return () => clearTimeout(t)
  }, [textA, textB, o, views, LH])

  /** Fila de cada diferencia contando los huecos: es la misma de los dos lados. */
  const rows = useMemo(() => {
    let extraA = 0, total = 0
    const list = (chunks ?? []).map((k) => {
      const n = k.a[1] - k.a[0], m = k.b[1] - k.b[0], row = k.a[0] + extraA, size = Math.max(n, m)
      extraA += size - n
      return { row, size }
    })
    total = textA.lines + extraA
    return { list, total }
  }, [chunks, textA])

  // Los dos lados se desplazan juntos.
  useEffect(() => {
    const va = views.a, vb = views.b
    if (!va || !vb) return
    const link = (from: EditorView, to: EditorView) => (): void => {
      const s = from.scrollDOM, t = to.scrollDOM
      if (Math.abs(t.scrollTop - s.scrollTop) > 0.5) t.scrollTop = s.scrollTop
      if (Math.abs(t.scrollLeft - s.scrollLeft) > 0.5) t.scrollLeft = s.scrollLeft
      setBox((x) => (x.top === s.scrollTop && x.h === s.clientHeight ? x : { top: s.scrollTop, h: s.clientHeight }))
    }
    const fa = link(va, vb), fb = link(vb, va)
    va.scrollDOM.addEventListener('scroll', fa); vb.scrollDOM.addEventListener('scroll', fb)
    const ro = new ResizeObserver(fa)
    ro.observe(va.scrollDOM)
    return () => { va.scrollDOM.removeEventListener('scroll', fa); vb.scrollDOM.removeEventListener('scroll', fb); ro.disconnect() }
  }, [views])

  const jump = useCallback((i: number): void => {
    const r = rows.list[i], k = chunks?.[i]
    if (!r || !k || !views.a || !views.b) return
    setCur(i)
    for (const [v, at] of [[views.a, k.a[0]], [views.b, k.b[0]]] as const) v.dispatch({ selection: { anchor: v.state.doc.line(Math.min(at + 1, v.state.doc.lines)).from } })
    const s = views.a.scrollDOM
    s.scrollTop = Math.max(0, r.row * LH + PAD - Math.max(40, (s.clientHeight - r.size * LH) / 2))
  }, [rows, chunks, views, LH])
  // Al abrir, la primera diferencia ya está a la vista.
  useEffect(() => {
    if (jumped.current || !chunks || !views.a) return
    jumped.current = true
    const t = requestAnimationFrame(() => { if (chunks.length) jump(0) })
    return () => cancelAnimationFrame(t)
  }, [chunks, views, jump])

  const count = chunks?.length ?? 0
  const at = Math.min(cur, count - 1)
  const step = (dir: 1 | -1): void => { if (count) jump((at + dir + count) % count) }
  const copy = (to: Side, i = at): void => {
    const from: Side = to === 'a' ? 'b' : 'a', k = chunks?.[i]
    if (!k) return
    if (docs[to].readOnly) { toast(`${docs[to].name} es sólo para leer`, 'info'); return }
    // `chunks` puede ser de hace un instante, si se acaba de escribir.
    if (JSON.stringify(diffChunks(textA.toJSON(), textB.toJSON(), o)[i]) !== JSON.stringify(k)) return
    apply(docs[to], { changes: copyChunk(docs[from].state.doc, k[from], docs[to].state.doc, k[to]), userEvent: 'input.copy-chunk' })
    setCur(i)
    play('pop')
  }
  const copyAll = (to: Side): void => {
    if (docs[to].readOnly) { toast(`${docs[to].name} es sólo para leer`, 'info'); return }
    const from = docs[to === 'a' ? 'b' : 'a'].state.doc, d = docs[to]
    apply(d, { changes: { from: 0, to: d.state.doc.length, insert: from }, userEvent: 'input.copy-chunk' })
  }

  const keys = useRef({ step, copy })
  keys.current = { step, copy }
  useEffect(() => {
    if (!active) return
    const key = (e: KeyboardEvent): void => {
      const k = keys.current
      if (e.ctrlKey || e.metaKey || e.shiftKey || document.querySelector('[role=dialog]')) return
      const run = e.altKey
        ? e.key === 'ArrowRight' ? () => k.copy('b') : e.key === 'ArrowLeft' ? () => k.copy('a') : null
        : e.key === 'F8' ? () => k.step(1) : e.key === 'F7' ? () => k.step(-1) : null
      if (run) { e.preventDefault(); e.stopPropagation(); run() }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [active])

  const pick = (side: Side) => (id: string): void => setSide(c, side, id)
  const browse = (side: Side) => (): void => { openDialog(true).then(([d]) => { if (d) setSide(c, side, d.id) }, toastError) }
  const seen = rows.list.map((r, i) => ({ ...r, i })).filter((r) => (r.row + Math.max(r.size, 1)) * LH + PAD > box.top - 40 && r.row * LH + PAD < box.top + box.h + 40)
  return (
    <div className="cmp h-full flex flex-col">
      <div className="flex items-center gap-1.5 h-11 px-2.5 border-b border-line shrink-0">
        <FileSelect d={a} label="Archivo de la izquierda" onPick={pick('a')} onBrowse={browse('a')} />
        <IconButton icon={ArrowsLeftRight} label="Dar vuelta los lados" onClick={() => setSide(c, 'a', c.b)} />
        <FileSelect d={b} label="Archivo de la derecha" onPick={pick('b')} onBrowse={browse('b')} />
        <span className="flex-1" />
        <span role="status" className={cx('mx-1 whitespace-nowrap tabular-nums text-[12.5px]', count ? 'text-ink-2' : 'flex items-center gap-1.5 text-green')}>
          {chunks === null ? '' : count ? (at >= 0 ? `${at + 1} de ${count}` : plural(count, 'diferencia', 'diferencias')) : <><Check size={13} weight="bold" />Son iguales</>}
        </span>
        <IconButton icon={ArrowUp} label="Diferencia anterior (F7)" disabled={!count} onClick={() => step(-1)} />
        <IconButton icon={ArrowDown} label="Diferencia siguiente (F8)" disabled={!count} onClick={() => step(1)} />
        <Menu items={[
          { label: 'Ignorar espacios', icon: o.ignoreSpace ? Check : undefined, onClick: () => setO({ ...o, ignoreSpace: !o.ignoreSpace }) },
          { label: 'Ignorar mayúsculas', icon: o.ignoreCase ? Check : undefined, onClick: () => setO({ ...o, ignoreCase: !o.ignoreCase }) },
          null,
          { label: 'Pasar esta diferencia a la derecha', hint: 'Alt+→', disabled: at < 0 || !!b.readOnly, onClick: () => copy('b') },
          { label: 'Pasar esta diferencia a la izquierda', hint: 'Alt+←', disabled: at < 0 || !!a.readOnly, onClick: () => copy('a') },
          { label: 'Dejar la derecha como la izquierda', disabled: !count || !!b.readOnly, onClick: () => copyAll('b') },
          { label: 'Dejar la izquierda como la derecha', disabled: !count || !!a.readOnly, onClick: () => copyAll('a') },
        ]} trigger={(p) => <IconButton {...p} icon={SlidersHorizontal} label="Opciones de la comparación" />} />
        <IconButton icon={X} label="Cerrar la comparación (Ctrl+W)" onClick={() => void closeTab(c.id)} />
      </div>
      <div className="flex-1 min-h-0 flex">
        <CodeView doc={a} extra={extra} focus={false} onView={(v) => setViews((s) => ({ ...s, a: v }))} className="flex-1 min-w-0" />
        <div className="relative w-[46px] shrink-0 overflow-hidden border-x border-line bg-side" onWheel={(e) => { if (views.a) views.a.scrollDOM.scrollTop += e.deltaY }}>
          {seen.map((r) => (
            <div key={r.i} style={{ transform: `translateY(${r.row * LH + PAD - box.top}px)`, height: Math.max(r.size * LH, LH) }}
              className={cx('absolute inset-x-0 top-0 flex items-start justify-center transition-opacity', r.i === at ? 'opacity-100' : 'opacity-55 hover:opacity-100')}>
              <Arrow icon={ArrowLeft} label="Pasar a la izquierda" off={!!a.readOnly} onClick={() => copy('a', r.i)} />
              <Arrow icon={ArrowRight} label="Pasar a la derecha" off={!!b.readOnly} onClick={() => copy('b', r.i)} />
            </div>
          ))}
        </div>
        <CodeView doc={b} extra={extra} focus={active} onView={(v) => setViews((s) => ({ ...s, b: v }))} className="flex-1 min-w-0" />
        <div aria-hidden className="relative w-2.5 shrink-0 border-l border-line">
          {rows.list.slice(0, 2000).map((r, i) => (
            <span key={i} onClick={() => jump(i)} style={{ top: `${(r.row / rows.total) * 100}%`, height: `max(3px, ${(r.size / rows.total) * 100}%)` }}
              className={cx('absolute inset-x-[2px] rounded-[1px]', i === at ? 'bg-ink' : 'bg-ink-3/60 hover:bg-ink')} />
          ))}
        </div>
      </div>
    </div>
  )
}

function Arrow({ icon: I, label, off, onClick }: { icon: typeof ArrowLeft; label: string; off: boolean; onClick: () => void }): JSX.Element {
  if (off) return <span className="w-5" />
  return <button type="button" title={label} aria-label={label} onClick={onClick} className="grid place-items-center w-5 h-5 rounded-[5px] text-ink-2 hover:bg-well hover:text-ink"><I size={12} weight="bold" /></button>
}

function FileSelect({ d, label, onPick, onBrowse }: { d: Doc; label: string; onPick: (id: string) => void; onBrowse: () => void }): JSX.Element {
  const list = [...ed.docs.values()].filter((x) => x.readOnly !== 'version' || x === d)
  return <Select value={d.id} label={label} className="max-w-60 h-[30px]!" onChange={onPick}
    options={list.map((x) => ({ id: x.id, label: x.name + (x.dirty ? ' •' : ''), hint: x.path ? dirName(x.path) : x.readOnly === 'version' ? 'Sólo para leer' : 'Sin guardar en el disco' }))}
    footer={(close) => <button type="button" data-item className="w-full flex items-center gap-2 h-8 px-2 rounded-[7px] text-left text-[12.5px] hover:bg-hover" onClick={() => { close(); onBrowse() }}><FolderOpen size={14} className="text-ink-3" />Elegir otro archivo…</button>} />
}
