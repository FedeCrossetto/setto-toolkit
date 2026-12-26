import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyItem, freeName, gitMarks, moveItem } from './files'
import { addSnapshot, listSnapshots, moveSnapshots, readSnapshot } from './history'

let d = ''
const p = (...a: string[]): string => path.join(d, ...a), w = (f: string, t = 'x'): void => { fs.mkdirSync(path.dirname(p(f)), { recursive: true }); fs.writeFileSync(p(f), t) }
beforeEach(() => { d = fs.mkdtempSync(path.join(os.tmpdir(), 'setto-files-')) })
afterEach(() => fs.rmSync(d, { recursive: true, force: true }))

describe('operaciones de archivos', () => {
  it('cambia el nombre, también sólo mayúsculas, y no pisa', async () => {
    w('uno.cs'); w('dos.cs', 'dos')
    await moveItem(p('uno.cs'), p('Uno.cs')); expect(fs.readdirSync(d)).toContain('Uno.cs')
    await expect(moveItem(p('Uno.cs'), p('dos.cs'))).rejects.toThrow(/Ya existe/); expect(fs.readFileSync(p('dos.cs'), 'utf8')).toBe('dos')
    w('a/b/c.txt'); await expect(moveItem(p('a'), p('a', 'b', 'a'))).rejects.toThrow(/sí misma/)
    await expect(moveItem(p('nada'), p('x'))).rejects.toThrow(/ya no está/)
  })
  it('copia con un nombre libre', async () => {
    w('uno.cs', 'hola'); w('a/b.txt')
    expect(path.basename(await copyItem(p('uno.cs'), d))).toBe('uno - copia.cs')
    expect(path.basename(await copyItem(p('uno.cs'), d))).toBe('uno - copia 2.cs')
    expect(fs.readFileSync(await copyItem(p('uno.cs'), p('a')), 'utf8')).toBe('hola')
    expect(fs.existsSync(path.join(await copyItem(p('a'), d), 'b.txt'))).toBe(true)
    await expect(copyItem(p('a'), p('a'))).rejects.toThrow(/sí misma/)
    w('.gitignore'); expect(freeName(d, '.gitignore')).toBe('.gitignore - copia')
  })
  it('las versiones anteriores siguen al archivo', () => {
    addSnapshot(p('h'), p('src', 'a.cs'), Buffer.from('v1'), { now: 1000 })
    moveSnapshots(p('h'), p('src', 'a.cs'), p('src', 'b.cs'))
    expect(listSnapshots(p('h'), p('src', 'a.cs'))).toEqual([]); expect(readSnapshot(p('h'), p('src', 'b.cs'), '1000').toString()).toBe('v1')
    moveSnapshots(p('h'), p('src'), p('otra')); expect(listSnapshots(p('h'), p('otra', 'b.cs'))).toHaveLength(1)
  })
  it('marca lo cambiado y lo nuevo en git', async () => {
    const git = (...a: string[]): void => { execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: p('r'), stdio: 'ignore' }) }
    w('r/a.cs'); w('r/b.cs'); git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'x')
    w('r/a.cs', 'otro'); w('r/nueva/ñ.cs'); fs.rmSync(p('r', 'b.cs'))
    expect(await gitMarks([p('r'), d])).toEqual({ [p('r', 'a.cs').toLowerCase()]: 'M', [p('r', 'b.cs').toLowerCase()]: 'D', [p('r', 'nueva').toLowerCase()]: 'A' })
  }, 30_000)
})
