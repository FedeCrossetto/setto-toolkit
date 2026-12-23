import { useEffect, useRef } from 'react'
import { EditorSelection, EditorState } from '@codemirror/state'
import { drawSelection, EditorView, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { tags as t } from '@lezer/highlight'

/** Se escribe en Markdown y ya se ve con forma: títulos grandes, negritas, código. */
const LOOK = HighlightStyle.define([
  { tag: t.heading1, fontSize: '20px', fontWeight: '600', letterSpacing: '-0.015em' },
  { tag: t.heading2, fontSize: '16.5px', fontWeight: '600', letterSpacing: '-0.01em' },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontWeight: '600' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.monospace, fontFamily: 'var(--font-mono)', fontSize: '12.5px', color: 'var(--ink-2)' },
  { tag: [t.link, t.url], color: 'var(--ink-2)', textDecoration: 'underline', textUnderlineOffset: '3px' },
  { tag: t.quote, color: 'var(--ink-2)' },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName], color: 'var(--ink-3)', fontWeight: '400' },
])

/** Pone o saca una marca (`**`, `*`) alrededor de lo seleccionado. */
const wrap = (mark: string) => (v: EditorView): boolean => {
  const n = mark.length
  v.dispatch(v.state.changeByRange((r) => {
    const { doc } = v.state
    if (doc.sliceString(r.from - n, r.from) === mark && doc.sliceString(r.to, r.to + n) === mark) {
      return { changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }], range: EditorSelection.range(r.from - n, r.to - n) }
    }
    return { changes: [{ from: r.from, insert: mark }, { from: r.to, insert: mark }], range: EditorSelection.range(r.from + n, r.to + n) }
  }), { userEvent: 'input' })
  return true
}
/** Convierte la línea en tarea; si ya lo es, la marca o la desmarca. */
const task = (v: EditorView): boolean => {
  const line = v.state.doc.lineAt(v.state.selection.main.head)
  const m = /^(\s*)((?:[-*+]|\d+[.)])\s+)?(\[[ xX]\]\s)?/.exec(line.text)!
  const from = line.from + m[1]!.length + (m[2]?.length ?? 0)
  v.dispatch({ userEvent: 'input', changes: m[2] && m[3]
    ? { from: from + 1, to: from + 2, insert: m[3][1] === ' ' ? 'x' : ' ' }
    : { from, insert: m[2] ? '[ ] ' : '- [ ] ' } })
  return true
}

/** No está controlado: toma `initial` al montarse. Para cargar otro texto se cambia la `key`. */
export function Writer({ initial, focus, onChange }: { initial: string; focus: boolean; onChange: (v: string) => void }): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const cb = useRef(onChange)
  cb.current = onChange
  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initial, selection: { anchor: focus ? initial.length : 0 },
        extensions: [
          history(), drawSelection(), EditorView.lineWrapping,
          markdown({ base: markdownLanguage }), syntaxHighlighting(LOOK),
          keymap.of([{ key: 'Ctrl-b', run: wrap('**') }, { key: 'Ctrl-i', run: wrap('*') }, { key: 'Ctrl-Enter', run: task }, ...defaultKeymap, ...historyKeymap, indentWithTab]),
          placeholder('Escribí acá. La primera línea es el título.'),
          EditorView.contentAttributes.of({ 'aria-label': 'Texto de la nota' }),
          EditorView.updateListener.of((u) => { if (u.docChanged) cb.current(u.state.doc.toString()) }),
        ],
      }),
    })
    if (focus) { v.focus(); v.dispatch({ effects: EditorView.scrollIntoView(initial.length) }) }
    return () => v.destroy()
  }, [])
  return <div ref={host} className="writer selectable" />
}
