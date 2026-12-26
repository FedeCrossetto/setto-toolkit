import { basicSetup } from 'codemirror'
import { copyLineDown, indentWithTab, selectLine } from '@codemirror/commands'
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { gotoLine, openSearchPanel, search } from '@codemirror/search'
import { Compartment, EditorSelection, EditorState, Prec, RangeSet, RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, EditorView, gutterLineClass, GutterMarker, keymap, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { detectIndentUnit } from '../../../src/plugins/file-editor/format'
import { parseLogLevel } from '../../../src/plugins/file-editor/logParsing'
import { lang, type LangId } from './languages'

const COLORS = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.tagName, t.definitionKeyword, t.controlKeyword], color: 'var(--blue)' },
  { tag: [t.string, t.special(t.string), t.attributeValue, t.regexp], color: 'var(--green)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--amber)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.meta], color: 'var(--ink-3)', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.attributeName, t.propertyName], color: 'var(--ink-2)' },
  { tag: t.heading, fontWeight: '600' }, { tag: t.strong, fontWeight: '600' }, { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.invalid, color: 'var(--red)' },
])

/** Logs: sólo se pintan los errores y las advertencias. */
const LEVEL = { error: Decoration.line({ class: 'cm-log-error' }), warn: Decoration.line({ class: 'cm-log-warn' }) }
const logLevels = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(v: EditorView) { this.decorations = this.build(v) }
  update(u: ViewUpdate): void { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view) }
  build(v: EditorView): DecorationSet {
    const b = new RangeSetBuilder<Decoration>()
    for (const { from, to } of v.visibleRanges) {
      for (let pos = from; pos <= to;) {
        const line = v.state.doc.lineAt(pos)
        const level = parseLogLevel(line.text.slice(0, 400))?.level
        if (level === 'error' || level === 'warn') b.add(line.from, line.from, LEVEL[level])
        pos = line.to + 1
      }
    }
    return b.finish()
  }
}, { decorations: (p) => p.decorations })

const ES = {
  Find: 'Buscar', Replace: 'Reemplazar', next: 'Siguiente', previous: 'Anterior', all: 'Todos', 'match case': 'Mayúsculas', regexp: 'Regex', 'by word': 'Palabra entera',
  replace: 'Reemplazar', 'replace all': 'Reemplazar todo', close: 'Cerrar', 'current match': 'coincidencia actual', 'replaced $ matches': '$ reemplazos hechos',
  'replaced match on line $': 'Reemplazado en la línea $', 'on line': 'en la línea', 'Go to line': 'Ir a la línea', go: 'Ir', 'Folded lines': 'Líneas plegadas', 'Unfolded lines': 'Líneas desplegadas',
  to: 'a', 'folded code': 'código plegado', unfold: 'desplegar', 'Fold line': 'Plegar', 'Unfold line': 'Desplegar',
}

// ── Marcadores ──
class Mark extends GutterMarker { elementClass = 'cm-mark' }
const MARK = new Mark()
const toggleMark = StateEffect.define<number>()
const marks = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes)
    for (const e of tr.effects) if (e.is(toggleMark)) {
      const { from, to } = tr.state.doc.lineAt(e.value)
      let had = false
      set.between(from, to, () => { had = true })
      set = had ? set.update({ filter: () => false, filterFrom: from, filterTo: to }) : set.update({ add: [MARK.range(from)] })
    }
    return set
  },
  provide: (f) => gutterLineClass.from(f),
})
export function markLine(v: EditorView): boolean { v.dispatch({ effects: toggleMark.of(v.state.selection.main.head) }); return true }
/** Al marcador siguiente o anterior; al llegar al final, da la vuelta. */
export function goMark(v: EditorView, dir: 1 | -1): boolean {
  const at: number[] = [], doc = v.state.doc
  v.state.field(marks).between(0, doc.length, (from) => { const l = doc.lineAt(from).from; if (at.at(-1) !== l) at.push(l) })
  if (!at.length) return false
  const here = doc.lineAt(v.state.selection.main.head).from
  const to = dir > 0 ? at.find((x) => x > here) ?? at[0]! : at.findLast((x) => x < here) ?? at.at(-1)!
  v.dispatch({ selection: EditorSelection.cursor(to), effects: EditorView.scrollIntoView(to, { y: 'center' }) })
  return true
}

/** Partes que se cambian sin rearmar el editor. `compare` sólo tiene algo mientras el archivo se está comparando. */
export const parts = { lang: new Compartment(), wrap: new Compartment(), compare: new Compartment() }
export const langExt = (id: LangId): Extension => (id === 'log' ? logLevels : lang(id).ext())
export const wrapExt = (on: boolean): Extension => (on ? EditorView.lineWrapping : [])

export function createState(text: string, o: { lang: LangId; wrap: boolean; readOnly: boolean; onUpdate: (u: ViewUpdate) => void }): EditorState {
  return EditorState.create({
    doc: text,
    extensions: [
      Prec.high(keymap.of([
        { key: 'Ctrl-h', run: (v) => { openSearchPanel(v); setTimeout(() => v.dom.querySelector<HTMLInputElement>('.cm-search [name=replace]')?.select()); return true } },
        { key: 'Ctrl-g', run: gotoLine }, { key: 'Ctrl-Shift-d', run: copyLineDown }, { key: 'Ctrl-l', run: selectLine },
        { key: 'Ctrl-F2', run: markLine }, { key: 'F4', run: (v) => goMark(v, 1), shift: (v) => goMark(v, -1) },
      ])),
      basicSetup, marks, keymap.of([indentWithTab]), search({ top: true }), EditorState.phrases.of(ES),
      Prec.high(syntaxHighlighting(COLORS)),
      EditorState.tabSize.of(4), indentUnit.of(detectIndentUnit(text.slice(0, 50_000))), EditorState.readOnly.of(o.readOnly),
      parts.lang.of(langExt(o.lang)), parts.wrap.of(wrapExt(o.wrap)), parts.compare.of([]),
      EditorView.updateListener.of(o.onUpdate),
    ],
  })
}
