import { useRef, useState, type RefObject } from 'react'
import { ArrowElbowDownRight, FolderPlus, FolderSimple, PencilSimpleLine, Play, PushPin, X, type Icon } from '@phosphor-icons/react'
import type { Used } from '../../../src/plugins/terminal/memory'
import { call } from '../../lib/ipc'
import { Button, cx, SearchInput } from '../../ui'
import { toastError } from '../../ui/toast'
import { baseName, current, drop, focusTerm, goTo, isFree, open, pin, send, tm, topCommands, topFolders, useTerminals } from './store'

const SHORT = 7

export const pickFolder = (): void => {
  call<string[]>('editor:open-folder-dialog').then((l) => l.forEach((cwd) => open({ cwd })), toastError)
}

/** Carpetas y comandos: lo fijado primero, después lo que más se usa. */
export function Panel({ search }: { search: RefObject<HTMLInputElement> }): JSX.Element {
  useTerminals()
  const [q, setQ] = useState('')
  const [all, setAll] = useState<Record<string, boolean>>({})
  const box = useRef<HTMLElement>(null)
  const cwd = current()?.cwd ?? ''
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hit = (s: string): boolean => words.every((w) => s.toLowerCase().includes(w))
  const cut = <T,>(id: string, l: T[]): T[] => (words.length || all[id] ? l : l.slice(0, SHORT))

  const folders = topFolders().filter((x) => hit(x.text))
  const known = topCommands(cwd).filter((x) => hit(x.text))
  const scripts = tm.scripts.filter((x) => hit(x) && !known.some((k) => k.pin && k.text === x))
  const learned = known.filter((x) => x.pin || !scripts.includes(x.text))
  const done = (): void => { setQ(''); focusTerm() }

  const keys = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape' && !q) { e.preventDefault(); focusTerm(); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[data-item]') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Enter') { if (i < 0 && words.length && items[0]) { e.preventDefault(); items[0].click() } return }
    e.preventDefault()
    if (e.key === 'ArrowUp' && i <= 0) search.current?.focus()
    else items[Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))]?.focus()
  }
  const more = (id: string, n: number): JSX.Element | null => (n > SHORT && !words.length
    ? <button type="button" onClick={() => setAll((s) => ({ ...s, [id]: !s[id] }))} className="h-7 px-2 text-[12px] text-ink-3 hover:text-ink">{all[id] ? 'Ver menos' : `Ver ${n - SHORT} más`}</button> : null)
  const command = (x: Used): JSX.Element => (
    <Row key={x.text} icon={x.pin ? Play : PencilSimpleLine} text={x.text} mono pinned={x.pin}
      title={`${x.text}\n${x.pin ? 'Clic: lo ejecuta' : 'Clic: lo escribe, y con Enter lo ejecutás'}`} onClick={() => { send(x.text, !!x.pin); done() }} onPin={() => pin('commands', x.text)} onDrop={() => drop('commands', x.text)} />
  )

  return (
    <aside ref={box} aria-label="Carpetas y comandos" onKeyDown={keys} className="w-[252px] shrink-0 flex flex-col min-h-0 gap-2">
      <SearchInput ref={search} value={q} onChange={setQ} placeholder="Carpetas y comandos" title="Buscar carpetas y comandos (Ctrl+P)" />
      <div className="flex-1 min-h-0 overflow-y-auto -mr-1 pr-1 flex flex-col gap-3">
        <Group title="Carpetas" action={<button type="button" aria-label="Elegir una carpeta" title="Abrir una carpeta" onClick={pickFolder} className="grid place-items-center w-6 h-6 rounded-md text-ink-3 hover:text-ink hover:bg-line/60"><FolderPlus size={14} /></button>}>
          {cut('f', folders).map((x) => (
            <Row key={x.text} icon={FolderSimple} text={baseName(x.text)} title={`${x.text}\nClic: abre una consola ahí`} on={x.text.toLowerCase() === cwd.toLowerCase()} pinned={x.pin}
              onClick={() => { open({ cwd: x.text }); done() }} onPin={() => pin('folders', x.text)} onDrop={() => drop('folders', x.text)}
              onGo={isFree() ? () => { goTo(x.text); done() } : undefined} />
          ))}
          {more('f', folders.length)}
          {!folders.length && (words.length ? null : <div className="px-2 py-1"><p className="mb-2 text-[12px] text-ink-3">Las carpetas que uses van a quedar acá.</p><Button icon={FolderPlus} onClick={pickFolder}>Elegir carpeta</Button></div>)}
        </Group>
        {!!scripts.length && (
          <Group title="De esta carpeta">
            {cut('s', scripts).map((x) => <Row key={x} icon={Play} text={x} mono title={`${x}\nClic: lo ejecuta`} onClick={() => { send(x, true); done() }} onPin={() => pin('commands', x)} />)}
            {more('s', scripts.length)}
          </Group>
        )}
        {(!!learned.length || !words.length) && (
          <Group title="Comandos">
            {cut('c', learned).map(command)}
            {more('c', learned.length)}
            {!learned.length && <p className="px-2 py-1 text-[12px] text-ink-3">Los que más uses van a aparecer acá.</p>}
          </Group>
        )}
        {!!words.length && !folders.length && !scripts.length && !learned.length && <p className="py-6 text-center text-ink-3">Sin resultados</p>}
      </div>
    </aside>
  )
}

