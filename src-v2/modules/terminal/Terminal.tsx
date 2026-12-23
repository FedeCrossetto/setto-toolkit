import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Broom, CaretDown, CaretUp, Copy, DotsThree, FolderOpen, FolderPlus, Keyboard, MagnifyingGlass, Moon, PencilSimple, Plus, SidebarSimple, TerminalWindow, X } from '@phosphor-icons/react'
import { findIn } from '../../../src/plugins/terminal/memory'
import { useActive } from '../../lib/hooks'
import { call } from '../../lib/ipc'
import { useLook } from '../../lib/look'
import { clearIntent, useNav } from '../../lib/nav'
import { Button, cx, Empty, IconButton } from '../../ui'
import { confirm, Modal } from '../../ui/modal'
import { ContextMenu, Menu, type MenuAction } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { Panel, pickFolder } from './Panel'
import {
  activate, background, close, closeOthers, current, focusTerm, insertPaths, label, memory, mounted, moveTab, open, refit, rename, restyle, send, setMemory, setVisible, shellLabel, start, tm,
  useTerminals, type Term,
} from './store'

const SHORTCUTS: [string, string][] = [
  ['Ctrl+T', 'Nueva consola en la misma carpeta'], ['Ctrl+Shift+W', 'Cerrar la consola'], ['Ctrl+Tab', 'Pasar a la siguiente'], ['F2', 'Cambiar el nombre'],
  ['Ctrl+P', 'Buscar carpetas y comandos'], ['Ctrl+Shift+E', 'Mostrar u ocultar el panel'], ['Ctrl+F', 'Buscar en la consola'], ['Ctrl+C', 'Copiar lo elegido o cortar lo que corre'],
  ['Ctrl+V', 'Pegar'], ['Botón derecho', 'Copiar lo elegido o pegar'], ['Ctrl+rueda', 'Tamaño de la letra'], ['↑', 'Comando anterior'],
]

