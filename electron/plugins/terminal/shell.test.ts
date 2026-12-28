import { afterAll, expect, it } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { folderScripts, tracked } from './shell'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setto-shell-'))
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

it('PowerShell avisa por argumentos y no toca el entorno', () => {
  const r = tracked('C:\\Windows\\System32\\powershell.exe', { A: '1', B: undefined })
  expect(r.args.slice(0, 3)).toEqual(['-NoLogo', '-NoExit', '-Command'])
  expect(r.args[3]).toContain(']9;9;')
  expect(r.args[3]).not.toContain('PSReadLine')
  expect(r.env).toEqual({ A: '1' })
  expect(tracked('pwsh', { SETTO_E2E: '1' }).args[3]).toContain('SaveNothing')
})

it('cmd y bash avisan por el entorno y respetan el prompt que haya', () => {
  expect(tracked('cmd.exe', { PROMPT: '$G' })).toEqual({ args: [], env: { PROMPT: '$E]9;9;$P$E\\$G' } })
  expect(tracked('bash', { PROMPT_COMMAND: 'x' }).env['PROMPT_COMMAND']).toMatch(/^printf .*; x$/)
  expect(tracked('zsh', { A: '1' }, '', 'linux')).toEqual({ args: [], env: { A: '1' } })
})

it('zsh avisa desde su propio arranque y conserva el ZDOTDIR del usuario', () => {
  const own = path.join(dir, 'shell-zsh')
  expect(tracked('/bin/zsh', {}, dir, 'linux')).toEqual({ args: [], env: { ZDOTDIR: own } })
  expect(tracked('/bin/zsh', { ZDOTDIR: '/x' }, dir, 'linux').env).toEqual({ ZDOTDIR: own, SETTO_ZDOTDIR: '/x' })
  expect(fs.readFileSync(path.join(own, '.zshenv'), 'utf8')).toContain("$'\\e]9;9;'")
})

it('en macOS arranca de inicio de sesión y en UTF-8', () => {
  expect(tracked('/bin/zsh', {}, '', 'darwin')).toEqual({ args: ['-l'], env: { LANG: 'en_US.UTF-8' } })
  expect(tracked('/bin/bash', { LANG: 'es_AR.UTF-8' }, '', 'darwin')).toMatchObject({ args: ['-l'], env: { LANG: 'es_AR.UTF-8' } })
  expect(tracked('pwsh', {}, '', 'darwin').args).not.toContain('-l')
})

it('scripts de la carpeta', () => {
  expect(folderScripts(dir)).toEqual([])
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'x', build: 'x', prebuild: 'x', prepare: 'x', 'a; rm': 'x' } }))
  expect(folderScripts(dir)).toEqual(['npm run dev', 'npm run build', 'npm run prepare'])
  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '')
  expect(folderScripts(dir)[0]).toBe('pnpm run dev')
})
