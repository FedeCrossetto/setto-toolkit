import type { Text } from '@codemirror/state'
import type { LangId } from './languages'

export interface Sym { name: string; kind: string; line: number }

/** Métodos, clases, procedimientos y títulos de un archivo, línea por línea. Aproximado a propósito: alcanza para saltar. */
const MODS = '(?:(?:public|private|protected|internal|static|virtual|override|abstract|sealed|async|partial|readonly|extern|unsafe|new|final|synchronized)\\s+)'
const CLIKE: [RegExp, string][] = [
  [new RegExp(`^\\s*${MODS}*(?:class|interface|struct|enum|record)\\s+(\\w+)`), 'Clase'],
  [/^\s*#region\s+(.+?)\s*$/, 'Región'],
  // Con modificador alcanza; sin él hace falta tipo y nombre, y que no termine en `;` (sería un llamado).
  [new RegExp(`^\\s*${MODS}+(?:[\\w.<>,\\[\\]?]+\\s+)*?(\\w+)\\s*(?:<[^>]*>)?\\(`), 'Método'],
  [/^\s*(?!return\b|new\b|else\b|throw\b|await\b|using\b|if\b|while\b|for\b|foreach\b|switch\b|lock\b|catch\b|case\b|var\b|goto\b|yield\b)[\w.<>,[\]?*&:]+\s+[*&]?([\w:~]+)\s*\([^;]*$/, 'Método'],
]
const JS: [RegExp, string][] = [
  [/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|enum|type)\s+(\w+)/, 'Clase'],
  [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(\w+)/, 'Función'],
  [/^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|\w+\s*=>)/, 'Función'],
  [/^\s+(?:(?:public|private|protected|static|async|get|set)\s+)*(?!if\b|for\b|while\b|switch\b|catch\b|return\b|function\b)(\w+)\s*\([^;]*\)\s*(?::[^{]+)?\{\s*$/, 'Método'],
]
const RULES: Partial<Record<LangId, [RegExp, string][]>> = {
  csharp: CLIKE, java: CLIKE, cpp: CLIKE, javascript: JS, typescript: JS,
  vb: [
    [/^\s*(?:(?:Public|Private|Protected|Friend|Partial|MustInherit|NotInheritable|Shared)\s+)*(?:Class|Module|Structure|Interface|Enum)\s+(\w+)/i, 'Clase'],
    [/^\s*(?:(?:Public|Private|Protected|Friend|Shared|Overrides|Overridable|Overloads|MustOverride|Shadows|Async|ReadOnly|WriteOnly|Default|Static)\s+)*(?:Sub|Function|Property)\s+(\w+)/i, 'Método'],
    [/^\s*#Region\s+"(.+?)"/i, 'Región'],
  ],
  sql: [
    [/^\s*(?:CREATE|ALTER|CREATE\s+OR\s+ALTER)\s+PROC(?:EDURE)?\s+([\w.[\]]+)/i, 'Procedimiento'],
    [/^\s*(?:CREATE|ALTER|CREATE\s+OR\s+ALTER)\s+FUNCTION\s+([\w.[\]]+)/i, 'Función'],
    [/^\s*(?:CREATE|ALTER|CREATE\s+OR\s+ALTER)\s+(?:VIEW|TRIGGER)\s+([\w.[\]]+)/i, 'Vista'],
    [/^\s*(?:CREATE|ALTER)\s+TABLE\s+([\w.[\]#]+)/i, 'Tabla'],
    [/^\s*(?:CREATE\s+(?:UNIQUE\s+)?(?:NON)?(?:CLUSTERED\s+)?INDEX)\s+([\w.[\]]+)/i, 'Índice'],
  ],
  python: [[/^\s*class\s+(\w+)/, 'Clase'], [/^\s*(?:async\s+)?def\s+(\w+)/, 'Función']],
  powershell: [[/^\s*function\s+([\w:-]+)/i, 'Función']],
  shell: [[/^\s*(?:function\s+)?([\w-]+)\s*\(\)\s*\{?/, 'Función'], [/^:(\w[\w-]*)\s*$/, 'Etiqueta']],
  go: [[/^type\s+(\w+)/, 'Clase'], [/^func\s+(?:\([^)]*\)\s*)?(\w+)/, 'Función']],
  rust: [[/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|mod)\s+(\w+)/, 'Clase'], [/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/, 'Función']],
  markdown: [[/^#{1,6}\s+(.+?)\s*#*$/, 'Título']],
  ini: [[/^\s*\[(.+)\]\s*$/, 'Sección']],
}

const MAX = 5000
export const hasSymbols = (lang: LangId): boolean => lang in RULES
export function symbols(doc: Text, lang: LangId): Sym[] {
  const rules = RULES[lang], out: Sym[] = []
  if (!rules) return out
  let n = 0, fence = false
  for (const text of doc.iterLines()) {
    n++
    if (lang === 'markdown' && /^\s*```/.test(text)) fence = !fence
    if (fence || text.length > 1000 || !text.trim()) continue
    for (const [re, kind] of rules) {
      const m = re.exec(text)
      if (m) { out.push({ name: m[1]!.trim(), kind, line: n }); break }
    }
    if (out.length >= MAX) break
  }
  return out
}