export function Terminal(): JSX.Element {
  useTerminals()
  const active = useActive()
  const { intents } = useNav()
  const look = useLook()
  const host = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [finding, setFinding] = useState(0)
  const [naming, setNaming] = useState<string | null>(null)
  const [help, setHelp] = useState(false)
  const [drag, setDrag] = useState(false)
  const t = current()

  useEffect(() => { start().catch(toastError) }, [])
  useEffect(() => { setVisible(active); if (active) requestAnimationFrame(() => { refit(); focusTerm() }) }, [active])
  // Los colores salen de las variables del tema, que ya están puestas cuando cambia el aspecto.
  useEffect(restyle, [look, memory.dark])
  useLayoutEffect(() => {
    if (!host.current) return
    host.current.replaceChildren(...(t ? [t.el] : []))
    if (t) { mounted(t); focusTerm() }
  }, [t])
  useEffect(() => {
    let raf = 0
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(refit) })
    ro.observe(host.current!)
    return () => { ro.disconnect(); cancelAnimationFrame(raf) }
  }, [])
  useEffect(() => { void document.fonts.ready.then(restyle) }, [])

  const togglePanel = useCallback((): void => { setMemory({ panel: !memory.panel }); if (!memory.panel) focusTerm() }, [])
  // Al instante: si no, las primeras letras caerían en la consola.
  const find = useCallback((): void => flushSync(() => setFinding((n) => n + 1)), [])
  useEffect(() => {
    if (!active) return
    const key = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey && !e.altKey, k = e.key.toLowerCase(), cur = current()
      // Fuera de la consola, Ctrl+W y Ctrl+R cierran o recargan la ventana si nadie los toma.
      if (mod && ['w', 'r'].includes(k) && !(e.target as HTMLElement).closest?.('.xterm')) e.preventDefault()
      if (document.querySelector('[role=dialog]')) return
      const run = ((): (() => void) | null => {
        if (e.key === 'F2') return () => { if (cur) setNaming(cur.id) }
        if (!mod) return null
        if (e.key === 'Tab') return () => { const n = tm.list.length; if (n > 1) activate(tm.list[(tm.list.findIndex((x) => x.id === tm.active) + (e.shiftKey ? -1 : 1) + n) % n]!.id) }
        if (e.shiftKey) return k === 'w' ? () => { if (cur) void close(cur) } : k === 'e' ? togglePanel : null
        if (k === 't') return () => { open() }
        if (k === 'f') return cur ? find : null
        if (k === 'p') return () => { if (!memory.panel) flushSync(() => setMemory({ panel: true })); search.current?.focus(); search.current?.select() }
        return null
      })()
      if (run) { e.preventDefault(); e.stopPropagation(); run() }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [active, find, togglePanel])

  const intent = intents.terminal
  useEffect(() => {
    if (!intent || !tm.ready) return
    clearIntent('terminal')
    const p = intent.payload
    if (intent.action === 'new') open()
    else if (intent.action === 'open-here' && typeof p === 'string') open({ cwd: p })
    else if (intent.action === 'run' && typeof p === 'string') send(p, false)
  }, [intent, tm.ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const forgetAll = async (): Promise<void> => {
    if (await confirm({ title: '¿Olvidar los comandos?', message: 'Se borran de esta lista los que no fijaste. El historial propio de la consola (flecha ↑) no se toca.', confirmLabel: 'Olvidar', danger: true })) setMemory({ commands: memory.commands.filter((x) => x.pin) })
  }
  return (
    <div className="h-full p-3 flex gap-3" onDragOver={(e) => { if (t && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false) }}
      onDrop={(e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); setDrag(false); const l = [...e.dataTransfer.files].map((f) => window.api.pathForFile(f)).filter(Boolean); if (t && l.length) insertPaths(t, l) }}>
      {memory.panel && <Panel search={search} />}
      <div className={cx('card flex-1 min-w-0 flex flex-col overflow-hidden transition-shadow', drag && 'ring-2 ring-blue/50')}>
        <div className="flex items-center gap-1 h-11 px-1.5 border-b border-line shrink-0">
          <IconButton icon={SidebarSimple} label={`${memory.panel ? 'Ocultar' : 'Mostrar'} carpetas y comandos (Ctrl+Shift+E)`} onClick={togglePanel} />
          <TabBar naming={naming} setNaming={setNaming} />
          <IconButton icon={Plus} label="Nueva consola (Ctrl+T)" onClick={() => open()} />
          <Menu items={[
            ...tm.shells.map((s) => ({ label: s.label, icon: TerminalWindow, onClick: () => { open({ shell: s.cmd }) } })), null,
            { label: 'Elegir carpeta…', icon: FolderPlus, onClick: pickFolder },
            ...(t && t.shell !== (memory.shell || 'powershell.exe') ? [null, { label: `Abrir siempre ${shellLabel(t.shell)}`, onClick: () => { setMemory({ shell: t.shell }); toast(`Las nuevas van a ser ${shellLabel(t.shell)}`) } }] : []),
          ]} trigger={(p) => <button {...p} type="button" aria-label="Elegir qué consola abrir" title="Elegir qué consola abrir" className="btn btn-ghost h-7! w-5! p-0! -ml-1"><CaretDown size={11} /></button>} />
          <span className="flex-1" />
          <IconButton icon={MagnifyingGlass} label="Buscar en la consola (Ctrl+F)" disabled={!t} onClick={find} />
          <Menu items={[
            { label: 'Copiar todo', icon: Copy, disabled: !t, onClick: () => { navigator.clipboard.writeText(textOf(t!)).then(() => toast('Copiado'), toastError) } },
            { label: 'Limpiar', icon: Broom, disabled: !t, onClick: () => { t!.x.clear(); t!.x.focus() } },
            { label: 'Mostrar en el Explorador', icon: FolderOpen, disabled: !t?.cwd, onClick: () => { call('editor:reveal', t!.cwd).catch(toastError) } },
            null,
            { label: memory.dark ? 'Usar los colores del tema' : 'Consola siempre oscura', icon: Moon, onClick: () => setMemory({ dark: !memory.dark }) },
            { label: memory.learn ? 'No recordar comandos' : 'Recordar comandos', onClick: () => setMemory({ learn: !memory.learn }) },
            { label: 'Olvidar los comandos', disabled: !memory.commands.some((x) => !x.pin), onClick: () => void forgetAll() },
            null,
            { label: 'Atajos de teclado', icon: Keyboard, onClick: () => setHelp(true) },
          ]} trigger={(p) => <IconButton {...p} icon={DotsThree} size={18} label="Más opciones" />} />
        </div>
        <div className="flex-1 min-h-0 relative" style={{ background: t ? background() : undefined }}>
          <div ref={host} className="code absolute inset-0 overflow-hidden" />
          {t && finding > 0 && <Find key={t.id} t={t} focus={finding} onClose={() => { setFinding(0); focusTerm() }} />}
          {t && t.blank && (t.state === 'starting' || t.state === 'on') && <p role="status" className="fade absolute left-4 top-3 text-ink-3 pointer-events-none">Abriendo {shellLabel(t.shell)}…</p>}
          {!t && tm.ready && (
            <Empty icon={TerminalWindow} title="No hay consolas abiertas" text="Abrí una acá o elegí la carpeta donde querés trabajar.">
              <Button icon={FolderPlus} onClick={pickFolder}>Elegir carpeta</Button>
              <Button variant="primary" icon={Plus} onClick={() => open()}>Nueva consola</Button>
            </Empty>
          )}
        </div>
        {t && (
          <div className="flex items-center gap-3 h-[30px] px-3 border-t border-line text-[11.5px] text-ink-3 shrink-0">
            <button type="button" title="Copiar la ruta" onClick={() => { navigator.clipboard.writeText(t.cwd).then(() => toast('Ruta copiada'), toastError) }} className="min-w-0 truncate hover:text-ink">{t.cwd}</button>
            <span className="flex-1" />
            {t.busy && <span className="shrink-0">Corriendo</span>}
            <span className="shrink-0">{shellLabel(t.shell)}</span>
          </div>
        )}
      </div>
      <Modal open={help} onClose={() => setHelp(false)} title="Atajos de la terminal" width={680}>
        <dl className="grid grid-cols-2 gap-x-8">
          {SHORTCUTS.map(([keys, what]) => <div key={keys} className="flex items-center gap-3 min-h-[33px] border-b border-line"><dt className="flex-1 text-ink-2">{what}</dt><dd><span className="kbd whitespace-nowrap">{keys}</span></dd></div>)}
        </dl>
      </Modal>
    </div>
  )
}

/** Renglones de la consola, con los que se partieron por el ancho vueltos a unir. */
function rows(t: Term): { text: string; y: number }[] {
  const b = t.x.buffer.active, out: { text: string; y: number }[] = []
  for (let y = 0; y < b.length; y++) {
    const l = b.getLine(y)
    if (!l) continue
    const next = b.getLine(y + 1)?.isWrapped, text = l.translateToString(!next)
    if (l.isWrapped && out.length) out[out.length - 1]!.text += text; else out.push({ text, y })
  }
  return out
}
const textOf = (t: Term): string => rows(t).map((r) => r.text).join('\n').trimEnd()

function Find({ t, focus, onClose }: { t: Term; focus: number; onClose: () => void }): JSX.Element {
  const input = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const [round, setRound] = useState(0)
  useLayoutEffect(() => { input.current?.focus(); input.current?.select(); setRound((n) => n + 1) }, [focus])
  const hits = useMemo(() => { const l = rows(t); return findIn(l.map((r) => r.text), q).map((h) => ({ y: l[h.row]!.y, col: h.col })) }, [t, q, round]) // eslint-disable-line react-hooks/exhaustive-deps
  // Se empieza por lo último que salió, que es lo que se suele buscar.
  useEffect(() => setI(Math.max(0, hits.length - 1)), [hits])
  const h = hits[i]
  useEffect(() => {
    if (!h) { t.x.clearSelection(); return }
    const y = h.y + Math.floor(h.col / t.x.cols)
    t.x.select(h.col % t.x.cols, y, q.length)
    t.x.scrollToLine(Math.max(0, y - Math.floor(t.x.rows / 2)))
  }, [h, q.length, t])
  const step = (d: number): void => { if (hits.length) setI((i + d + hits.length) % hits.length) }
  return (
    <div role="search" className="absolute z-10 right-3 top-2.5 flex items-center gap-0.5 h-10 pl-3 pr-1.5 rounded-[11px] bg-card border border-line shadow-pop animate-[pop_.18s_var(--ease)]">
      <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la consola" aria-label="Buscar en la consola" className="w-44 bg-transparent outline-none placeholder:text-ink-3"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose() } else if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? 1 : -1) } }} />
      <span role="status" className="min-w-14 text-right text-[11.5px] text-ink-3 tabular-nums">{q && (hits.length ? `${i + 1} de ${hits.length}` : 'Nada')}</span>
      <IconButton icon={CaretUp} size={13} label="Anterior (Enter)" onClick={() => step(-1)} />
      <IconButton icon={CaretDown} size={13} label="Siguiente (Shift+Enter)" onClick={() => step(1)} />
      <IconButton icon={X} size={13} label="Cerrar la búsqueda (Esc)" onClick={onClose} />
    </div>
  )
}

function TabBar({ naming, setNaming }: { naming: string | null; setNaming: (id: string | null) => void }): JSX.Element {
  const bar = useRef<HTMLDivElement>(null)
  const dragged = useRef<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuAction | null)[] } | null>(null)
  useEffect(() => { bar.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) })
  const onMenu = (e: React.MouseEvent, t: Term): void => {
    e.preventDefault()
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: 'Cambiar el nombre', icon: PencilSimple, hint: 'F2', onClick: () => setNaming(t.id) },
      { label: 'Otra en la misma carpeta', icon: Plus, onClick: () => { open({ cwd: t.cwd, shell: t.shell }) } }, null,
      { label: 'Cerrar', icon: X, hint: 'Ctrl+Shift+W', onClick: () => void close(t) },
      { label: 'Cerrar las demás', disabled: tm.list.length < 2, onClick: () => void closeOthers(t) },
    ] })
  }
  const named = (t: Term, v: string | null): void => { if (v !== null) rename(t, v); setNaming(null); focusTerm() }
  return (
    <div ref={bar} role="tablist" aria-label="Consolas abiertas" onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY }} className="flex items-center gap-0.5 min-w-0 overflow-x-auto [&::-webkit-scrollbar]:hidden">
      {tm.list.map((t) => {
        const on = t.id === tm.active, name = label(t)
        if (naming === t.id) return (
          <input key={t.id} aria-label="Nombre de la consola" autoFocus defaultValue={t.name || name} placeholder="Nombre" className="field h-[30px]! w-36! shrink-0" onFocus={(e) => e.target.select()} onBlur={(e) => named(t, e.target.value === name && !t.name ? null : e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = t.name || name; e.currentTarget.blur() } }} />
        )
        return (
          <div key={t.id} role="tab" aria-selected={on} tabIndex={-1} title={`${t.cwd || shellLabel(t.shell)}${t.busy ? '\nHay algo corriendo' : ''}`} draggable
            onDragStart={(e) => { dragged.current = t.id; e.dataTransfer.effectAllowed = 'move' }} onDragEnter={() => { if (dragged.current) moveTab(dragged.current, t.id) }} onDragOver={(e) => { if (dragged.current) e.preventDefault() }} onDragEnd={() => { dragged.current = null }}
            onPointerDown={(e) => { if (e.button === 0 && !(e.target as HTMLElement).closest('button')) activate(t.id) }} onClick={focusTerm} onDoubleClick={() => setNaming(t.id)} onAuxClick={(e) => { if (e.button === 1) void close(t) }} onContextMenu={(e) => onMenu(e, t)}
            className={cx('hover-row relative flex items-center gap-1.5 h-[30px] pl-2.5 pr-7 rounded-lg border max-w-56 shrink-0 text-[12.5px] transition-colors', on ? 'bg-well border-line text-ink' : 'border-transparent text-ink-3 hover:text-ink hover:bg-hover')}>
            <span className={cx('truncate', t.state === 'ended' && 'line-through')}>{name}</span>
            {(t.busy || t.news) && <span aria-label={t.news ? 'Terminó' : 'Hay algo corriendo'} className={cx('line-info absolute right-3 w-1.5 h-1.5 rounded-full', t.news ? 'bg-green' : 'bg-ink-3 animate-pulse')} />}
            <button type="button" tabIndex={-1} aria-label={`Cerrar ${name}`} onClick={(e) => { e.stopPropagation(); void close(t) }} className={cx('absolute right-1.5 grid place-items-center w-[18px] h-[18px] rounded text-ink-3 hover:text-ink hover:bg-line', (!on || t.busy || t.news) && 'row-actions')}><X size={10} /></button>
          </div>
        )
      })}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  )
}
