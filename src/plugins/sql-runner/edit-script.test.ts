import { describe, expect, it } from 'vitest'
import { buildApplyScript, buildStatements, countEdits, editBlocker, emptyEdits, pkSql, usedDatabase, cellInput, cellProblem, editSource, undoEdits, type EditTarget } from './edit-script'

const t: EditTarget = { table: 'dbo.accounts', columns: ['ac_id', 'ac_name', 'ac_balance'], types: ['bigint', 'nvarchar', 'money'], pk: ['AC_ID'] }
const rows = [['1', 'Ana', '10.00'], ['2', "O'Neil", null]]

describe('edit-script', () => {
  it('UPDATE sólo con lo cambiado, DELETE e INSERT por clave primaria', () => {
    const e = emptyEdits()
    e.updates.set(0, new Map([[1, 'Ana María'], [2, null]]))
    e.deleted.add(1)
    e.inserted.push(new Map([[1, 'Nuevo'], [2, '5']]))
    expect(buildStatements(t, rows, e)).toEqual([
      "UPDATE [dbo].[accounts] SET [ac_name] = N'Ana María', [ac_balance] = NULL WHERE [ac_id] = 1;",
      'DELETE FROM [dbo].[accounts] WHERE [ac_id] = 2;',
      "INSERT INTO [dbo].[accounts] ([ac_name], [ac_balance]) VALUES (N'Nuevo', 5);",
    ])
    expect(countEdits(e)).toBe(3)
  })
  it('una fila borrada no genera además su UPDATE', () => {
    const e = emptyEdits()
    e.updates.set(1, new Map([[1, 'x']]))
    e.deleted.add(1)
    expect(buildStatements(t, rows, e)).toEqual(['DELETE FROM [dbo].[accounts] WHERE [ac_id] = 2;'])
  })
  it('el script para aplicar va en transacción y verifica 1 fila por cambio', () => {
    const e = emptyEdits()
    e.updates.set(0, new Map([[1, 'B']]))
    const s = buildApplyScript(t, rows, e)
    expect(s.startsWith('SET XACT_ABORT ON;\nSET DATEFORMAT ymd;\nBEGIN TRAN;\nUPDATE')).toBe(true)
    expect(s).toContain('IF @@ROWCOUNT <> 1 BEGIN ROLLBACK; THROW 50000')
    expect(s.trim().endsWith('COMMIT;')).toBe(true)
  })
  it('editBlocker explica por qué no se puede editar', () => {
    expect(editBlocker('SELECT * FROM a JOIN b ON 1=1', 1, ['x'], ['x'])).toMatch(/JOIN/)
    expect(editBlocker('SELECT ac_name FROM accounts', 1, ['ac_name'], ['ac_id'])).toMatch(/ac_id/)
    expect(editBlocker('SELECT * FROM t', 1, ['a'], [])).toBeNull()
    expect(editBlocker('SELECT * FROM accounts', 1, ['ac_id', 'ac_name'], ['ac_id'])).toBeNull()
    expect(editBlocker('SELECT ac_id, 1 AS x FROM accounts', 1, ['ac_id', 'x'], ['ac_id'], ['ac_id', 'ac_name'])).toMatch(/\(x\)/)
  })
  it('sin clave primaria identifica la fila por todas las columnas comparables', () => {
    const all: EditTarget = { table: 't', columns: ['a', 'b', 'notas'], types: ['int', 'nvarchar', 'ntext'], pk: [], keyMode: 'all' }
    const e = emptyEdits()
    e.deleted.add(0)
    expect(buildStatements(all, [['1', null, 'largo']], e)).toEqual(['DELETE FROM [t] WHERE [a] = 1 AND [b] IS NULL;'])
  })
  it('usedDatabase toma el último USE', () => {
    expect(usedDatabase('USE wgdb_000;\n\nSELECT 1')).toBe('wgdb_000')
    expect(usedDatabase('use [mi base]\nselect 1')).toBe('mi base')
    expect(usedDatabase('SELECT 1 -- use x')).toBeNull()
  })
  it('pkSql rechaza nombres raros', () => {
    expect(() => pkSql("x'); DROP TABLE y; --")).toThrow()
    expect(pkSql('[dbo].[accounts]')).toContain("OBJECT_ID(N'[dbo].[accounts]')")
  })
})

describe('cellInput', () => {
  it('NULL escrito, vacío en números/fechas y vacío sobre NULL son NULL; vacío en texto es texto vacío', () => {
    expect(cellInput('null', 'x', 'nvarchar')).toBeNull()
    expect(cellInput('', 'Ana', 'nvarchar')).toBe('')
    expect(cellInput('', '5', 'int')).toBeNull()
    expect(cellInput('', null, 'varchar')).toBeNull()
    expect(cellInput('Ana', null, 'nvarchar')).toBe('Ana')
  })
})

