import { Connection, Request, type ConnectionConfiguration } from 'tedious'
import type { SqlBatch } from '../../../src/plugins/sql-runner/sql-text'
import type { QueryResult, QuerySet } from '../../../src/plugins/sql-runner/types'
import { parseConnectionString, serverTarget } from '../../../src/plugins/connections/sql'
import type { RunOptions } from './query-runner'
import { cell, typeName } from './tds-values'

/**
 * Consultas sin Windows (Mac y Linux): habla con SQL Server con tedious (JavaScript puro).
 * Mismo resultado que el ejecutor de Windows: varios lotes, varios resultados por lote, PRINT,
 * filas afectadas, línea del error y modo lectura en una transacción que se deshace.
 *
 * Cada consulta abre su conexión y la cierra: si quedó algo a medias, el servidor lo deshace.
 * La conexión va siempre cifrada; si el servidor no puede, falla en vez de mandar la contraseña a la vista.
 */
type ConnOptions = NonNullable<ConnectionConfiguration['options']>
interface TdsError extends Error { code?: string; number?: number; lineNumber?: number; errors?: TdsError[]; cause?: unknown }
interface Token { rowCount?: number; curCmd: number }
type Handler = Record<'onDone' | 'onDoneInProc' | 'onDoneProc', (t: Token) => void>

/** Código de SELECT en el aviso de fin: sus filas no son «afectadas». */
const CMD_SELECT = 0xc1
const CANCELLED = 'Consulta cancelada'

/** El motivo de red queda adentro: en `cause` o en la lista de intentos (uno por dirección). */
const reasons = (e: unknown): string => {
  const x = e as TdsError & { code?: string } | undefined
  return x ? [x.code, x.message, reasons(x.cause), ...(x.errors ?? []).map(reasons)].join(' ') : ''
}

function connectError(e: TdsError, server: string, trust: boolean): string {
  const all = reasons(e)
  if (e.code === 'ELOGIN') return e.message
  if (e.code === 'EINSTLOOKUP') return `No se encontró la instancia de ${server}. Probá con la dirección y el puerto: servidor,puerto`
  if (/ENOTFOUND|EAI_AGAIN/.test(all)) return `No se encuentra el servidor ${server}`
  if (/ECONNREFUSED/.test(all)) return `${server} no acepta conexiones en ese puerto`
  if (/ECONNRESET|socket hang up|connection lost|unexpected end of message/i.test(all)) return `${server} cortó la conexión. Si recién lo prendiste, esperá unos segundos y probá otra vez.`
  if (e.code === 'ETIMEOUT' || /ETIMEDOUT|EHOSTUNREACH|ENETUNREACH/.test(all)) return `Se agotó el tiempo de espera al conectar con ${server}`
  if (/did not negotiate encryption/.test(all)) return `${server} no acepta conexiones cifradas`
  if (!trust && /certificate|altnames|self.signed/i.test(all)) return `El certificado de ${server} no es de confianza: ${e.message}`
  return e.message
}

