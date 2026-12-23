import { StreamLanguage } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { cpp } from '@codemirror/lang-cpp'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { java } from '@codemirror/lang-java'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { MSSQL, sql } from '@codemirror/lang-sql'
import { xml } from '@codemirror/lang-xml'
import { yaml } from '@codemirror/lang-yaml'
import { csharp } from '@codemirror/legacy-modes/mode/clike'
import { go } from '@codemirror/legacy-modes/mode/go'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { vb } from '@codemirror/legacy-modes/mode/vb'
import type { FileLanguage } from '../../../src/plugins/file-editor/types'

interface Lang { label: string; ext: () => Extension; files: string; format?: FileLanguage }
const LANGS = {
  text: { label: 'Texto', ext: () => [], files: 'txt' },
  csharp: { label: 'C#', ext: () => StreamLanguage.define(csharp), files: 'cs csx' },
  vb: { label: 'Visual Basic', ext: () => StreamLanguage.define(vb), files: 'vb vbs bas frm cls' },
  sql: { label: 'SQL', ext: () => sql({ dialect: MSSQL }), files: 'sql', format: 'sql' },
  json: { label: 'JSON', ext: json, files: 'json jsonc', format: 'json' },
  xml: { label: 'XML', ext: xml, files: 'xml xsd xsl xslt svg config csproj vbproj props targets resx xaml nuspec sln.dotsettings', format: 'xml' },
  html: { label: 'HTML', ext: html, files: 'html htm cshtml aspx ascx vue', format: 'html' },
  css: { label: 'CSS', ext: css, files: 'css scss less' },
  javascript: { label: 'JavaScript', ext: () => javascript({ jsx: true }), files: 'js jsx mjs cjs' },
  typescript: { label: 'TypeScript', ext: () => javascript({ typescript: true, jsx: true }), files: 'ts tsx mts cts' },
  log: { label: 'Log', ext: () => [], files: 'log out' },
  ini: { label: 'INI', ext: () => StreamLanguage.define(properties), files: 'ini cfg conf env properties toml editorconfig gitconfig' },
  powershell: { label: 'PowerShell', ext: () => StreamLanguage.define(powerShell), files: 'ps1 psm1 psd1' },
  shell: { label: 'Shell', ext: () => StreamLanguage.define(shell), files: 'sh bash zsh bat cmd' },
  markdown: { label: 'Markdown', ext: () => markdown(), files: 'md markdown mdx' },
  yaml: { label: 'YAML', ext: yaml, files: 'yml yaml' },
  python: { label: 'Python', ext: python, files: 'py pyw' },
  java: { label: 'Java', ext: java, files: 'java kt' },
  cpp: { label: 'C / C++', ext: cpp, files: 'c cc cpp cxx h hpp' },
  go: { label: 'Go', ext: () => StreamLanguage.define(go), files: 'go' },
  rust: { label: 'Rust', ext: rust, files: 'rs' },
} satisfies Record<string, Lang>

export type LangId = keyof typeof LANGS
const all = LANGS as Record<LangId, Lang>
export const lang = (id: LangId): Lang => all[id] ?? all.text
export const LANG_OPTIONS = (Object.keys(all) as LangId[]).map((id) => ({ id, label: all[id].label }))

const BY_EXT = new Map((Object.keys(all) as LangId[]).flatMap((id) => all[id].files.split(' ').map((x) => [x, id] as const)))
/** Por extensión; si no alcanza (.cfg, sin extensión…) mira cómo empieza el texto. */
export function detect(name: string, head: string): LangId {
  const id = BY_EXT.get(name.split('.').pop()?.toLowerCase() ?? '') ?? 'text'
  if (id !== 'text' && id !== 'ini') return id
  const t = head.replace(/^\uFEFF/, '').trimStart()
  if (/^<[?!a-z]/i.test(t)) return 'xml'
  return id === 'text' && /^[{[]\s*["{[\]}]/.test(t) ? 'json' : id
}
