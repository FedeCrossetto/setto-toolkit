import fs from 'fs'
import path from 'path'

/**
 * Seguimiento de la consola: en cada prompt avisa la carpeta (`OSC 9;9`, como Windows Terminal) y,
 * en PowerShell, el comando que terminó (`OSC 633;E`, como VS Code). El prompt del usuario no cambia.
 * Va escrito a la vista a propósito: con -EncodedCommand los antivirus lo toman por sospechoso.
 */
const POWERSHELL = [
  '$global:__setto = @{ prompt = $function:prompt; id = $null }',
  // La primera línea llama al prompt original: así todavía ve el $? del último comando.
  'function global:prompt { $r = & $global:__setto.prompt; $e = [char]27; $b = [char]7; $o = \'\'; $h = Get-History -Count 1; $n = 0; if ($h) { $n = $h.Id }; '
    + 'if ($null -ne $global:__setto.id -and $n -ne $global:__setto.id -and $h.CommandLine -notmatch \'[\\x00-\\x1f]\') { $o = $e + \']633;E;\' + $h.CommandLine + $b }; '
    + '$global:__setto.id = $n; $o + $e + \']9;9;\' + $PWD.ProviderPath + $b + ($r -join \'\') }',
].join('; ')

export function tracked(shell: string, env: Record<string, string | undefined>): { args: string[]; env: Record<string, string> } {
  const name = path.win32.basename(shell).toLowerCase().replace(/\.exe$/, '')
  const out = Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined))
  if (name === 'powershell' || name === 'pwsh') {
    // En las pruebas automáticas no se escribe el historial real de PowerShell.
    const quiet = env['SETTO_E2E'] === '1' ? 'Set-PSReadLineOption -HistorySaveStyle SaveNothing; ' : ''
    return { args: ['-NoLogo', '-NoExit', '-Command', quiet + POWERSHELL], env: out }
  }
  if (name === 'cmd') out['PROMPT'] = `$E]9;9;$P$E\\${out['PROMPT'] ?? '$P$G'}`
  if (name === 'bash') out['PROMPT_COMMAND'] = `printf '\\e]9;9;%s\\a' "$(pwd -W 2>/dev/null || pwd)"${out['PROMPT_COMMAND'] ? `; ${out['PROMPT_COMMAND']}` : ''}`
  return { args: [], env: out }
}

export interface ShellOption { label: string; cmd: string }

/** Consolas instaladas en este equipo. */
export function installedShells(env: NodeJS.ProcessEnv = process.env): ShellOption[] {
  if (process.platform !== 'win32') return [{ label: path.basename(env['SHELL'] ?? 'bash'), cmd: env['SHELL'] ?? '/bin/bash' }]
  const git = path.join(env['ProgramFiles'] ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
  const has = (exe: string): boolean => (env['PATH'] ?? env['Path'] ?? '').split(';').some((d) => { try { return !!d && fs.existsSync(path.join(d, exe)) } catch { return false } })
  return [
    { label: 'PowerShell', cmd: 'powershell.exe' },
    ...(has('pwsh.exe') ? [{ label: 'PowerShell 7', cmd: 'pwsh.exe' }] : []),
    { label: 'Símbolo del sistema', cmd: 'cmd.exe' },
    ...(fs.existsSync(git) ? [{ label: 'Git Bash', cmd: git }] : []),
  ]
}

/** Comandos que ofrece la carpeta: los scripts de su package.json. */
export function folderScripts(dir: string): string[] {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> }
    const run = fs.existsSync(path.join(dir, 'pnpm-lock.yaml')) ? 'pnpm run' : fs.existsSync(path.join(dir, 'yarn.lock')) ? 'yarn' : 'npm run'
    const names = Object.keys(pkg.scripts ?? {}).filter((n) => /^[\w:.@/-]+$/.test(n))
    // Los pre/post los corre npm solo.
    return names.filter((n) => !/^(pre|post)/.test(n) || !names.includes(n.replace(/^(pre|post)/, ''))).slice(0, 60).map((n) => `${run} ${n}`)
  } catch { return [] }
}
