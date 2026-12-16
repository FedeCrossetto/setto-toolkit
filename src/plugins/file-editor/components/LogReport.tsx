import { useEffect, useState } from 'react'
import { Modal } from '../../../core/components/Modal'
import type { analyzeLog } from '../logReport'

export function LogReport({ text, partial, onClose, onJump }: {
  text: string; partial: boolean; onClose: () => void; onJump: (line: number) => void
}): JSX.Element {
  const [snapshot, setSnapshot] = useState(text)
  const [result, setResult] = useState<ReturnType<typeof analyzeLog>>()
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(50)
  useEffect(() => {
    const worker = new Worker(new URL('../logReport.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = e => setResult(e.data)
    worker.onerror = () => setFailed(true)
    worker.postMessage(snapshot)
    return () => worker.terminate()
  }, [snapshot])
  const term = query.trim().toLowerCase()
  const groups = result?.groups.filter(g => (filter === 'all' || filter === g.level) &&
    (!term || [g.message, ...g.trace].some(s => s.toLowerCase().includes(term)))) ?? []
  const stale = snapshot !== text
  return <Modal open onClose={onClose} width={790} title="Análisis de log"
    subtitle={'Análisis local · ' + (partial ? 'Solo el fragmento cargado' : 'Contenido del editor') + ' · Agrupado por mensaje similar'}>
    <div className="flex flex-col gap-3 p-4">
      {stale && <button className="ui-btn ui-btn-outline" onClick={() => {
        setResult(undefined); setFailed(false); setSnapshot(text)
      }}>El contenido cambió. Actualizar análisis</button>}
      {!result ? <p>{failed ? 'No se pudo analizar el contenido.' : 'Analizando…'}</p> : <>
        <div className="flex flex-wrap gap-2">
          {['all', 'error', 'warn'].map((id,i) => <button key={id} aria-pressed={id === filter}
            className={'ui-btn ui-btn-sm ' + (filter === id ? 'ui-btn-primary' : 'ui-btn-ghost')}
            onClick={() => setFilter(id)}>{[result.groups.length + ' grupos', result.errors + ' errores', result.warnings + ' avisos'][i]}</button>)}
          <input className="ui-input flex-1 px-2" placeholder="Buscar mensaje o traza" aria-label="Buscar mensaje o traza"
            value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        {!!result.omitted && <p className="text-warning">Límite de 5000 grupos. Se omitieron {result.omitted} eventos.</p>}
        <div className="max-h-[50vh] overflow-auto">
          {!groups.length && <p className="p-4">No se encontraron coincidencias.</p>}
          {groups.slice(0, limit).map(g => <div key={g.first} className="hairline-b py-3">
            <div className="flex gap-2 items-start">
              <strong className={g.level === 'error' ? 'text-error' : 'text-warning'}>{g.count}×</strong>
              <code className="break-all text-xs">{g.message}</code>
            </div>
            {!!g.trace.length && <pre className="text-on-surface-variant text-xs whitespace-pre-wrap break-all my-2">{g.trace.join('\n')}</pre>}
            {[...new Set([g.first, g.last])].map(n => <button key={n} disabled={stale}
              className="ui-btn ui-btn-sm ui-btn-ghost" onClick={() => onJump(n)}>Línea {n}</button>)}
          </div>)}
          {groups.length > limit && <button className="ui-btn ui-btn-outline" onClick={() => setLimit(limit + 50)}>Mostrar más</button>}
        </div>
      </>}
    </div>
  </Modal>
}
