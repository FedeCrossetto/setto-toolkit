import { describe, expect, it } from 'vitest'
import { messageText, outcome } from './outcome'
import type { QueryResult } from './types'

const res = (messages: string[], sets = 0): QueryResult => ({ ok: true, ms: 5, messages, sets: Array.from({ length: sets }, () => ({ columns: ['a'], types: ['int'], rows: [], total: 0, batch: 0 })) })

describe('outcome', () => {
  it('cambios aplicados: suma las filas de cada lote', () => {
    expect(outcome(res(["Changed database context to 'x'.", '(1 filas afectadas)']), 'UPDATE t SET a = 1 WHERE b = 2', false)).toMatchObject({ tone: 'ok', affected: 1, title: 'Se ejecutó correctamente: 1 fila afectada', short: '1 fila afectada' })
    expect(outcome(res(['(2 filas afectadas)', '(1200 filas afectadas)']), 'x', false).short).toBe('1.202 filas afectadas')
  })
  it('0 filas avisa', () => { expect(outcome(res(['(0 filas afectadas)']), 'UPDATE t SET a = 1 WHERE 1 = 0', false)).toMatchObject({ tone: 'warn', affected: 0 }) })
  it('sin conteo (CREATE, NOCOUNT, SELECT) no inventa un número', () => {
    expect(outcome(res([]), 'CREATE TABLE t (a int)', false)).toEqual({ tone: 'ok', affected: null, title: 'Se ejecutó correctamente' })
    expect(outcome(res(['Modo lectura: los cambios se deshicieron (rollback).'], 1), 'SELECT 1', true)).toMatchObject({ tone: 'ok', affected: null })
  })
  it('modo lectura: aclara que no se guardó', () => {
    expect(outcome(res(['(3 filas afectadas)']), 'DELETE t WHERE a = 1', true)).toMatchObject({ tone: 'warn', short: 'No se guardó' })
    expect(outcome(res(['(3 filas afectadas)'], 1), 'DELETE t WHERE a = 1 SELECT * FROM t', true).tone).toBe('warn')
    expect(outcome(res([]), 'CREATE TABLE t (a int)', true).tone).toBe('warn')
  })
  it('transacción sin COMMIT', () => {
    const m = ['(1 filas afectadas)']
    expect(outcome(res(m), 'BEGIN TRAN\nUPDATE t SET a = 1 -- commit después', false).title).toContain('Falta el COMMIT')
    expect(outcome(res(m), 'begin transaction UPDATE t SET a = 1 rollback', false).title).toContain('se deshicieron')
    expect(outcome(res(m), 'BEGIN TRAN UPDATE t SET a = 1 COMMIT', false).tone).toBe('ok')
    expect(outcome(res(m), "UPDATE t SET a = 'begin tran' WHERE b = 1", false).tone).toBe('ok')
  })
  it('mensajes en singular', () => { expect(messageText('(1 filas afectadas)')).toBe('(1 fila afectada)'); expect(messageText('hola')).toBe('hola') })
})
