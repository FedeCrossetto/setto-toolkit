import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildMatcher } from '../file-editor/replace'
import { around, dirtyFiles, fileFilter, findRepos, grepArgs, parseLine, pathspecs, repoOf, searchText, untracked, GIT_ENV } from './engine'
import type { RepoQuery } from '../../../src/plugins/repo-search/local-types'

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

  it('filtra igual los archivos del disco', () => {
    const f = fileFilter('cs, Voucher src/**/*.ts')
    expect(['a/b.CS', 'x.cs', 'q/MiVoucherDao.vb', 'src/a.ts', 'src/a/b.ts'].every(f)).toBe(true)
    expect(['a/b.css', 'voucher/x.vb', 'lib/a.ts'].some(f)).toBe(false)
    expect(fileFilter('')('lo/que.sea')).toBe(true)
  })
  it('busca en un texto y da las líneas de alrededor', () => {
    expect(searchText('uno\r\ndos Aguja\n', 'a.cs', buildMatcher('aguja', false, {}))).toEqual([{ path: 'a.cs', line: 2, text: 'dos Aguja', dirty: true }])
    const t = Array.from({ length: 30 }, (_, i) => `l${i + 1}`).join('\n')
    expect(around(t, 2)).toEqual({ from: 1, lines: ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7'] })
    expect(around(t, 20).from).toBe(15)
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
    it('una palabra con acento aparece en UTF-8 y en Windows-1252, y no trae de más', () => {
      const r = path.join(root, 'acentos'); fs.mkdirSync(path.join(r, 'sub (x86)'), { recursive: true })
      const git = (...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: r, encoding: 'latin1', env: GIT_ENV })
      fs.writeFileSync(path.join(r, 'a.cs'), 'el código (uno)\n'); fs.writeFileSync(path.join(r, 'sub (x86)', 'b.vb'), Buffer.from('EL CÓDIGO (UNO)\r\nel cüdigo (uno)\r\n', 'latin1'))
      git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'x')
      const find = (q: RepoQuery, sub = ''): string[] => { const re = buildMatcher(q.query, false, q); return git(...grepArgs(q, 'HEAD', sub)).split('\n').map((l) => parseLine(l, re)?.text ?? '').filter(Boolean) }
      expect(find({ query: 'código (' })).toEqual(['el código (uno)', 'EL CÓDIGO (UNO)'])
      expect(find({ query: 'código', wholeWord: true, files: 'vb' })).toEqual(['EL CÓDIGO (UNO)'])
      expect(find({ query: 'uno' }, 'sub (x86)')).toHaveLength(2)
    })
    it('para una carpeta también ve lo ignorado, sin compilados', async () => {
      const r = path.join(root, 'ignora'); for (const d of ['logs', 'bin', 'a/obj']) fs.mkdirSync(path.join(r, d), { recursive: true })
      fs.writeFileSync(path.join(r, '.gitignore'), 'logs/\nbin/\nobj/\n'); for (const f of ['logs/x.log', 'bin/x.dll', 'a/obj/y.cs', 'a/z.cs']) fs.writeFileSync(path.join(r, f), 'x')
      execFileSync('git', ['init', '-q'], { cwd: r })
      expect((await untracked(r, true)).sort()).toEqual(['.gitignore', 'a/z.cs', 'logs/x.log'])
      expect((await untracked(r, false)).sort()).toEqual(['.gitignore', 'a/z.cs'])
      expect(repoOf(path.join(r, 'a'))).toMatchObject({ repo: { path: r }, sub: 'a' })
    })
    it('ve lo cambiado, lo nuevo y lo borrado, no lo ignorado', async () => {
      const r = path.join(root, 'grupo', 'uno')
      expect(await dirtyFiles(r)).toEqual([])
      fs.writeFileSync(path.join(r, 'ñandú', 'a.cs'), 'otra cosa\n'); fs.rmSync(path.join(r, 'viejo.vb'))
      fs.writeFileSync(path.join(r, 'nuevo.cs'), 'x'); fs.writeFileSync(path.join(r, '.gitignore'), '*.log\n'); fs.writeFileSync(path.join(r, 'a.log'), 'x')
      expect((await dirtyFiles(r)).sort()).toEqual(['.gitignore', 'nuevo.cs', 'viejo.vb', 'ñandú/a.cs'].sort())
    })
  })
})