export function runTds(cs: string, batches: SqlBatch[], opts: RunOptions, onStart?: (cancel: () => void) => void, extra: ConnOptions = {}): Promise<QueryResult> {
  const started = Date.now()
  const c = parseConnectionString(cs)
  const sets: QuerySet[] = [], messages: string[] = []
  const fail = (error: string, more: Partial<QueryResult> = {}): QueryResult => ({ ok: false, error, sets, messages, ms: Date.now() - started, ...more })
  const cancelledResult = (): QueryResult => ({ ok: false, error: CANCELLED, cancelled: true, sets: [], messages: [], ms: Date.now() - started })
  if (c.windowsAuth) return Promise.resolve(fail('Tu sesión de Windows sólo sirve desde una PC con Windows. Usá un usuario y contraseña de SQL Server.', { phase: 'connect', batch: 0 }))
  const target = serverTarget(c.server)

  const conn = new Connection({
    server: target.host,
    authentication: { type: 'default', options: { userName: c.user, password: c.password } },
    options: {
      ...(target.instance ? { instanceName: target.instance } : { port: target.port ?? 1433 }),
      ...(c.database && { database: c.database }),
      encrypt: true,
      trustServerCertificate: c.trustCert,
      // Los SQL Server viejos sólo hablan TLS 1.0. Se acepta únicamente si ya se eligió confiar en el certificado.
      ...(c.trustCert && { cryptoCredentialsDetails: { minVersion: 'TLSv1' as const } }),
      connectTimeout: (c.timeoutSec || 15) * 1000,
      requestTimeout: opts.timeoutSec * 1000,
      appName: c.appName || 'Setto',
      lowerCaseGuids: true,
      // Idioma y formato de fecha: los del usuario en el servidor, como en Windows.
      ...({ language: null, dateFormat: null, datefirst: null } as object),
      ...extra,
    },
  })

  let cancelled = false, affected: number | null = null, counting = false
  let abort: (() => void) | null = null
  onStart?.(() => { cancelled = true; if (abort) abort(); else conn.close() })

  // Los eventos de tedious no dicen si el conteo es de un SELECT: se mira antes de que los reparta.
  const inner = conn as unknown as { createTokenStreamParser: (m: unknown, h: Handler) => unknown }
  const create = inner.createTokenStreamParser.bind(conn)
  inner.createTokenStreamParser = (m, h) => {
    for (const k of ['onDone', 'onDoneInProc', 'onDoneProc'] as const) {
      const on = h[k].bind(h)
      h[k] = (t) => { if (counting && t.rowCount !== undefined && t.curCmd !== CMD_SELECT) affected = (affected ?? 0) + t.rowCount; on(t) }
    }
    return create(m, h)
  }
  let loginNumber: number | undefined
  conn.on('errorMessage', (t: { number: number }) => { loginNumber ??= t.number })
  conn.on('infoMessage', (t: { number: number; message: string }) => { if (counting) messages.push(t.message) })

  /** Un lote. Un resultado cortado por un error no se muestra a medias. */
  const batch = (sql: string, index: number): Promise<void> => new Promise((resolve, reject) => {
    let set: QuerySet | null = null
    const close = (): void => { if (set && !(req as { error?: Error }).error) sets.push(set); set = null }
    const req = new Request(sql, (err) => {
      counting = false; abort = null
      if (err) { reject(err); return }
      close()
      if (affected !== null) messages.push(`(${affected} filas afectadas)`)
      resolve()
    })
    req.on('columnMetadata', (cols) => {
      close()
      const list = cols as unknown as (Parameters<typeof typeName>[0] & { colName: string })[]
      set = { columns: list.map((x) => x.colName), types: list.map(typeName), rows: [], total: 0, batch: index }
    })
    req.on('row', (cells: { value: unknown; metadata: Parameters<typeof cell>[1] }[]) => {
      if (!set) return
      set.total++
      if (set.rows.length < opts.maxRows) set.rows.push(cells.map((x) => cell(x.value, x.metadata)))
    })
    req.on('done', close); req.on('doneInProc', close); req.on('doneProc', close)
    affected = null; counting = true
    abort = () => conn.cancel()
    conn.execSqlBatch(req)
  })
  const step = (run: (done: (e?: Error | null) => void) => void): Promise<void> => new Promise((resolve, reject) => run((e) => (e ? reject(e) : resolve())))

  return (async () => {
    let connect = 0, at = 0, opened = false
    try {
      await step((done) => conn.connect(done))
      conn.on('error', () => { /* se cortó: lo informa la consulta en curso */ })
      if (cancelled) return cancelledResult()
      opened = true
      // Entre lotes no hay nada que avisarle al servidor: alcanza con la marca.
      abort = () => undefined
      connect = Date.now() - started
      if (opts.readOnly) await step((done) => conn.beginTransaction(done))
      for (; at < batches.length; at++) {
        for (let k = 0; k < batches[at]!.repeat; k++) {
          if (cancelled) return cancelledResult()
          await batch(batches[at]!.sql, at)
        }
      }
      if (cancelled) return cancelledResult()
      if (opts.readOnly) { await step((done) => conn.rollbackTransaction(done)); messages.push('Modo lectura: los cambios se deshicieron (rollback).') }
      const ms = Date.now() - started
      return { ok: true, sets, messages, ms, time: { connect, server: ms - connect, bytes: 0 } }
    } catch (e) {
      if (cancelled) return cancelledResult()
      const err = e as TdsError
      if (!opened) return fail(connectError(err, c.server, c.trustCert), { phase: 'connect', batch: 0, line: null, number: loginNumber ?? null })
      const list = err.errors?.length ? err.errors : [err]
      const first = list[0]!
      const text = first.code === 'ETIMEOUT' ? `La consulta superó el tiempo máximo (${opts.timeoutSec} s)` : list.map((x) => x.message).join('\n')
      return fail(text, { phase: 'run', batch: at, line: first.lineNumber ?? null, number: first.number ?? null })
    } finally { conn.close() }
  })()
}
