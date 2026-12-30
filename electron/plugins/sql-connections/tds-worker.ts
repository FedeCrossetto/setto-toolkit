import { parentPort } from 'worker_threads'
import type { SqlBatch } from '../../../src/plugins/sql-runner/sql-text'
import type { RunOptions } from './query-runner'
import { runTds } from './tds-runner'

/** Hilo aparte: leer un resultado grande no traba la ventana. */
export type TdsMessage = { id: number; cancel: true } | { id: number; cs: string; batches: SqlBatch[]; opts: RunOptions }

const cancels = new Map<number, () => void>()
parentPort?.on('message', (m: TdsMessage) => {
  if ('cancel' in m) { cancels.get(m.id)?.(); return }
  runTds(m.cs, m.batches, m.opts, (cancel) => cancels.set(m.id, cancel))
    .catch((e: Error) => ({ ok: false, error: e.message, sets: [], messages: [], ms: 0 }))
    .then((result) => { cancels.delete(m.id); parentPort?.postMessage({ id: m.id, result }) })
})