function Group({ title, action, children }: { title: string; action?: JSX.Element; children: React.ReactNode }): JSX.Element {
  return (
    <section aria-label={title} className="flex flex-col">
      <div className="flex items-center h-6 pl-2 pr-1 mb-0.5"><h2 className="flex-1 text-[11.5px] text-ink-3">{title}</h2>{action}</div>
      {children}
    </section>
  )
}

function Row({ icon: I, text, title, mono, on, pinned, onClick, onPin, onDrop, onGo }: {
  icon: Icon; text: string; title: string; mono?: boolean; on?: boolean; pinned?: boolean; onClick: () => void; onPin: () => void; onDrop?: () => void; onGo?: () => void
}): JSX.Element {
  const mini = 'grid place-items-center w-5 h-5 rounded text-ink-3 hover:text-ink'
  return (
    <div className="hover-row relative">
      <button type="button" data-item title={title} aria-current={on || undefined} onClick={onClick}
        className={cx('w-full flex items-center gap-1.5 h-7 px-2 rounded-[7px] border text-left transition-colors', on ? 'bg-card border-line text-ink' : 'border-transparent text-ink-2 hover:bg-line/60 hover:text-ink')}>
        <I size={mono ? 11 : 14} className="shrink-0 text-ink-3" />
        <span className={cx('flex-1 truncate', mono && 'font-mono text-[11.5px]')}>{text}</span>
        {pinned && <PushPin size={11} weight="fill" className="line-info shrink-0 text-ink-3" />}
      </button>
      <span className={cx('row-actions absolute right-1 top-1 flex rounded-md', on ? 'bg-card' : 'bg-[color-mix(in_srgb,var(--line)_60%,var(--canvas))]')}>
        {onGo && !on && <button type="button" tabIndex={-1} aria-label={`Ir a ${text} en esta consola`} title="Ir ahí en esta consola" onClick={onGo} className={mini}><ArrowElbowDownRight size={12} /></button>}
        <button type="button" tabIndex={-1} aria-label={`${pinned ? 'Soltar' : 'Fijar'} ${text}`} title={pinned ? 'Soltar' : 'Fijar arriba'} onClick={onPin} className={mini}><PushPin size={11} weight={pinned ? 'fill' : 'regular'} /></button>
        {onDrop && <button type="button" tabIndex={-1} aria-label={`Quitar ${text}`} title="Quitar de la lista" onClick={onDrop} className={mini}><X size={11} /></button>}
      </span>
    </div>
  )
}
