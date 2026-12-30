import { afterEach, describe, expect, it } from 'vitest'
import { buildConnectionString } from '../../../src/plugins/connections/sql'
import { connectionProblem, friendlyError } from '../../../src/plugins/sql-runner/sql-meta'
import { splitBatches } from '../../../src/plugins/sql-runner/sql-text'
import { columns, done, doneMore, error, fakeServer, i32, info, INT, NVARCHAR, nvarchar, row, type FakeServer } from './fake-server'
import { runTds } from './tds-runner'

let server: FakeServer | null = null
afterEach(async () => { await server?.stop(); server = null })

const SELECT = 0xc1, UPDATE = 0xc5
const start = async (...a: Parameters<typeof fakeServer>): Promise<FakeServer> => (server = await fakeServer(...a))
const cs = (s: FakeServer, over: object = {}): string => buildConnectionString({ server: `127.0.0.1,${s.port}`, database: '', auth: 'sql', user: 'u', trustCert: true, ...over }, 'x', { timeoutSec: 2 })
/** Sin cifrar sólo acá: el cifrado se prueba con la app compilada. */
const run = (s: FakeServer, sql: string, opts: Partial<Parameters<typeof runTds>[2]> = {}, onStart?: (c: () => void) => void): ReturnType<typeof runTds> =>
  runTds(cs(s), splitBatches(sql), { readOnly: false, maxRows: 100, timeoutSec: 5, ...opts }, onStart, { encrypt: false })
const int = (n: number): Buffer => Buffer.concat([Buffer.from([4]), i32(n)])
/** Un entero sin signo de `size` bytes, el menos importante primero. */
const le = (n: bigint, size: number): number[] => Array.from({ length: size }, (_, i) => Number((n >> BigInt(8 * i)) & 255n))

describe('runTds: valores', () => {
  const one = async (type: number[], cell: number[], user?: number): Promise<[string | null, string]> => {
    const s = await start(() => [columns(['x', type, user]), row(cell), done(1, SELECT)])
    const r = await run(s, 'select x')
    expect(r.error).toBeUndefined()
    return [r.sets[0]!.rows[0]![0]!, r.sets[0]!.types[0]!]
  }
  it('no redondea decimales ni importes grandes', async () => {
    expect(await one([0x6c, 17, 38, 4], [17, 1, ...le(12345678901234567890123456789n, 16)])).toEqual(['1234567890123456789012345.6789', 'decimal'])
    expect(await one([0x6c, 5, 9, 2], [5, 0, ...le(5n, 4)])).toEqual(['-0.05', 'decimal'])
    expect(await one([0x6c, 9, 18, 0], [9, 1, ...le(999999999999999999n, 8)])).toEqual(['999999999999999999', 'decimal'])
    const money = 9223372036854775807n
    expect(await one([0x6e, 8], [8, ...le(money >> 32n, 4), ...le(money & 0xffffffffn, 4)])).toEqual(['922337203685477.5807', 'money'])
    expect(await one([0x6e, 4], [4, ...le(BigInt.asUintN(32, -12500n), 4)])).toEqual(['-1.2500', 'smallmoney'])
    expect(await one([0x26, 8], [8, ...le(9007199254740993n, 8)])).toEqual(['9007199254740993', 'bigint'])
  })
  it('fechas y horas como están guardadas', async () => {
    expect(await one([0x6f, 8], [8, ...le(45290n, 4), ...le(300n * 3661n + 1n, 4)])).toEqual(['2024-01-01 01:01:01.003', 'datetime'])
    // 2024-02-29 es el día 738944 desde el año 1.
    expect(await one([0x28], [3, ...le(738944n, 3)])).toEqual(['2024-02-29 00:00:00.000', 'date'])
    expect(await one([0x29, 7], [5, ...le(36_000_000_000n + 1234567n, 5)])).toEqual(['01:00:00.1234567', 'time'])
    expect(await one([0x29, 0], [3, ...le(3600n, 3)])).toEqual(['01:00:00', 'time'])
    // La hora viaja en UTC, con la diferencia en minutos.
    expect(await one([0x2b, 0], [8, ...le(3600n, 3), ...le(738944n, 3), ...le(BigInt.asUintN(16, -180n), 2)])).toEqual(['2024-02-28 22:00:00.000 -03:00', 'datetimeoffset'])
  })
  it('bit, real, binarios, guid y nulos', async () => {
    expect(await one([0x68, 1], [1, 1])).toEqual(['1', 'bit'])
    const f = Buffer.alloc(4); f.writeFloatLE(0.1)
    expect(await one([0x6d, 4], [4, ...f])).toEqual(['0.1', 'real'])
    expect(await one([0xad, 8, 0], [8, 0, ...le(0xffn, 8)], 80)).toEqual(['0xFF00000000000000', 'timestamp'])
    expect(await one([0x24, 16], [16, ...Array.from({ length: 16 }, () => 0xab)])).toEqual(['abababab-abab-abab-abab-abababababab', 'uniqueidentifier'])
    expect(await one([0x6c, 17, 38, 4], [0])).toEqual([null, 'decimal'])
    expect((await one([0xa5, 0x40, 0x1f], [70, 0, ...Array(70).fill(1)]))[0]).toBe(`0x${'01'.repeat(64)}…`)
  })
})