describe('editSource', () => {
  const table = (sql: string): unknown => { const r = editSource(sql); return 'table' in r ? [r.table, r.database] : null }
  it('acepta un SELECT simple, con su alias de tabla, WHERE, ORDER BY y subconsultas', () => {
    expect(table('SELECT TOP (100) *\nFROM [dbo].[accounts]\n')).toEqual(['[dbo].[accounts]', undefined])
    expect(table("USE wgdb_000;\nGO\nselect a.ac_id, a.[ac_name] from accounts a with (nolock) where ac_name = 'x; DELETE' order by 1;")).toEqual(['accounts', 'wgdb_000'])
    expect(table('SELECT ac_id -- JOIN\nFROM accounts WHERE ac_id IN (SELECT x FROM b JOIN c ON 1=1)')).toEqual(['accounts', undefined])
    expect(table('SELECT * FROM otra.dbo.t')).toEqual(['dbo.t', 'otra'])
  })
  it('rechaza lo que podría escribir en otra columna o ejecutar algo más', () => {
    for (const sql of [
      'SELECT ac_id, ac_balance AS ac_type FROM accounts', 'SELECT ac_id, ac_balance ac_type FROM accounts', 'SELECT ac_id, x = ac_name FROM accounts',
      'SELECT ac_id, UPPER(ac_name) FROM accounts', 'SELECT DISTINCT ac_id FROM accounts', 'SELECT * FROM a, b', 'SELECT * FROM a JOIN b ON 1=1', 'SELECT * FROM a x, b',
      'SELECT * FROM a; DELETE FROM a', 'SELECT * FROM a WHERE x = 1 DELETE FROM a', 'SELECT * FROM a\nGO\nEXEC p', 'DELETE FROM a SELECT * FROM a', 'SELECT * INTO b FROM a',
      'SELECT * FROM (SELECT 1 a) t', 'SELECT * FROM f(1)', 'SELECT a FROM t GROUP BY a', 'SELECT * FROM a UNION SELECT * FROM b', 'SELECT * FROM srv.db.dbo.t', 'WITH t AS (SELECT 1 a) SELECT * FROM t', 'SELECT * FROM @t',
    ]) expect(table(sql), sql).toBeNull()
  })
})

describe('cuidados al guardar', () => {
  it('cellProblem frena lo que SQL Server guardaría cambiado', () => {
    expect(cellProblem('1,5', 'money')).toMatch(/punto/)
    expect(cellProblem('1.5', 'money')).toBeNull()
    expect(cellProblem('1.5', 'int')).toMatch(/entero/)
    expect(cellProblem('25/12/2026', 'datetime')).toMatch(/2026-12-31/)
    expect(cellProblem('2026-12-25 10:00:00.123', 'datetime')).toBeNull()
    expect(cellProblem('0x01', 'varbinary')).toMatch(/no se editan/)
    expect(cellProblem(null, 'int')).toBeNull()
  })
  it('los saltos de línea viajan explícitos', () => {
    const e = emptyEdits()
    e.updates.set(0, new Map([[1, "a'\r\nGO\nb"]]))
    expect(buildStatements(t, rows, e)).toEqual(["UPDATE [dbo].[accounts] SET [ac_name] = CAST(N'' AS nvarchar(max)) + N'a''' + NCHAR(13) + NCHAR(10) + N'GO' + NCHAR(10) + N'b' WHERE [ac_id] = 1;"])
  })
  it('undoEdits vuelve a lo de antes, y no se ofrece si no puede ser exacto', () => {
    const e = emptyEdits()
    e.updates.set(0, new Map<number, string | null>([[0, '9'], [1, 'Eva']]))
    const u = undoEdits({ ...t, guard: true }, rows, e)!
    expect(buildStatements({ ...t, guard: true }, u.rows, u.edits)).toEqual(["UPDATE [dbo].[accounts] SET [ac_id] = 1, [ac_name] = N'Ana' WHERE [ac_id] = 9 AND [ac_name] = N'Eva';"])
    expect(undoEdits({ ...t, types: ['bigint', 'datetime2', 'money'] }, rows, e)).toBeNull()
    e.deleted.add(1)
    expect(undoEdits(t, rows, e)).toBeNull()
  })
  it('guard: el UPDATE exige el valor que se veía', () => {
    const e = emptyEdits()
    e.updates.set(1, new Map([[1, 'x'], [2, '3']]))
    expect(buildStatements({ ...t, guard: true }, rows, e)).toEqual(["UPDATE [dbo].[accounts] SET [ac_name] = N'x', [ac_balance] = 3 WHERE [ac_id] = 2 AND [ac_name] = N'O''Neil' AND [ac_balance] IS NULL;"])
  })
})
