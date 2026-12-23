import { useEffect, useRef, type MutableRefObject } from 'react'
import { basicSetup } from 'codemirror'
import { closeCompletion } from '@codemirror/autocomplete'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { Decoration, EditorView, keymap, placeholder } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { MSSQL, sql, type SQLNamespace } from '@codemirror/lang-sql'
import { tags as t } from '@lezer/highlight'

export interface EditorHandle { selection: () => { text: string; line: number }; focus: () => void }

/** Colores del texto con los tokens de la app: sirve igual en claro y en oscuro. */
const COLORS = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword], color: 'var(--blue)', fontWeight: '500' },
  { tag: [t.string, t.special(t.string)], color: 'var(--green)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--amber)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--ink-3)', fontStyle: 'italic' },
  { tag: [t.typeName, t.standard(t.name)], color: 'var(--ink-2)' },
])

const language = (schema: SQLNamespace) => sql({ dialect: MSSQL, schema, defaultSchema: 'dbo', upperCaseKeywords: true })
const errorLine = (line: number | null) => line === null ? [] : EditorView.decorations.compute(['doc'], (s) =>
  line < 1 || line > s.doc.lines ? Decoration.none : Decoration.set([Decoration.line({ class: 'cm-error-line' }).range(s.doc.line(line).from)]))

/** `docKey` identifica la pestaña: al cambiar se carga su texto (con historial de deshacer propio). */
export function CodeEditor({ docKey, value, onChange, schema, error, onRun, handle }: {
  docKey: string; value: string; onChange: (v: string) => void; schema: SQLNamespace; error: number | null; onRun: () => void; handle: MutableRefObject<EditorHandle | null>
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const cb = useRef({ onChange, onRun })
  cb.current = { onChange, onRun }
  const parts = useRef({ lang: new Compartment(), err: new Compartment() })
  const states = useRef(new Map<string, EditorState>())
  const shown = useRef(docKey)
  const latest = useRef({ schema, error })
  latest.current = { schema, error }

  const make = (doc: string): EditorState => EditorState.create({
    doc,
    extensions: [
      Prec.highest(keymap.of(['F5', 'Ctrl-Enter'].map((key) => ({ key, run: (v: EditorView) => { closeCompletion(v); cb.current.onRun(); return true } })))),
      basicSetup, keymap.of([indentWithTab]), EditorView.lineWrapping,
      Prec.high(syntaxHighlighting(COLORS)),
      placeholder('SELECT TOP 100 * FROM …'),
      parts.current.lang.of(language(latest.current.schema)), parts.current.err.of(errorLine(latest.current.error)),
      EditorView.updateListener.of((u) => { if (u.docChanged) cb.current.onChange(u.state.doc.toString()) }),
    ],
  })

  useEffect(() => {
    const v = new EditorView({ parent: host.current!, state: make(value) })
    view.current = v
    handle.current = {
      selection: () => {
        const r = v.state.selection.main
        return { text: v.state.sliceDoc(r.from, r.to), line: v.state.doc.lineAt(r.from).number }
      },
      focus: () => v.focus(),
    }
    return () => { v.destroy(); view.current = null; handle.current = null }
  }, [])
  useEffect(() => {
    const v = view.current
    if (!v || shown.current === docKey) return
    states.current.set(shown.current, v.state)
    shown.current = docKey
    const kept = states.current.get(docKey)
    v.setState(kept && kept.doc.toString() === value ? kept : make(value))
    v.dispatch({ effects: [parts.current.lang.reconfigure(language(schema)), parts.current.err.reconfigure(errorLine(error))] })
    v.focus()
  }, [docKey])
  // Cambio desde afuera (p. ej. "Ordenar el SQL").
  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])
  useEffect(() => { view.current?.dispatch({ effects: parts.current.lang.reconfigure(language(schema)) }) }, [schema])
  useEffect(() => { view.current?.dispatch({ effects: parts.current.err.reconfigure(errorLine(error)) }) }, [error])

  return <div ref={host} className="code selectable" aria-label="Editor SQL" />
}
