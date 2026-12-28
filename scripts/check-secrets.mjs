/**
 * El repo y el instalador son públicos: esto corta antes de que se escape una clave.
 *   --staged       lo que está por entrar en el commit (pre-commit)
 *   --tracked      todos los archivos del repo (CI)
 *   <carpeta>...   lo compilado, antes de publicar (release)
 * Nunca muestra el valor encontrado: sólo el archivo, la línea y qué parece ser.
 */
import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'

const RULES = [
  ['clave secreta de Supabase', /\bsb_secret_[A-Za-z0-9_-]{20,}/],
  // Con firma completa (43+): las pruebas usan JWT de mentira con una firma corta.
  ['JWT (¿service role de Supabase?)', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{40,}/],
  ['token de GitHub', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['token de GitLab', /\bglpat-[A-Za-z0-9_-]{20,}/],
  ['clave de OpenAI o Anthropic', /\bsk-(?:ant-|proj-)[A-Za-z0-9_-]{32,}|\bsk-[A-Za-z0-9]{40,}/],
  ['clave de AWS', /\bAKIA[A-Z0-9]{16}\b/],
  ['token de Slack', /\bxox[abprs]-[0-9]{8,}-[A-Za-z0-9-]{10,}/],
  ['clave privada', /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*(?:\\n)?[A-Za-z0-9+/=]{40,}/],
]
// Va embebido en el instalador a propósito (ver electron.vite.config.ts), pero no en el repo.
const REPO_RULES = [...RULES, ['client secret de Google', /\bGOCSPX-(?!x{6})[A-Za-z0-9_-]{20,}/i]]

const PRIVATE_FILE = /(?:^|\/)(?:\.env(?:\.(?!example$)[^/]+)?|gastos-(?:supabase|notion)\.local\.json|[^/]+\.(?:vault|settobackup|pem|p12|pfx))$|^supabase\/seed\/generated\//

export const isPrivateFile = (file) => PRIVATE_FILE.test(file.replace(/\\/g, '/'))

/** Qué claves parece haber en un texto: `[{ line, kind }]`, sin el valor. */
export function findSecrets(text, { bundle = false } = {}) {
  const found = []
  for (const [kind, re] of bundle ? RULES : REPO_RULES) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags + 'g'))) {
      found.push({ line: text.slice(0, m.index).split('\n').length, kind })
    }
  }
  return found.sort((a, b) => a.line - b.line)
}

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 29 })
const names = (buf) => buf.toString('utf8').split('\0').filter(Boolean)

function filesIn(target) {
  if (!fs.statSync(target).isDirectory()) return [target]
  return fs.readdirSync(target, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name))
}

function main(args) {
  const staged = args.includes('--staged')
  const repo = staged || args.includes('--tracked')
  if (!repo && !args.length) throw new Error('Uso: check-secrets.mjs --staged | --tracked | <carpeta>...')
  const files = staged ? names(git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'))
    : repo ? names(git('ls-files', '-z')).filter((f) => fs.existsSync(f))
      : args.flatMap(filesIn)
  if (!repo && !files.length) throw new Error(`No hay nada para revisar en ${args.join(', ')}`)

  const problems = []
  for (const file of files) {
    if (repo && isPrivateFile(file)) { problems.push(`${file}: es un archivo privado, no va en el repo`); continue }
    // Un submódulo figura como archivo pero no tiene contenido propio.
    if (!staged && !fs.statSync(file).isFile()) continue
    const data = staged ? git('show', `:${file}`) : fs.readFileSync(file)
    // En el repo los binarios se saltean; en lo compilado se mira todo.
    if (repo && data.subarray(0, 8000).includes(0)) continue
    for (const { line, kind } of findSecrets(data.toString(repo ? 'utf8' : 'latin1'), { bundle: !repo })) {
      problems.push(`${file}:${line}: parece una ${kind}`.replace('una JWT', 'un JWT').replace('una token', 'un token').replace('una client', 'un client'))
    }
  }
  if (!problems.length) return
  console.error('\n✗ Hay claves o archivos privados que quedarían públicos:\n')
  for (const p of problems) console.error(`  ${process.env.GITHUB_ACTIONS ? '::error::' : ''}${p}`)
  console.error('\nSacalos antes de seguir. Si una clave real ya se subió, además hay que anularla.\n')
  process.exitCode = 1
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
