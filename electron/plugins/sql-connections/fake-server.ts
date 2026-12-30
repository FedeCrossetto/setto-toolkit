import net from 'net'
import tls from 'tls'
import { duplexPair, type Duplex } from 'stream'

/** Servidor de mentira para las pruebas: habla lo justo de TDS 7.4 y contesta lo que diga `reply`. */
const u8 = (n: number): Buffer => Buffer.from([n])
export const u16 = (n: number): Buffer => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
export const i32 = (n: number): Buffer => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b }
const u64 = (n: number): Buffer => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
const text = (s: string): Buffer => Buffer.from(s, 'utf16le')
const short = (s: string): Buffer => Buffer.concat([u8(s.length), text(s)])
const sized = (type: number, body: Buffer): Buffer => Buffer.concat([u8(type), u16(body.length), body])

export const done = (rows: number | null = null, cmd = 0, status = 0): Buffer => Buffer.concat([u8(0xfd), u16(status | (rows === null ? 0 : 0x10)), u16(cmd), u64(rows ?? 0)])
/** Con otra sentencia después. */
export const doneMore = (rows: number | null = null, cmd = 0): Buffer => done(rows, cmd, 1)
const notice = (type: number, number: number, cls: number, msg: string, line: number): Buffer => sized(type, Buffer.concat([i32(number), u8(1), u8(cls), u16(msg.length), text(msg), short('FAKE'), short(''), i32(line)]))
export const error = (number: number, msg: string, line = 1): Buffer => notice(0xaa, number, 16, msg, line)
export const info = (msg: string): Buffer => notice(0xab, 0, 0, msg, 1)
/** Columnas: nombre, bytes del tipo y, si hace falta, el tipo de usuario. */
export const columns = (...cols: [name: string, type: number[], userType?: number][]): Buffer =>
  Buffer.concat([u8(0x81), u16(cols.length), ...cols.map(([name, type, user = 0]) => Buffer.concat([i32(user), u16(1), Buffer.from(type), short(name)]))])
export const row = (...cells: (Buffer | number[])[]): Buffer => Buffer.concat([u8(0xd1), ...cells.map((c) => Buffer.from(c))])
export const nvarchar = (s: string): Buffer => Buffer.concat([u16(s.length * 2), text(s)])
export const NVARCHAR = [0xe7, 0x40, 0x1f, 9, 4, 0xd0, 0, 0x34]
export const INT = [0x26, 4]

export interface FakeServer { port: number; log: string[]; stop: () => Promise<void> }

/** `reply` devuelve los bloques de la respuesta, o null para no contestar hasta que se cancele. */
export async function fakeServer(reply: (sql: string) => Buffer[] | null, opts: { tls?: { key: string; cert: string }; loginError?: Buffer; silent?: boolean; hangUp?: boolean } = {}): Promise<FakeServer> {
  const log: string[] = []
  const sockets = new Set<net.Socket>()
  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.on('error', () => undefined).on('close', () => { sockets.delete(socket); log.push('close') })
    if (opts.silent) return
    if (opts.hangUp) { socket.once('data', () => socket.end()); return }
    let out: Duplex = socket, shaking: Duplex | null = null
    const send = (body: Buffer, type = 4): void => {
      for (let at = 0; at === 0 || at < body.length; at += 4000) {
        const part = body.subarray(at, at + 4000), head = Buffer.alloc(8)
        head[0] = type; head[1] = at + 4000 >= body.length ? 1 : 0
        head.writeUInt16BE(part.length + 8, 2)
        out.write(Buffer.concat([head, part]))
      }
    }
    const message = (type: number, body: Buffer): void => {
      if (type === 0x12 && shaking) { shaking.write(body); return }
      if (type === 0x12) {
        // Versión 16.0 y si acepta cifrado (1) o no (2).
        send(Buffer.from([0, 0, 11, 0, 6, 1, 0, 17, 0, 1, 0xff, 16, 0, 0, 0, 0, 0, opts.tls ? 1 : 2]))
        if (opts.tls) secure(opts.tls)
        return
      }
      if (type === 0x10) {
        log.push(out === socket ? 'login' : 'login tls')
        const ack = sized(0xad, Buffer.concat([u8(1), Buffer.from([0x74, 0, 0, 4]), short('Fake'), Buffer.from([16, 0, 0, 0])]))
        send(opts.loginError ? Buffer.concat([opts.loginError, done(null, 0, 2)]) : Buffer.concat([ack, done()]))
        return
      }
      if (type === 6) { log.push('attention'); send(done()); send(done(null, 0, 0x20)); return } // cierra el pedido y después confirma el aviso
      const rest = body.subarray(body.readUInt32LE(0))
      if (type === 0x0e) {
        const begin = rest.readUInt16LE(0) === 5
        log.push(begin ? 'begin' : rest.readUInt16LE(0) === 8 ? 'rollback' : 'commit')
        const id = Buffer.from([8, 1, 2, 3, 4, 5, 6, 7, 8])
        send(Buffer.concat([sized(0xe3, begin ? Buffer.concat([u8(8), id, u8(0)]) : Buffer.concat([u8(10), u8(0), id])), done()]))
        return
      }
      const sql = rest.toString('utf16le')
      if (/^set ansi_nulls on/.test(sql)) { log.push(`setup ${sql.replace(/\n/g, '; ')}`); send(done()); return }
      log.push(`sql ${sql}`)
      const answer = reply(sql)
      if (answer) send(Buffer.concat(answer))
    }
    const listen = (from: Duplex): ((d: Buffer) => void) => {
      let buf = Buffer.alloc(0), body: Buffer[] = []
      const on = (d: Buffer): void => {
        buf = Buffer.concat([buf, d])
        while (buf.length >= 8 && buf.length >= buf.readUInt16BE(2)) {
          const size = buf.readUInt16BE(2), type = buf[0]!, last = buf[1]! & 1
          body.push(buf.subarray(8, size)); buf = buf.subarray(size)
          if (last) { const all = Buffer.concat(body); body = []; message(type, all) }
        }
      }
      from.on('data', on)
      return on
    }
    const plain = listen(socket)
    /** Como SQL Server: el saludo TLS viaja dentro de paquetes TDS y después todo va por TLS. */
    const secure = (cred: { key: string; cert: string }): void => {
      const [mine, theirs] = duplexPair()
      shaking = theirs
      const wrap = (d: Buffer): void => send(d, 0x12)
      theirs.on('data', wrap)
      const t = new tls.TLSSocket(mine, { isServer: true, ...cred, maxVersion: 'TLSv1.2' })
      t.on('error', () => socket.destroy()).on('secure', () => setImmediate(() => {
        theirs.off('data', wrap); socket.off('data', plain)
        shaking = null; out = t
        theirs.pipe(socket); socket.pipe(theirs)
      }))
      listen(t)
    }
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  return {
    port: (server.address() as net.AddressInfo).port, log,
    stop: () => { sockets.forEach((s) => s.destroy()); return new Promise((ok) => server.close(() => ok())) },
  }
}
