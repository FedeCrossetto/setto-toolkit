import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { walk } from '../repo-search/engine'
import { listDir, searchDir } from './workspace'
import { buildMatcher } from './replace'

let dir = ''
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'setto-ws-'))
  for (const d of ['src/sub', 'node_modules/x', 'bin']) fs.mkdirSync(path.join(dir, d), { recursive: true })
  fs.writeFileSync(path.join(dir, 'src', 'uno.cs'), 'nada\r\nvar Total = 1;\r\n')
  fs.writeFileSync(path.join(dir, 'src', 'sub', 'dos.txt'), Buffer.from([0x54, 0x6f, 0x74, 0x61, 0x6c, 0x20, 0xf1]))   // "Total ñ" en Windows-1252
  fs.writeFileSync(path.join(dir, 'src', 'foto.bin'), Buffer.from([1, 0, 0, 0, 84, 111, 116, 97, 108]))
  fs.writeFileSync(path.join(dir, 'node_modules', 'x', 'i.js'), 'total')
  fs.writeFileSync(path.join(dir, 'bin', 'a.config'), 'total')
  fs.writeFileSync(path.join(dir, 'Leeme.md'), 'hola')
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('workspace', () => {
  it('lista un nivel, carpetas primero', async () => {
    expect((await listDir(dir)).map((n) => n.name)).toEqual(['bin', 'node_modules', 'src', 'Leeme.md'])
  })
  it('recorre sin dependencias ni compilados', async () => {
    const out: string[] = []
    for await (const f of walk(dir)) out.push(path.basename(f))
    expect(out.sort()).toEqual(['Leeme.md', 'dos.txt', 'foto.bin', 'uno.cs'])
  })
  it('busca sin distinguir mayúsculas, con la codificación real y sin binarios', async () => {
    const r = await searchDir(dir, buildMatcher('total', false), () => true)
    expect(r.results.map((x) => [x.name, x.lineNumber, x.lineText]).sort()).toEqual([['dos.txt', 1, 'Total ñ'], ['uno.cs', 2, 'var Total = 1;']])
  })
  it('filtra por tipo de archivo y saltea las carpetas pedidas', async () => {
    const f = async (o: object): Promise<string[]> => (await searchDir(dir, buildMatcher('total', false), () => true, o)).results.map((x) => x.name).sort()
    expect(await f({ files: 'cs' })).toEqual(['uno.cs'])
    expect(await f({ skip: new Set([path.join(dir, 'src', 'sub').toLowerCase()]) })).toEqual(['uno.cs'])
  })
  it('se corta si la búsqueda ya no interesa', async () => {
    expect((await searchDir(dir, buildMatcher('total', false), () => false)).results).toEqual([])
  })
})

it('mayúsculas y palabra entera: «IVA» no toca «private»', () => {
  const text = 'private IVA iva IVAn añIVA', m = (o: object): number => [...text.matchAll(buildMatcher('IVA', false, o))].length
  expect([m({}), m({ matchCase: true }), m({ wholeWord: true }), m({ matchCase: true, wholeWord: true })]).toEqual([5, 3, 2, 1])
  expect('x.y(1)'.replace(buildMatcher('y(1)', false, { matchCase: true }), 'z')).toBe('x.z')
  expect([...'uno dos unos'.matchAll(buildMatcher('uno|dos', true, { wholeWord: true }))]).toHaveLength(2)
})