describe('runTds: ejecución', () => {
  it('varios resultados, mensajes y filas afectadas (las de un SELECT no cuentan)', async () => {
    const s = await start(() => [columns(['a', INT], ['b', NVARCHAR]), row(int(1), nvarchar('ñandú')), row(int(2), nvarchar('')), doneMore(2, SELECT), info('hola'), columns(['c', INT]), doneMore(0, SELECT), done(3, UPDATE)])
    const r = await run(s, 'select 1', { maxRows: 1 })
    expect(r).toMatchObject({ ok: true, messages: ['hola', '(3 filas afectadas)'] })
    expect(r.sets).toEqual([{ columns: ['a', 'b'], types: ['int', 'nvarchar'], rows: [['1', 'ñandú']], total: 2, batch: 0 }, { columns: ['c'], types: ['int'], rows: [], total: 0, batch: 0 }])
    const only = await run(s, 'select 1')
    expect(only.sets).toHaveLength(2)
  })
  it('modo lectura: abre una transacción y la deshace', async () => {
    const s = await start(() => [done(1, UPDATE)])
    const r = await run(s, 'update t set a = 1\nGO 2\nupdate t set b = 2', { readOnly: true })
    expect(r.messages).toEqual(['(1 filas afectadas)', '(1 filas afectadas)', '(1 filas afectadas)', 'Modo lectura: los cambios se deshicieron (rollback).'])
    expect(s.log.filter((l) => !l.startsWith('setup') && l !== 'close')).toEqual(['login', 'begin', 'sql update t set a = 1', 'sql update t set a = 1', 'sql update t set b = 2', 'rollback'])
  })
  it('sin modo lectura no toca transacciones, y respeta el idioma del usuario', async () => {
    const s = await start(() => [done()])
    expect((await run(s, 'update t set a = 1')).messages).toEqual([])
    expect(s.log).not.toContain('begin')
    expect(s.log.find((l) => l.startsWith('setup'))).not.toMatch(/language|dateformat|datefirst/)
  })
  it('error: lote, línea y número, sin seguir ni confirmar', async () => {
    const s = await start((sql) => (sql.includes('mal') ? [columns(['a', INT]), row(int(1)), error(208, "Invalid object name 'mal'.", 3), error(8180, 'Otro'), done(null, 0, 2)] : [columns(['a', INT]), row(int(1)), done(1, SELECT)]))
    const r = await run(s, 'select 1\nGO\nselect mal\nGO\nselect 3', { readOnly: true })
    expect(r).toMatchObject({ ok: false, phase: 'run', batch: 1, line: 3, number: 208, error: "Invalid object name 'mal'.\nOtro" })
    expect(r.sets).toHaveLength(1)
    expect(s.log).not.toContain('sql select 3')
    expect(s.log).not.toContain('commit')
  })
  it('cancelar avisa al servidor y corta la conexión', async () => {
    const s = await start(() => null)
    const r = await run(s, "waitfor delay '1'", { readOnly: true }, (cancel) => setTimeout(cancel, 150))
    expect(r).toMatchObject({ ok: false, cancelled: true, sets: [] })
    await expect.poll(() => s.log.slice(-2)).toEqual(['attention', 'close'])
  })
  it('cancelar mientras conecta', async () => {
    const s = await start(() => null, { silent: true })
    const r = await run(s, 'select 1', {}, (cancel) => setTimeout(cancel, 50))
    expect(r).toMatchObject({ cancelled: true })
    expect(r.ms).toBeLessThan(1000)
  })
  it('una consulta que se pasa del tiempo lo dice', async () => {
    const s = await start(() => null)
    expect(await run(s, 'select 1', { timeoutSec: 0.2 })).toMatchObject({ ok: false, phase: 'run', error: expect.stringContaining('tiempo máximo') })
  })
})

describe('runTds: conexión', () => {
  it('contraseña equivocada', async () => {
    const s = await start(() => null, { loginError: error(18456, "Login failed for user 'u'.") })
    const r = await run(s, 'select 1')
    expect(r).toMatchObject({ ok: false, phase: 'connect', number: 18456 })
    expect(connectionProblem(r)).toBe('auth')
  })
  it('nunca manda la contraseña sin cifrar', async () => {
    const s = await start(() => null)
    const r = await runTds(cs(s), splitBatches('select 1'), { readOnly: true, maxRows: 1, timeoutSec: 5 })
    expect(r).toMatchObject({ ok: false, phase: 'connect', error: expect.stringContaining('cifradas') })
    expect(s.log).not.toContain('login')
  })
  it('servidor apagado, que no contesta o que no existe', async () => {
    const s = await start(() => null, { silent: true })
    const slow = await run(s, 'select 1')
    expect(friendlyError(slow.error, connectionProblem(slow)).title).toBe('El servidor no responde')
    const port = s.port
    await s.stop(); server = null
    const off = await run({ ...s, port }, 'select 1')
    expect(off.error).toContain('no acepta conexiones')
    expect(connectionProblem(off)).toBe('server')
  })
  it('servidor que todavía está arrancando: corta y lo explica', async () => {
    const s = await start(() => null, { hangUp: true })
    const r = await run(s, 'select 1')
    expect(r).toMatchObject({ ok: false, phase: 'connect', error: expect.stringContaining('esperá unos segundos') })
    expect(connectionProblem(r)).toBe('server')
  })
  it('sesión de Windows: explica qué hacer', async () => {
    const r = await runTds(buildConnectionString({ server: 'x', database: '', auth: 'windows', user: '', trustCert: true }, null), [], { readOnly: true, maxRows: 1, timeoutSec: 5 })
    expect(friendlyError(r.error, connectionProblem(r)).title).toContain('sesión de Windows')
  })
})
