/** Carpetas y comandos que recuerda la terminal de la v2. Lógica pura: guardar y mostrar van aparte. */
export interface Used { text: string; n: number; at: number; pin?: boolean; /** Carpeta donde se corrió por última vez */ cwd?: string }

const DAY = 86_400_000
const LIMIT = 150

/** Lo mismo que PowerShell deja afuera de su historial, más lo que suele llevar claves a la vista. */
const SECRET = /passw|asplaintext|token|api[-_]?key|secret|contrase|clave|bearer|credential|\bpwd=|:\/\/[^/\s:@]+:[^@\s]+@|\s-p\S{3,}|\b(sk|ghp|gho|glpat|xox[abp])[-_]\w{6,}/i
const TRIVIAL = /^(cd|chdir|sl|set-location|pushd|popd|ls|ll|dir|gci|pwd|cls|clear|exit|logout|history|h)(\s|\.|\\|\/|$)/i

/** ¿Vale la pena (y es seguro) recordarlo? */
export const memorable = (cmd: string): boolean => {
  const c = cmd.trim()
  return c.length >= 3 && c.length <= 300 && !TRIVIAL.test(c) && !SECRET.test(c)
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
/** Rutas iguales escritas distinto: barra final y, en Windows, barras y mayúsculas. */
export const cleanPath = (p: string): string => {
  if (/^\s*\/(?!\/)/.test(p)) return p.trim().replace(/\/+$/, '') || '/'
  const w = p.trim().replace(/\//g, '\\')
  return /^[a-z]:\\?$/i.test(w) ? `${w[0]!.toUpperCase()}:\\` : w.replace(/\\+$/, '').replace(/^[a-z]:/, (d) => d.toUpperCase())
}

export function remember(list: Used[], text: string, now: number, cwd?: string): Used[] {
  const old = list.find((x) => same(x.text, text))
  const next: Used = { ...old, text, n: (old?.n ?? 0) + 1, at: now, ...(cwd && { cwd }) }
  const out = [next, ...list.filter((x) => x !== old)]
  if (out.length <= LIMIT) return out
  const keep = new Set(rank(out, now).slice(0, LIMIT))
  return out.filter((x) => keep.has(x))
}

/** Primero lo fijado; después lo más usado, con más peso a lo reciente y a lo de esta carpeta. */
export function rank(list: Used[], now: number, cwd?: string): Used[] {
  const score = (x: Used): number => (x.n / (1 + (now - x.at) / (7 * DAY))) * (cwd && x.cwd && same(x.cwd, cwd) ? 4 : 1)
  return [...list].sort((a, b) => Number(!!b.pin) - Number(!!a.pin) || (a.pin ? a.text.localeCompare(b.text) : score(b) - score(a) || b.at - a.at))
}

export const togglePin = (list: Used[], text: string, now: number): Used[] =>
  list.some((x) => same(x.text, text)) ? list.map((x) => (same(x.text, text) ? { ...x, pin: !x.pin } : x)) : [{ text, n: 0, at: now, pin: true }, ...list]

export const forget = (list: Used[], text: string): Used[] => list.filter((x) => !same(x.text, text))

/** bash, zsh y parecidas (pwsh no). */
export const isPosixShell = (shell: string): boolean => /(^|[\\/])(ba|z|fi|da|k)?sh(\.exe)?$/i.test(shell)

const single = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

/** `cd` a una carpeta según la consola, con la ruta entre comillas seguras. */
export function cdCommand(shell: string, dir: string): string {
  if (/cmd(\.exe)?$/i.test(shell)) return `cd /d "${dir}"`
  if (isPosixShell(shell)) return `cd ${single(dir.startsWith('/') ? dir : dir.replace(/\\/g, '/'))}`
  return `Set-Location -LiteralPath '${dir.replace(/'/g, "''")}'`
}

/** Ruta lista para pegar en la línea de comandos. */
export const quotePath = (p: string): string => p.startsWith('/') ? (/[^\w@%+=:,./-]/.test(p) ? single(p) : p) : (/[\s'&()[\]{};,^%$@`]/.test(p) ? `"${p}"` : p)

/** Coincidencias en las líneas de la pantalla, sin distinguir mayúsculas. */
export function findIn(lines: string[], term: string): { row: number; col: number }[] {
  const t = term.toLowerCase(), out: { row: number; col: number }[] = []
  if (t) lines.forEach((l, row) => { const s = l.toLowerCase(); for (let i = s.indexOf(t); i >= 0; i = s.indexOf(t, i + t.length)) out.push({ row, col: i }) })
  return out
}
