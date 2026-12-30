import { spawn, type ChildProcess } from 'child_process'
import type { SqlBatch } from '../../../src/plugins/sql-runner/sql-text'
import type { QueryResult } from '../../../src/plugins/sql-runner/types'
import createTdsWorker from './tds-worker?nodeWorker'
import type { TdsMessage } from './tds-worker'

/**
 * En Windows ejecuta las consultas con System.Data.SqlClient (.NET Framework, viene con Windows) vía
 * PowerShell: instancias con nombre, Windows auth, varios lotes (GO), varios
 * resultados por lote y mensajes PRINT.
 *
 * Rápido: el trabajo pesado (leer filas y armar el JSON) lo hace C# compilado una vez
 * (Add-Type) en UN proceso de PowerShell que queda encendido y recibe un pedido por línea
 * (por stdin, nunca en la línea de comandos). Cada pedido corre en su propio hilo, así que
 * varios a la vez comparten el proceso: arrancarlo y compilar tarda ~5 s, y hacerlo en
 * paralelo para cada uno llegaba a 11 s. SqlClient reutiliza además las conexiones abiertas.
 * Cancelar le avisa al servidor (SqlCommand.Cancel) y descarta esa conexión, así lo que
 * hubiera quedado abierto en una transacción se deshace.
 *
 * Modo lectura: todo corre dentro de una transacción que se deshace al final.
 *
 * En Mac y Linux las corre tds-runner.ts, en un hilo aparte (tds-worker.ts).
 */
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Add-Type -ReferencedAssemblies System.Data, System.Web.Extensions, System.Xml -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

public static class SettoSql {
  static void Str(StringBuilder sb, string s) {
    if (s == null) { sb.Append("null"); return; }
    sb.Append('"');
    foreach (char ch in s) {
      switch (ch) {
        case '"': sb.Append("\\\""); break;
        case '\\': sb.Append("\\\\"); break;
        case '\n': sb.Append("\\n"); break;
        case '\r': sb.Append("\\r"); break;
        case '\t': sb.Append("\\t"); break;
        default:
          if (ch < 0x20 || ch == '\u2028' || ch == '\u2029') sb.Append("\\u").Append(((int)ch).ToString("x4"));
          else sb.Append(ch);
          break;
      }
    }
    sb.Append('"');
  }

