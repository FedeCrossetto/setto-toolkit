import { useEffect, useState } from 'react'
import { ArrowRight, ClipboardText, Database, Image, Key, Lock, Notebook, Plus, Wallet } from '@phosphor-icons/react'
import { credentialsApi, loadLocalCredentialList } from '../../../src/plugins/credentials/data'
import type { Credential } from '../../../src/plugins/credentials/types'
import type { ClipView } from '../../../src/core/clip-utils'
import { KIND_LABEL } from '../../../src/core/clip-actions'
import { captureUrl, thumbUrl, type CaptureLite, type CaptureQueryResult } from '../../../src/plugins/captures/types'
import type { QueryHistoryEntry } from '../../../src/plugins/sql-runner/types'
import { call } from '../../lib/ipc'
import { fmtMoney } from '../../../src/plugins/gastos/format'
import { ago, ms, plural } from '../../lib/format'
import { usePoll } from '../../lib/hooks'
import { go } from '../../lib/nav'
import { at, Button, Chip, PageHeader, Stat } from '../../ui'
import { toast, toastError, useHidden } from '../../ui/toast'
import { useDue } from '../expenses/reminders'
import { copySecret } from '../passwords/copy'
import { Logo } from '../passwords/Logo'

const hello = (h: number): string => (h < 6 ? 'Buenas noches' : h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches')

export function Home(): JSX.Element {
  const hidden = useHidden()
  const due = useDue()
  const [clips, setClips] = useState<ClipView[]>([])
  const [shots, setShots] = useState<CaptureQueryResult | null>(null)
  const [keys, setKeys] = useState(0)
  const [top, setTop] = useState<Credential[]>([])
  const [hist, setHist] = useState<QueryHistoryEntry[]>([])

  usePoll(() => { call<ClipView[]>('clipboard:history').then(setClips, () => undefined) }, 2000)
  usePoll(() => {
    call<CaptureQueryResult>('captures:query', { limit: 5 }).then(setShots, () => undefined)
    loadLocalCredentialList().then((r) => setKeys(r.items.length), () => undefined)
    call<QueryHistoryEntry[]>('sql:history-get').then(setHist, () => undefined)
    credentialsApi.top(5).then(setTop, () => undefined)
  }, 30_000)
  useEffect(() => window.api.on('captures:changed', () => { call<CaptureQueryResult>('captures:query', { limit: 5 }).then(setShots, () => undefined) }), [])

  const now = new Date()
  const today = hist.filter((h) => new Date(h.at).toDateString() === now.toDateString()).length
  const date = now.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
  const recent = clips.filter((c) => !hidden.has(c.id)).slice(0, 6)
  return (
    <div className="p-5 flex flex-col gap-3 max-w-[1240px] mx-auto">
      <PageHeader title={hello(now.getHours())} subtitle={date.charAt(0).toUpperCase() + date.slice(1)}>
        <Button icon={Notebook} onClick={() => go('notes', 'new')}>Nueva nota</Button>
        <Button icon={Key} onClick={() => go('passwords', 'new')}>Nueva clave</Button>
        <Button variant="primary" icon={Plus} onClick={() => go('sql', 'open-sql', { sql: '' })}>Nueva consulta</Button>
      </PageHeader>

      <section className="rise card p-3 grid grid-cols-4 gap-2.5" style={at(2)}>
        <Stat icon={ClipboardText} label="Textos copiados" value={clips.length} i={3} onClick={() => go('clipboard', 'text')} />
        <Stat icon={Image} label="Capturas" value={shots?.facets.count ?? 0} i={4} onClick={() => go('clipboard', 'images')} />
        <Stat icon={Key} label="Claves" value={keys} i={5} onClick={() => go('passwords')} />
        <Stat icon={Database} label="Consultas hoy" value={today} i={6} onClick={() => go('sql')} />
      </section>

      {due && due.count > 0 && (
        <button type="button" onClick={() => go('expenses', 'due')} style={at(4)} className="rise card flex items-center gap-2.5 h-11 px-4 text-left hover:bg-hover transition-colors">
          <Wallet size={15} className="text-ink-2" />
          <span className="flex-1 truncate">{due.count === 1 ? 'Falta pagar 1 servicio' : `Falta pagar ${plural(due.count, 'servicio', 'servicios')}`} este mes{due.total > 0 && <span className="text-ink-3">, unos {fmtMoney(due.total)}</span>}</span>
          {due.soon > 0 && <Chip tone="amber">{due.soon === 1 ? '1 por vencer' : `${due.soon} por vencer`}</Chip>}
          <ArrowRight size={12} className="text-ink-3" />
        </button>
      )}

      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
        <Panel title="Últimos copiados" i={5} onMore={() => go('clipboard', 'text')}>
          {recent.map((c, i) => (
            <Row key={c.id} i={i + 7} title="Copiar de nuevo" onClick={() => { call('clipboard:copy', c.id).then(() => toast('Copiado'), toastError) }}>
              {c.sensitive ? <Lock size={14} className="text-ink-3 shrink-0" /> : null}
              <span className="flex-1 truncate text-ink">{c.sensitive ? c.masked : c.text.trim().replace(/\s+/g, ' ')}</span>
              <Chip>{c.sensitive ? 'Oculto' : KIND_LABEL[c.kind]}</Chip>
              <span className="w-20 text-right text-ink-3">{ago(c.at)}</span>
            </Row>
          ))}
          {!recent.length && <Nothing>Lo que copies con Ctrl+C aparece acá.</Nothing>}
        </Panel>
        <Panel title="Claves más usadas" i={6} onMore={() => go('passwords')}>
          {top.filter((c) => !hidden.has(c.id)).map((c, i) => (
            <Row key={c.id} i={i + 8} title="Copiar la contraseña" onClick={() => void copySecret(c, 'password')}>
              <Logo c={c} size={20} /><span className="truncate text-ink">{c.nombre}</span><span className="flex-1 truncate text-right text-ink-3">{c.usuario}</span>
            </Row>
          ))}
          {!top.length && <Nothing>Las claves que más copies quedan a mano acá.</Nothing>}
        </Panel>
        <Panel title="Últimas consultas" i={8} onMore={() => go('sql')}>
          {hist.slice(0, 5).map((h, i) => (
            <Row key={h.id} i={i + 10} title="Abrir en una pestaña nueva" onClick={() => go('sql', 'open-query', { title: '', sql: h.sql, profileId: h.profileId, database: h.database })}>
              <span className="flex-1 truncate font-mono text-[12px] text-ink">{h.sql.replace(/\s+/g, ' ')}</span>
              <span className="truncate max-w-32 text-ink-3">{h.profileName}</span>
              <Chip tone={h.ok ? 'neutral' : 'red'} dot={!h.ok}>{h.ok ? ms(h.ms) : 'Error'}</Chip>
            </Row>
          ))}
          {!hist.length && <Nothing>Las consultas que ejecutes quedan guardadas acá.</Nothing>}
        </Panel>
        <Panel title="Últimas capturas" i={9} onMore={() => go('clipboard', 'images')}>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {(shots?.items ?? []).filter((s) => !hidden.has(s.id)).slice(0, 4).map((s: CaptureLite, i) => (
              <button key={s.id} type="button" title={s.title} onClick={() => go('clipboard', 'capture', s.id)} style={at(i + 11)}
                className="rise aspect-video rounded-lg overflow-hidden bg-well border border-line hover:border-line-strong transition-colors">
                <img src={thumbUrl(s.file)} alt={s.title} loading="lazy" className="w-full h-full object-cover object-top" onError={(e) => { const u = captureUrl(s.file); if (!e.currentTarget.src.startsWith(u)) e.currentTarget.src = u }} />
              </button>
            ))}
          </div>
          {!shots?.items.length && <Nothing>Tus capturas de pantalla se guardan solas acá.</Nothing>}
        </Panel>
      </div>
    </div>
  )
}

function Panel({ title, children, onMore, i }: { title: string; children: React.ReactNode; onMore: () => void; i: number }): JSX.Element {
  return (
    <section className="rise card p-3 min-w-0" style={at(i)}>
      <div className="flex items-center h-7 px-1.5 mb-1">
        <h2 className="flex-1 font-medium">{title}</h2>
        <button type="button" onClick={onMore} className="flex items-center gap-1 text-[12px] text-ink-3 hover:text-ink transition-colors">Ver todo <ArrowRight size={11} /></button>
      </div>
      {children}
    </section>
  )
}
function Row({ children, onClick, title, i }: { children: React.ReactNode; onClick: () => void; title: string; i: number }): JSX.Element {
  return <button type="button" title={title} onClick={onClick} style={at(i)} className="rise w-full h-[38px] flex items-center gap-2.5 px-1.5 text-left border-b border-line last:border-0 hover:bg-hover transition-colors">{children}</button>
}
const Nothing = ({ children }: { children: string }): JSX.Element => <p className="px-1.5 py-8 text-center text-ink-3">{children}</p>
