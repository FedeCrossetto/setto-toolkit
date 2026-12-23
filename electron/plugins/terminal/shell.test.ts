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
  expect(tracked('zsh', { A: '1' })).toEqual({ args: [], env: { A: '1' } })
})

it('scripts de la carpeta', () => {
  expect(folderScripts(dir)).toEqual([])
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { dev: 'x', build: 'x', prebuild: 'x', prepare: 'x', 'a; rm': 'x' } }))
  expect(folderScripts(dir)).toEqual(['npm run dev', 'npm run build', 'npm run prepare'])
  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '')
  expect(folderScripts(dir)[0]).toBe('pnpm run dev')
})