  static string Cell(SqlDataReader r, int i) {
    if (r.IsDBNull(i)) return null;
    object v = r.GetValue(i);
    if (v is DateTime) return ((DateTime)v).ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture);
    if (v is DateTimeOffset) return ((DateTimeOffset)v).ToString("yyyy-MM-dd HH:mm:ss.fff zzz", CultureInfo.InvariantCulture);
    byte[] b = v as byte[];
    if (b != null) { int n = Math.Min(b.Length, 64); return "0x" + BitConverter.ToString(b, 0, n).Replace("-", "") + (b.Length > 64 ? "\u2026" : ""); }
    if (v is bool) return ((bool)v) ? "1" : "0";
    IFormattable f = v as IFormattable;
    if (f != null) return f.ToString(null, CultureInfo.InvariantCulture);
    return Convert.ToString(v, CultureInfo.InvariantCulture);
  }

  class Job { public SqlCommand Cmd; public bool Cancelled, Opened, Answered; }
  static readonly Dictionary<string, Job> Jobs = new Dictionary<string, Job>();
  static readonly object Out = new object();

  // Directo y de una vez: Console.Out manda de a 256 letras, y un resultado grande eran miles de avisos a la app.
  static readonly Stream Stdout = Console.OpenStandardOutput();
  static void Write(string line) {
    byte[] data = new UTF8Encoding(false).GetBytes(line + "\n");
    lock (Out) { Stdout.Write(data, 0, data.Length); Stdout.Flush(); }
  }
  /** Una sola respuesta por pedido: al cancelar mientras conecta se contesta antes de que Open termine. */
  static void Answer(Job job, string line) {
    lock (job) { if (job.Answered) return; job.Answered = true; }
    Write(line);
  }
  static string Failed(string id, string error, bool cancelled) {
    var sb = new StringBuilder("{\"id\":").Append(id).Append(",\"ok\":false,\"error\":");
    Str(sb, error);
    if (cancelled) sb.Append(",\"cancelled\":true");
    return sb.Append(",\"sets\":[],\"messages\":[],\"ms\":0}").ToString();
  }

  /** Pedidos: "id<tab>json" para ejecutar, "cancel<tab>id" para cancelar. */
  public static void Serve() {
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      int cut = line.IndexOf('\t');
      if (cut <= 0) continue;
      string head = line.Substring(0, cut), rest = line.Substring(cut + 1);
      if (head == "cancel") { Cancel(rest.Trim()); continue; }
      var job = new Job();
      lock (Jobs) Jobs[head] = job;
      new Thread(() => {
        string res;
        try { res = Run(rest, job); }
        catch (Exception ex) { res = Failed(head, ex.Message, false); }
        lock (Jobs) Jobs.Remove(head);
        Answer(job, res);
      }) { IsBackground = true }.Start();
    }
  }

  static void Cancel(string id) {
    Job job;
    lock (Jobs) { if (!Jobs.TryGetValue(id, out job)) return; }
    SqlCommand cmd;
    bool opened;
    lock (job) { job.Cancelled = true; cmd = job.Cmd; opened = job.Opened; }
    if (!opened) { Answer(job, Failed(id, "Consulta cancelada", true)); return; }
    // En otro hilo: avisarle al servidor puede demorar y no tiene que frenar a los demás pedidos.
    if (cmd != null) ThreadPool.QueueUserWorkItem(_ => { try { cmd.Cancel(); } catch { } });
  }

  static string Run(string json, Job job) {
    var js = new JavaScriptSerializer();
    js.MaxJsonLength = int.MaxValue;
    var req = (Dictionary<string, object>)js.DeserializeObject(json);
    string id = Convert.ToString(req["id"], CultureInfo.InvariantCulture);
    string cs = (string)req["cs"];
    bool readOnly = (bool)req["readOnly"];
    int maxRows = Convert.ToInt32(req["maxRows"]);
    int timeout = Convert.ToInt32(req["timeoutSec"]);
    object[] batches = (object[])req["batches"];
    var sw = Stopwatch.StartNew();
    long connect = 0;
    var msgs = new List<string>();
    var sets = new StringBuilder();
    int setCount = 0, bi = 0;
    bool opened = false;
    using (var c = new SqlConnection(cs)) {
      c.InfoMessage += (s, e) => { foreach (SqlError er in e.Errors) msgs.Add(er.Message); };
      try {
        c.StatisticsEnabled = true;
        c.Open();
        lock (job) { if (job.Cancelled) return Failed(id, "Consulta cancelada", true); job.Opened = true; }
        opened = true;
        connect = sw.ElapsedMilliseconds;
        SqlTransaction tx = readOnly ? c.BeginTransaction() : null;
        foreach (object bo in batches) {
          var b = (Dictionary<string, object>)bo;
          string sql = (string)b["sql"];
          int rep = Convert.ToInt32(b["repeat"]);
          for (int k = 0; k < rep; k++) {
            using (var cmd = c.CreateCommand()) {
              cmd.CommandText = sql;
              cmd.CommandTimeout = timeout;
              if (tx != null) cmd.Transaction = tx;
              lock (job) { if (job.Cancelled) throw new OperationCanceledException(); job.Cmd = cmd; }
              using (var r = cmd.ExecuteReader()) {
                do {
                  if (r.FieldCount > 0) {
                    // Cada resultado se arma aparte: si falla a mitad, no queda JSON roto.
                    var one = new StringBuilder();
                    one.Append("{\"columns\":[");
                    for (int i = 0; i < r.FieldCount; i++) { if (i > 0) one.Append(','); Str(one, r.GetName(i)); }
                    one.Append("],\"types\":[");
                    for (int i = 0; i < r.FieldCount; i++) { if (i > 0) one.Append(','); Str(one, r.GetDataTypeName(i)); }
                    one.Append("],\"rows\":[");
                    int total = 0, written = 0;
                    while (r.Read()) {
                      total++;
                      if ((total & 255) == 0 && job.Cancelled) throw new OperationCanceledException();
                      if (written < maxRows) {
                        if (written > 0) one.Append(',');
                        one.Append('[');
                        for (int i = 0; i < r.FieldCount; i++) { if (i > 0) one.Append(','); Str(one, Cell(r, i)); }
                        one.Append(']');
                        written++;
                      }
                    }
                    one.Append("],\"total\":").Append(total).Append(",\"batch\":").Append(bi).Append('}');
                    if (setCount++ > 0) sets.Append(',');
                    sets.Append(one.ToString());
                  }
                } while (r.NextResult());
                r.Close();
                lock (job) job.Cmd = null;
                if (r.RecordsAffected >= 0) msgs.Add("(" + r.RecordsAffected + " filas afectadas)");
              }
            }
          }
          bi++;
        }
        if (tx != null) { tx.Rollback(); msgs.Add("Modo lectura: los cambios se deshicieron (rollback)."); }
        return Result(id, true, null, null, null, null, bi, sets, msgs, sw, connect, c);
      } catch (Exception ex0) {
        if (job.Cancelled) {
          // Que no vuelva al grupo de conexiones: al cerrarse de verdad, el servidor deshace lo que quedó abierto.
          try { SqlConnection.ClearPool(c); } catch { }
          return Failed(id, "Consulta cancelada", true);
        }
        Exception ex = ex0.GetBaseException();
        int? line = null, num = null;
        SqlException se = (ex as SqlException) ?? (ex0 as SqlException);
        if (se != null) { line = se.LineNumber; num = se.Number; }
        return Result(id, false, ex.Message, line, num, opened ? "run" : "connect", bi, sets, msgs, sw, connect, c);
      }
    }
  }

  static string Result(string id, bool ok, string error, int? line, int? number, string phase, int batch, StringBuilder sets, List<string> msgs, Stopwatch sw, long connect, SqlConnection c) {
    var sb = new StringBuilder();
    sb.Append("{\"id\":").Append(id).Append(",\"ok\":").Append(ok ? "true" : "false");
    if (error != null) { sb.Append(",\"error\":"); Str(sb, error); }
    if (line.HasValue) sb.Append(",\"line\":").Append(line.Value);
    if (number.HasValue) sb.Append(",\"number\":").Append(number.Value);
    if (phase != null) sb.Append(",\"phase\":\"").Append(phase).Append("\",\"batch\":").Append(batch);
    sb.Append(",\"sets\":[").Append(sets.ToString()).Append("],\"messages\":[");
    for (int i = 0; i < msgs.Count; i++) { if (i > 0) sb.Append(','); Str(sb, msgs[i]); }
    sb.Append("],\"ms\":").Append(sw.ElapsedMilliseconds);
    try {
      var st = c.RetrieveStatistics();
      sb.Append(",\"time\":{\"connect\":").Append(connect).Append(",\"server\":").Append(Convert.ToInt64(st["NetworkServerTime"])).Append(",\"bytes\":").Append(Convert.ToInt64(st["BytesReceived"])).Append('}');
    } catch { }
    return sb.Append('}').ToString();
  }
}
'@
[SettoSql]::Serve()
`

const ENCODED = Buffer.from(SCRIPT, 'utf16le').toString('base64')

export interface RunOptions { readOnly: boolean; maxRows: number; timeoutSec: number }

interface Pending { started: number; done: (r: QueryResult) => void }
interface Job { cs: string; batches: SqlBatch[]; opts: RunOptions }
interface Worker { dead: boolean; buf: string[]; err: string; pending: Map<number, Pending>; run: (id: number, job: Job) => void; cancel: (id: number) => void; kill: () => void }

let worker: Worker | null = null
let nextId = 1

const failed = (error: string, started: number, cancelled = false): QueryResult => ({ ok: false, error, ...(cancelled && { cancelled }), sets: [], messages: [], ms: Date.now() - started })

function normalize(r: QueryResult): QueryResult {
  // ConvertTo-Json deja un solo elemento como objeto en vez de lista en algunos casos.
  r.sets = (Array.isArray(r.sets) ? r.sets : r.sets ? [r.sets] : []).map((s) => ({
    ...s,
    columns: Array.isArray(s.columns) ? s.columns : [s.columns as unknown as string],
    types: Array.isArray(s.types) ? s.types : s.types ? [s.types as unknown as string] : [],
    rows: (Array.isArray(s.rows) ? s.rows : []).map((row) => (Array.isArray(row) ? row : [row as unknown as string | null])),
  }))
  r.messages = Array.isArray(r.messages) ? r.messages : r.messages ? [r.messages as unknown as string] : []
  delete (r as QueryResult & { id?: unknown }).id
  return r
}

function getWorker(): Worker {
  if (worker && !worker.dead) return worker
  return (worker = process.platform === 'win32' ? windowsWorker() : tdsWorker())
}

/** Se cerró solo: lo que estaba en curso termina con error y el próximo pedido abre otro. */
function gone(w: Worker): void {
  if (w.dead) return
  w.dead = true
  if (worker === w) worker = null
  const why = (w.err.trim() || 'El ejecutor de consultas se cerró').slice(0, 500)
  for (const job of [...w.pending.values()]) job.done(failed(why, job.started))
}

function tdsWorker(): Worker {
  const t = createTdsWorker({})
  const send = (m: TdsMessage): void => t.postMessage(m)
  const w: Worker = {
    dead: false, buf: [], err: '', pending: new Map(),
    run: (id, job) => send({ id, ...job }),
    cancel: (id) => send({ id, cancel: true }),
    kill: () => void t.terminate(),
  }
  t.on('message', (m: { id: number; result: QueryResult }) => w.pending.get(m.id)?.done(m.result))
  t.on('error', (e) => { w.err = e.message; gone(w) })
  t.on('exit', () => gone(w))
  return w
}

function windowsWorker(): Worker {
  const p: ChildProcess = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED], { windowsHide: true })
  const w: Worker = {
    dead: false, buf: [], err: '', pending: new Map(),
    run: (id, { cs, batches, opts }) => { p.stdin?.write(`${id}\t${JSON.stringify({ id, cs, batches, readOnly: opts.readOnly, maxRows: opts.maxRows, timeoutSec: opts.timeoutSec })}\n`) },
    cancel: (id) => { p.stdin?.write(`cancel\t${id}\n`) },
    kill: () => { p.kill() },
  }
  p.stdout?.setEncoding('utf8')
  p.stdout?.on('data', (d: string) => {
    // Se junta recién al llegar el fin de línea: releer todo con cada pedazo trababa la app con resultados grandes.
    const parts = d.split('\n')
    for (let i = 0; i < parts.length; i++) {
      w.buf.push(parts[i]!)
      if (i === parts.length - 1) break
      const line = w.buf.join('').trim()
      w.buf = []
      const id = Number(/^\{"id":(\d+)/.exec(line)?.[1])
      const job = w.pending.get(id)
      if (!job) continue
      try { job.done(normalize(JSON.parse(line) as QueryResult)) }
      catch { job.done(failed('Respuesta inválida del ejecutor de consultas', job.started)) }
    }
  })
  p.stderr?.on('data', (d: Buffer) => { w.err = (w.err + d.toString()).slice(-2000) })
  p.stdin?.on('error', () => { /* se cerró: lo resuelve 'exit' */ })
  p.on('exit', () => gone(w))
  p.on('error', (e) => { w.err = `No se pudo ejecutar PowerShell: ${e.message}`; gone(w) })
  return w
}

/** Deja el proceso listo (al abrir la app y al entrar a Consultas o Conexiones) para que la primera consulta no espere. */
export function warmUp(): void {
  getWorker()
}

/** Cierra el proceso (al salir de la app). */
export function shutdownWorkers(): void {
  const w = worker
  worker = null
  try { w?.kill() } catch { /* ya terminó */ }
}

/** Corre la consulta; `onStart` recibe cómo cancelarla. */
export function runQuery(cs: string, batches: SqlBatch[], opts: RunOptions, onStart?: (cancel: () => void) => void): Promise<QueryResult> {
  return new Promise((resolve) => {
    const started = Date.now()
    const w = getWorker()
    const id = nextId++
    const timers: ReturnType<typeof setTimeout>[] = []
    const cancel = (): void => {
      const ask = (): void => { if (w.pending.has(id) && !w.dead) w.cancel(id) }
      ask()
      // Repetido: si el aviso llega justo antes de que el servidor empiece, se pierde.
      timers.push(setTimeout(ask, 400), setTimeout(ask, 1500), setTimeout(() => job.done(failed('Consulta cancelada. El servidor todavía puede estar deshaciendo lo que hizo.', started, true)), 10_000))
    }
    const job: Pending = {
      started,
      done: (r) => {
        if (!w.pending.delete(id)) return
        timers.forEach(clearTimeout)
        if (!r.ok && !r.ms) r.ms = Date.now() - started
        resolve(r)
      },
    }
    w.pending.set(id, job)
    // Red de seguridad por si algo se cuelga: cada lote ya tiene su propio límite en el servidor.
    const steps = batches.reduce((n, b) => n + Math.max(1, b.repeat), 0)
    timers.push(setTimeout(() => { cancel(); job.done(failed('La consulta no respondió a tiempo', started)) }, Math.min(2 ** 31 - 1, (opts.timeoutSec * steps + 30) * 1000)))
    onStart?.(cancel)
    w.run(id, { cs, batches, opts })
  })
}
