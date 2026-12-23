import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { AppWindow, Moon, SidebarSimple, SpeakerHigh, SpeakerSlash, Star, Sun } from '@phosphor-icons/react'
import { credentialsApi } from '../../src/plugins/credentials/data'
import type { Credential } from '../../src/plugins/credentials/types'
import { call } from '../lib/ipc'
import { go, useNav } from '../lib/nav'
import { setSounds, useSounds } from '../lib/sound'
import { setTheme, useDark } from '../lib/theme'
import { copySecret } from '../modules/passwords/copy'
import { Logo } from '../modules/passwords/Logo'
import { cx, Mark } from '../ui'
import { toastError, useHidden } from '../ui/toast'
import { MODULES } from './modules'

const ITEM = 'relative w-full flex items-center gap-2.5 h-[33px] px-2.5 rounded-lg text-left transition-colors'

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }): JSX.Element {
  const { module } = useNav()
  const dark = useDark()
  const sounds = useSounds()
  const hidden = useHidden()
  const [widget, setWidget] = useState<boolean | null>(null)
  const [top, setTop] = useState<Credential[]>([])

  useEffect(() => {
    const load = (): void => { credentialsApi.top(4).then(setTop, () => setTop([])) }
    load()
    window.addEventListener('setto2:passwords', load)
    return () => window.removeEventListener('setto2:passwords', load)
  }, [])

  useEffect(() => { call<boolean>('dock:enabled').then(setWidget, () => undefined) }, [])
  const toggleWidget = (): void => { const on = !widget; call('dock:set-enabled', on).then(() => setWidget(on), toastError) }

  return (
    <aside style={{ width: collapsed ? 60 : 224 }} className="shrink-0 flex flex-col bg-side border-r border-line overflow-hidden transition-[width] duration-300 ease-(--ease)">
      <div className={cx('drag h-12 flex items-center shrink-0', collapsed ? 'justify-center' : 'pl-4 pr-2.5 gap-2.5')}>
        {!collapsed && <><Mark size={24} /><span className="flex-1 text-[14px] font-semibold tracking-[-0.01em]">Setto</span></>}
        <button type="button" onClick={onToggle} title={collapsed ? 'Mostrar la barra (Ctrl+B)' : 'Achicar la barra (Ctrl+B)'} aria-label={collapsed ? 'Mostrar la barra' : 'Achicar la barra'} className="no-drag btn btn-ghost btn-icon"><SidebarSimple size={16} /></button>
      </div>

      <nav aria-label="Módulos" className="px-2.5 pt-2 flex flex-col gap-0.5">
        <Label collapsed={collapsed}>Espacio</Label>
        {MODULES.map((m, i) => {
          const on = module === m.id
          return (
            <button key={m.id} type="button" onClick={() => go(m.id)} aria-current={on ? 'page' : undefined} title={collapsed ? m.label : `Ctrl+${i + 1}`}
              style={{ ['--i' as string]: i }} className={cx('rise', ITEM, collapsed && 'justify-center', on ? 'text-ink font-medium' : 'text-ink-2 hover:text-ink hover:bg-hover')}>
              {on && <motion.span layoutId="nav" transition={{ type: 'spring', stiffness: 480, damping: 40 }} className="absolute inset-0 rounded-lg bg-well border border-line" />}
              <m.icon size={17} weight={on ? 'fill' : 'regular'} className="relative shrink-0" />
              {!collapsed && <span className="relative truncate">{m.label}</span>}
            </button>
          )
        })}

        <Label collapsed={collapsed}>Sistema</Label>
        <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} title={dark ? 'Pasar a claro' : 'Pasar a oscuro'} className={cx(ITEM, collapsed && 'justify-center', 'text-ink-2 hover:text-ink hover:bg-hover')}>
          {dark ? <Moon size={17} className="shrink-0" /> : <Sun size={17} className="shrink-0" />}
          {!collapsed && <><span className="flex-1 truncate">Apariencia</span><span className="text-[11.5px] text-ink-3">{dark ? 'Oscura' : 'Clara'}</span></>}
        </button>
        <button type="button" role="switch" aria-checked={sounds} aria-label="Sonidos" title={sounds ? 'Silenciar los sonidos' : 'Activar los sonidos'} onClick={() => setSounds(!sounds)} className={cx(ITEM, collapsed && 'justify-center', 'text-ink-2 hover:text-ink hover:bg-hover')}>
          {sounds ? <SpeakerHigh size={17} className="shrink-0" /> : <SpeakerSlash size={17} className="shrink-0" />}
          {!collapsed && <><span className="flex-1 truncate">Sonidos</span><span className="text-[11.5px] text-ink-3">{sounds ? 'Sí' : 'No'}</span></>}
        </button>
        {widget !== null && (
          <button type="button" role="switch" aria-checked={widget} aria-label="Widget" title={widget ? 'Ocultar el widget del escritorio' : 'Mostrar el widget en el escritorio (Ctrl+Alt+D)'} onClick={toggleWidget} className={cx(ITEM, collapsed && 'justify-center', 'text-ink-2 hover:text-ink hover:bg-hover')}>
            <AppWindow size={17} className="shrink-0" />{!collapsed && <><span className="flex-1 truncate">Widget</span><span className="text-[11.5px] text-ink-3">{widget ? 'Visible' : 'Oculto'}</span></>}
          </button>
        )}
      </nav>

      <div className="flex-1" />
      {!collapsed && top.length > 0 && (
        <div className="px-2.5 pb-3">
          <Label>Claves más usadas</Label>
          {top.filter((c) => !hidden.has(c.id)).map((c, i) => (
            <button key={c.id} type="button" title={`Copiar la contraseña de ${c.nombre}`} onClick={() => void copySecret(c, 'password')}
              style={{ ['--i' as string]: i + 6 }} className={cx('rise', ITEM, 'text-ink-2 hover:text-ink hover:bg-hover')}>
              <Logo c={c} size={18} />
              <span className="flex-1 truncate">{c.nombre}</span>
              {c.favorite && <Star size={12} weight="fill" className="text-ink-3" />}
            </button>
          ))}
        </div>
      )}
    </aside>
  )
}

function Label({ children, collapsed }: { children: string; collapsed?: boolean }): JSX.Element {
  if (collapsed) return <span className="h-3" />
  return <p className="px-2.5 pt-2.5 pb-1 text-[11.5px] text-ink-3">{children}</p>
}
