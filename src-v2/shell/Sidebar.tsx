import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { SidebarSimple, Star } from '@phosphor-icons/react'
import { credentialsApi } from '../../src/plugins/credentials/data'
import type { Credential } from '../../src/plugins/credentials/types'
import { go, useNav } from '../lib/nav'
import { copySecret } from '../modules/passwords/copy'
import { Logo } from '../modules/passwords/Logo'
import { cx, Mark } from '../ui'
import { useHidden } from '../ui/toast'
import { MODULES } from './modules'

const MAC = window.api.platform === 'darwin'
/** Ancho de los botones de ventana de macOS con sus márgenes: no cambia con el tamaño de la app. */
const LIGHTS = 'calc(84px / var(--zoom, 1))'
const ITEM = 'relative w-full flex items-center gap-2.5 h-8.25 px-2.5 rounded-lg text-left transition-colors'

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }): JSX.Element {
  const { module } = useNav()
  const hidden = useHidden()
  const [top, setTop] = useState<Credential[]>([])

  useEffect(() => {
    const load = (): void => { credentialsApi.top(4).then(setTop, () => setTop([])) }
    load()
    window.addEventListener('setto2:passwords', load)
    return () => window.removeEventListener('setto2:passwords', load)
  }, [])

  const toggle = <button type="button" onClick={onToggle} title={collapsed ? 'Mostrar la barra (Ctrl+B)' : 'Achicar la barra (Ctrl+B)'} aria-label={collapsed ? 'Mostrar la barra' : 'Achicar la barra'} className="no-drag btn btn-ghost btn-icon"><SidebarSimple size={16} /></button>
  return (
    <aside style={{ width: collapsed && MAC ? LIGHTS : `calc(var(--spacing) * ${collapsed ? 15 : 54})` }} className="shrink-0 flex flex-col bg-side border-r border-line overflow-hidden transition-[width] duration-300 ease-(--ease)">
      {/* En Mac ese lugar es de los botones de ventana, y el logo y el nombre ya están en el Dock y en el menú. */}
      {MAC ? (
        <>
          <div className="drag h-12 flex items-center justify-end shrink-0 pr-2.5">{!collapsed && toggle}</div>
          {collapsed && <div className="drag h-8 flex items-center justify-center shrink-0">{toggle}</div>}
        </>
      ) : (
        <div className={cx('drag h-12 flex items-center shrink-0', collapsed ? 'justify-center' : 'pl-4 pr-2.5 gap-2.5')}>
          {!collapsed && <><Mark size={32} /><span className="flex-1 text-[14px] font-semibold tracking-[-0.01em]">Setto</span></>}
          {toggle}
        </div>
      )}

      <nav aria-label="Módulos" className="px-2.5 pt-2 flex flex-col gap-0.5 shrink-0">
        <Label collapsed={collapsed}>Espacio</Label>
        {MODULES.filter((m) => m.id !== 'settings').map((m, i) => <NavItem key={m.id} m={m} i={i} hint={`Ctrl+${i + 1}`} on={module === m.id} collapsed={collapsed} />)}

        <Label collapsed={collapsed}>Sistema</Label>
        <NavItem m={MODULES.find((m) => m.id === 'settings')!} i={6} hint="Ctrl+," on={module === 'settings'} collapsed={collapsed} />
      </nav>

      <div className="flex-1" />
      {!collapsed && top.length > 0 && (
        <div className="px-2.5 pb-3 min-h-0 overflow-hidden">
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

function NavItem({ m, i, hint, on, collapsed }: { m: (typeof MODULES)[number]; i: number; hint: string; on: boolean; collapsed: boolean }): JSX.Element {
  return (
    <button type="button" onClick={() => go(m.id)} aria-current={on ? 'page' : undefined} title={collapsed ? `${m.label} (${hint})` : hint}
      style={{ ['--i' as string]: i }} className={cx('rise', ITEM, collapsed && 'justify-center', on ? 'text-ink font-medium' : 'text-ink-2 hover:text-ink hover:bg-hover')}>
      {on && <motion.span layoutId="nav" transition={{ type: 'spring', stiffness: 480, damping: 40 }} className="absolute inset-0 rounded-lg bg-well border border-line" />}
      <m.icon size={17} weight={on ? 'fill' : 'regular'} className="relative shrink-0" />
      {!collapsed && <span className="relative truncate">{m.label}</span>}
    </button>
  )
}

function Label({ children, collapsed }: { children: string; collapsed?: boolean }): JSX.Element {
  if (collapsed) return <span className="h-3" />
  return <p className="px-2.5 pt-2.5 pb-1 text-[11.5px] text-ink-3">{children}</p>
}
