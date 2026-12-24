import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildMatcher } from '../file-editor/replace'
import { findRepos, grepArgs, parseLine, pathspecs } from './local'

describe('buscar en los repos bajados', () => {
  it('entiende extensiones, comodines y partes del nombre', () => {
    expect(pathspecs('cs, .sql *.resx Voucher src/**/*.ts')).toEqual([
      ':(icase,glob)**/*.cs', ':(icase,glob)**/*.sql', ':(icase,glob)**/*.resx', ':(icase,glob)**/*Voucher*', ':(icase,glob)src/**/*.ts'])
    expect(pathspecs('  ')).toEqual([])
  })
  it('lee la salida de git de las dos formas y recorta alrededor de lo encontrado', () => {
    const re = buildMatcher('aguja', false, {})
    expect(parseLine('HEAD:a/b.cs\x0012\x00  var aguja = 1;\r', re)).toEqual({ path: 'a/b.cs', line: 12, text: 'var aguja = 1;' })
    expect(parseLine('HEAD:a/b.cs\x007:aguja: x', re)).toEqual({ path: 'a/b.cs', line: 7, text: 'aguja: x' })
    const long = parseLine(`HEAD:a\x001:${'x'.repeat(900)}aguja`, re)!
    expect(long.text).toMatch(/^…x+aguja$/)
    expect(parseLine('Binary file', re)).toBeNull()
  })

  describe('con un repo de verdad', () => {
    let root = ''
    const git = (dir: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'latin1', stdio: ['ignore', 'pipe', 'ignore'] })
    beforeAll(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'setto-repos-'))
      const r = path.join(root, 'grupo', 'uno')
      fs.mkdirSync(path.join(r, 'ñandú'), { recursive: true })
      fs.writeFileSync(path.join(r, 'ñandú', 'a.cs'), 'nada\nstring Sesión = "x";\n')
      fs.writeFileSync(path.join(r, 'viejo.vb'), Buffer.from('Dim sesión As Integer\r\n', 'latin1'))
      git(r, 'init', '-q'); git(r, 'add', '-A'); git(r, 'commit', '-q', '-m', 'x')
    })
    afterAll(() => fs.rmSync(root, { recursive: true, force: true }))
    it('encuentra el repo y las líneas, con acentos en los dos formatos', async () => {
      const repos = await findRepos(root)
      expect(repos.map((x) => x.name)).toEqual(['uno'])
      const run = (q: Parameters<typeof grepArgs>[0]) => git(repos[0]!.path, ...grepArgs(q)).split('\n').filter(Boolean).map((l) => parseLine(l, buildMatcher(q.query, !!q.useRegex, q)))
      expect(run({ query: 'sesi' })).toEqual([{ path: 'viejo.vb', line: 1, text: 'Dim sesión As Integer' }, { path: 'ñandú/a.cs', line: 2, text: 'string Sesión = "x";' }])
      expect(run({ query: 'string\\s+Ses', useRegex: true, files: 'cs' })).toHaveLength(1)
    })
  })
})
