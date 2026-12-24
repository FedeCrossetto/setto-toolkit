import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { grepArgs, parseLine } from './engine'
import { headOf, Mirror } from './mirror'

let root = '', repo = ''
const git = (dir: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, encoding: 'latin1', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const commit = (text: string): void => { fs.writeFileSync(path.join(repo, 'src', 'a.cs'), text); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'x') }
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'setto-mirror-')); repo = path.join(root, 'un repo (x86)')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true }); git(repo, 'init', '-q'); commit('primera aguja\n')
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

// Abre git muchas veces: con todas las pruebas a la vez puede tardar.
describe('copia compacta para buscar', { timeout: 40_000 }, () => {
  it('lee HEAD igual que git: rama, empaquetado, suelto y otra carpeta de trabajo', async () => {
    const sha = git(repo, 'rev-parse', 'HEAD')
    expect(await headOf(repo)).toBe(sha)
    git(repo, 'pack-refs', '--all'); expect(await headOf(repo)).toBe(sha)
    const wt = path.join(root, 'otra'); git(repo, 'worktree', 'add', '-q', '-b', 'rama', wt); expect(await headOf(wt)).toBe(sha)
    git(wt, 'checkout', '-q', '--detach'); expect(await headOf(wt)).toBe(sha)
    expect(await headOf(root)).toBe('')
  })
  it('se arma, se nota vieja, se actualiza y se borra', async () => {
    const steps: number[] = [], m = new Mirror(path.join(root, 'copia.git'), (p) => steps.push(p.done))
    const find = (ref: string, files = ''): string[] => git(m.dir, ...grepArgs({ query: 'aguja', files }, ref)).split('\n').map((l) => parseLine(l, /aguja/)!.text)
    expect(await m.fresh(repo)).toBeNull()
    await m.sync([repo])
    const ref = (await m.fresh(repo))!
    expect(find(ref, 'cs')).toEqual(['primera aguja'])
    commit('segunda aguja\n'); expect(await m.fresh(repo)).toBeNull()
    await m.sync([repo]); expect(find((await m.fresh(repo))!)).toEqual(['segunda aguja'])
    expect(steps).toEqual([0, 1, 0, 1])
    expect(await new Mirror(m.dir).fresh(repo)).toBe(ref)
    await m.sync([]); expect(fs.existsSync(m.dir)).toBe(false)
  })
})
