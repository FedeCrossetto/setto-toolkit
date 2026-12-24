import { useState } from 'react'
import { countEdits, editBlocker, editSource, emptyEdits, type CellValue, type EditTarget, type GridEdits } from '../../../src/plugins/sql-runner/edit-script'
import type { QueryResult, QuerySet } from '../../../src/plugins/sql-runner/types'
import { setDirty } from '../../lib/dirty'
import { call } from '../../lib/ipc'

/** Si el resultado se puede editar, sobre qué tabla; si no, por qué. */
export interface Editable { target: EditTarget | null; blocker: string | null }
/** Una celda: de una fila que vino de la base (`i` en `set.rows`) o de una agregada. */
export interface Ref { kind: 'row' | 'new'; i: number; c: number }

/** Cambios sin aplicar de cada ejecución: cambiar de pestaña no los pierde. */
const drafts = new Map<string, GridEdits>()
/** Pasos anteriores de cada una, para Ctrl+Z. */
const past = new Map<string, GridEdits[]>()
/** Guardándose ahora: aunque se cambie de pestaña y se vuelva, no se mandan dos veces. */
export const saving = new Set<string>()
export const pendingEdits = (runId: string | undefined): number => { const e = runId && drafts.get(runId); return e ? countEdits(e) : 0 }
const report = (): void => setDirty('sql', [...drafts.values()].some(countEdits) ? ['Consultas SQL (datos editados)'] : [])
export const dropEdits = (runId: string): void => { drafts.delete(runId); past.delete(runId); report() }

export async function findEditable(text: string, r: QueryResult, profileId: string, database: string): Promise<Editable> {
  const no = (blocker: string): Editable => ({ target: null, blocker })
  const src = editSource(text)
  if ('problem' in src) return no(src.problem)
  const db = src.database ?? database
  const meta = await call<QueryResult>('sql:meta', { profileId, database: db, kind: 'pk', table: src.table })
  if (!meta.ok || meta.sets[1]?.rows[0]?.[0] !== '1') return no('Sólo se editan tablas, no vistas ni tablas del sistema.')
  const names = (i: number): string[] => (meta.sets[i]?.rows ?? []).map((x) => x[0] ?? '')
  const set = r.sets[0]!, pk = names(0)
  const blocker = editBlocker('', r.sets.length, set.columns, pk, names(2))
  return blocker ? no(blocker) : { blocker: null, target: { table: src.table, columns: set.columns, types: set.types, pk, keyMode: pk.length ? 'pk' : 'all', guard: true, database: db } }
}

export interface Edits {
  all: GridEdits; count: number
  value: (r: Ref) => CellValue; changed: (r: Ref) => boolean; deleted: (r: Ref) => boolean
  set: (r: Ref, v: CellValue) => void; undo: (r: Ref) => void; toggleDelete: (r: Ref) => void; add: () => number; clear: () => void
  canUndo: boolean; undoLast: () => void
  /** Vuelve a un estado anterior (Deshacer un descarte) */
  restore: (e: GridEdits) => void
}
export function useEdits(runId: string, set: QuerySet): Edits {
  const [all, setAll] = useState<GridEdits>(() => drafts.get(runId) ?? emptyEdits())
  const put = (e: GridEdits): void => { if (countEdits(e) || e.inserted.length) drafts.set(runId, e); else drafts.delete(runId); report(); setAll(e) }
  const mutate = (fn: (e: GridEdits) => void): void => {
    const next: GridEdits = { updates: new Map([...all.updates].map(([k, v]) => [k, new Map(v)])), deleted: new Set(all.deleted), inserted: all.inserted.map((r) => new Map(r)) }
    fn(next)
    past.set(runId, [...(past.get(runId) ?? []), all].slice(-100))
    put(next)
  }
  const original = (r: Ref): CellValue => (r.kind === 'row' ? set.rows[r.i]?.[r.c] ?? null : null)
  const cells = (e: GridEdits, r: Ref): Map<number, CellValue> | undefined => (r.kind === 'row' ? e.updates.get(r.i) : e.inserted[r.i])
  return {
    all, count: countEdits(all),
    value: (r) => { const m = cells(all, r); return m?.has(r.c) ? m.get(r.c)! : original(r) },
    changed: (r) => !!cells(all, r)?.has(r.c),
    deleted: (r) => r.kind === 'row' && all.deleted.has(r.i),
    set: (r, v) => mutate((e) => {
      if (r.kind === 'new') { e.inserted[r.i]?.set(r.c, v); return }
      const m = e.updates.get(r.i) ?? new Map<number, CellValue>()
      if (v === original(r)) m.delete(r.c); else m.set(r.c, v)
      if (m.size) e.updates.set(r.i, m); else e.updates.delete(r.i)
    }),
    undo: (r) => mutate((e) => { const m = cells(e, r); m?.delete(r.c); if (r.kind === 'row' && !m?.size) e.updates.delete(r.i) }),
    toggleDelete: (r) => mutate((e) => { if (r.kind === 'new') e.inserted.splice(r.i, 1); else if (!e.deleted.delete(r.i)) e.deleted.add(r.i) }),
    add: () => { mutate((e) => { e.inserted.push(new Map()) }); return all.inserted.length },
    clear: () => { past.delete(runId); put(emptyEdits()) },
    canUndo: !!past.get(runId)?.length,
    undoLast: () => { const p = past.get(runId); const prev = p?.pop(); if (prev) put(prev) },
    restore: (e) => { past.delete(runId); put(e) },
  }
}
