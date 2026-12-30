import { useEffect, useState, type ReactNode } from 'react'
import { Check, Minus, Plus } from '@phosphor-icons/react'
import { useActive } from '../../lib/hooks'
import { call } from '../../lib/ipc'
import { CODE, CODE_FONTS, isDark, pickTheme, SCALE, setLook, THEMES, UI_FONTS, useDark, useLook, type ThemeId } from '../../lib/look'
import { setSounds, setVolume, useSounds, useVolume, VOLUMES, type Volume } from '../../lib/sound'
import { Button, cx, IconButton, PageHeader, Switch, Tabs } from '../../ui'
import { Select } from '../../ui/popover'
import { toast, toastError } from '../../ui/toast'
import { Backup } from './Backup'
import { Shortcuts } from './Shortcuts'
import { Sync } from './Sync'

export function Settings(): JSX.Element {
  const look = useLook()
  const dark = useDark()
  const sounds = useSounds()
  const volume = useVolume()
  const [version, setVersion] = useState('')
  useEffect(() => { call<string>('app:version').then(setVersion, () => undefined) }, [])
  return (
    <div className="mx-auto max-w-[760px] px-6 pt-6 pb-10 flex flex-col gap-6">
      <PageHeader title="Ajustes" subtitle="Los cambios se aplican en el momento." />

      <Section title="Tema" i={1}>
        <div role="radiogroup" aria-label="Tema" className="grid grid-cols-3 gap-3 p-4">
          {THEMES.map((t) => {
            const on = t.id === look[t.dark ? 'dark' : 'light'] && (look.mode === 'system' || t.dark === dark)
            return <ThemeCard key={t.id} {...t} on={on} note={on && look.mode === 'system' ? (t.dark ? 'De noche' : 'De día') : ''} />
          })}
        </div>
        <Row title="Seguir a Windows" text="Pasa de claro a oscuro cuando cambia Windows, con el tema que elijas para cada uno.">
          <Switch label="Seguir a Windows" on={look.mode === 'system'} onChange={(v) => setLook({ mode: v ? 'system' : isDark() ? 'dark' : 'light' })} />
        </Row>
      </Section>

      <Section title="Letra y tamaño" i={2}>
        <Row title="Tamaño de la app" text="Agranda o achica todo. También con Ctrl + y Ctrl −; Ctrl 0 vuelve al normal.">
          <Stepper label="el tamaño de la app" value={look.scale} range={SCALE} unit=" %" onChange={(scale) => setLook({ scale })} />
        </Row>
        <Row title="Menús y paneles" text="Compacto achica el menú, los botones y las filas; la letra casi no cambia.">
          <Tabs label="Menús y paneles" value={look.density} items={[{ id: 'compact', label: 'Compacto' }, { id: 'roomy', label: 'Amplio' }]} onChange={(density) => setLook({ density })} />
        </Row>
        <Row title="Tipo de letra">
          <Select className="w-48 justify-between" label="Tipo de letra" value={look.uiFont} options={UI_FONTS} onChange={(uiFont) => setLook({ uiFont })} />
        </Row>
        <Row title="Tamaño del código" text="En el Editor y en Consultas SQL. También con Ctrl y la rueda del mouse sobre el texto.">
          <Stepper label="el tamaño del código" value={look.code} range={CODE} unit=" px" onChange={(code) => setLook({ code })} />
        </Row>
        <Row title="Letra del código" under={<p aria-hidden className="mt-3 px-3 py-2.5 rounded-[10px] bg-well font-mono overflow-hidden whitespace-nowrap" style={{ fontSize: look.code, lineHeight: 1.6 }}>SELECT nombre, saldo FROM cuentas WHERE id = 100</p>}>
          <Select className="w-48 justify-between" label="Letra del código" value={look.codeFont} options={CODE_FONTS} onChange={(codeFont) => setLook({ codeFont })} />
        </Row>
      </Section>

      <Section title="Sonido y movimiento" i={3}>
        <Row title="Sonidos" text="Al hacer clic, copiar, guardar o borrar.">{sounds && <Select label="Volumen de los sonidos" value={volume} options={[...VOLUMES]} onChange={(v) => setVolume(v as Volume)} />}<Switch label="Sonidos" on={sounds} onChange={setSounds} /></Row>
        <Row title="Animaciones" text="Si las apagás, todo aparece de una."><Switch label="Animaciones" on={look.motion} onChange={(motion) => setLook({ motion })} /></Row>
      </Section>

      <Desktop />
      <Shortcuts />
      <Sync />
      <Backup />
      {version && <p className="text-center text-[12px] text-ink-3">Setto {version}</p>}
    </div>
  )
}

export function Section({ title, i, children }: { title: string; i: number; children: ReactNode }): JSX.Element {
  return (
    <section aria-label={title} className="rise" style={{ ['--i' as string]: i * 2 }}>
      <h2 className="mb-2 px-1 font-medium text-ink-2">{title}</h2>
      <div className="card divide-y divide-line">{children}</div>
    </section>
  )
}

export function Row({ title, text, under, children }: { title: string; text?: ReactNode; under?: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-4 min-h-8">
        <div className="flex-1 min-w-0">
          <p className="font-medium">{title}</p>
          {text && <p className="mt-0.5 text-[12px] text-ink-3">{text}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0">{children}</div>
      </div>
      {under}
    </div>
  )
}

/** Muestra en miniatura, pintada con los colores del propio tema. */
function ThemeCard({ id, label, dark, on, note }: { id: ThemeId; label: string; dark: boolean; on: boolean; note: string }): JSX.Element {
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label} onClick={() => pickTheme(id)} className="group text-left">
      <span data-theme={id} className={cx(dark ? 'dark' : 'light', 'flex h-[88px] overflow-hidden rounded-[10px] bg-canvas border transition-shadow', on ? 'border-transparent ring-2 ring-blue' : 'border-line-strong group-hover:border-ink-3')}>
        <span className="w-[26%] p-2 flex flex-col gap-1.5 bg-side border-r border-line">
          <span className="h-1.5 w-3/4 rounded-full bg-ink" />
          <span className="h-1.5 rounded-full bg-line-strong" /><span className="h-1.5 w-2/3 rounded-full bg-line-strong" />
        </span>
        <span className="flex-1 p-2.5">
          <span className="h-full p-2 flex flex-col gap-1.5 rounded-md bg-card border border-line">
            <span className="h-1.5 w-1/2 rounded-full bg-ink-2" /><span className="h-1.5 w-4/5 rounded-full bg-line-strong" />
            <span className="mt-auto self-end h-3 w-8 rounded-[4px] bg-linear-to-b from-(--btn-from) to-(--btn-to)" />
          </span>
        </span>
      </span>
      <span className="flex items-center gap-1.5 h-7 px-0.5">
        <span className={cx('flex-1 truncate', on ? 'font-medium' : 'text-ink-2')}>{label}</span>
        {note && <span className="text-[11.5px] text-ink-3">{note}</span>}
        {on && <Check size={13} weight="bold" className="text-blue" />}
      </span>
    </button>
  )
}

function Stepper({ label, value, range, unit, onChange }: { label: string; value: number; range: typeof SCALE; unit: string; onChange: (v: number) => void }): JSX.Element {
  return (
    <>
      {value !== range.base && <Button variant="ghost" onClick={() => onChange(range.base)}>Restablecer</Button>}
      <div className="flex items-center h-8 px-0.5 rounded-lg border border-line bg-card">
        <IconButton icon={Minus} size={13} label={`Achicar ${label}`} disabled={value <= range.min} onClick={() => onChange(value - range.step)} />
        <span aria-live="polite" className="w-14 text-center font-medium tabular-nums">{value}{unit}</span>
        <IconButton icon={Plus} size={13} label={`Agrandar ${label}`} disabled={value >= range.max} onClick={() => onChange(value + range.step)} />
      </div>
    </>
  )
}

const FLAGS = { 'app.notifications': true, 'app.close_to_tray': false, 'app.clipboard_history': true }
type Flag = keyof typeof FLAGS

function Desktop(): JSX.Element {
  const active = useActive()
  const [on, setOn] = useState<Record<Flag, boolean>>(FLAGS)
  const [widget, setWidget] = useState(false)
  useEffect(() => {
    if (!active) return
    call<boolean>('dock:enabled').then(setWidget, () => undefined)
    for (const k of Object.keys(FLAGS) as Flag[]) call<string | null>('settings:get', k).then((v) => setOn((s) => ({ ...s, [k]: v === null ? FLAGS[k] : v === '1' })), () => undefined)
  }, [active])
  const set = (k: Flag) => (v: boolean): void => {
    call('settings:set', k, v ? '1' : '0')
      .then(() => (k === 'app.clipboard_history' ? call('clipboard:set-enabled', v) : null))
      .then(() => setOn((s) => ({ ...s, [k]: v })), toastError)
  }
  const test = (): void => {
    call<{ ok: boolean }>('app:notify', { title: 'Así se ven los avisos de Setto', body: 'Los recordatorios de tus notas llegan acá.', action: { pluginId: 'settings' } })
      .then((r) => { if (!r.ok) toast('Windows no permitió mostrar el aviso', 'error') }, toastError)
  }
  return (
    <Section title="Escritorio" i={4}>
      <Row title="Widget" text="El cuadradito que queda sobre las demás ventanas. Ctrl+Alt+D lo abre.">
        <Switch label="Widget" on={widget} onChange={(v) => { call('dock:set-enabled', v).then(() => setWidget(v), toastError) }} />
      </Row>
      <Row title="Avisos de Windows" text="Para los recordatorios de Notas.">
        {on['app.notifications'] && <Button variant="ghost" onClick={test}>Probar</Button>}
        <Switch label="Avisos de Windows" on={on['app.notifications']} onChange={set('app.notifications')} />
      </Row>
      <Row title="Seguir abierta al cerrar la ventana" text="Queda al lado del reloj, así los avisos y los atajos siguen andando.">
        <Switch label="Seguir abierta al cerrar la ventana" on={on['app.close_to_tray']} onChange={set('app.close_to_tray')} />
      </Row>
      <Row title="Guardar lo que copio" text="El historial del Portapapeles. Se guarda cifrado en esta PC.">
        <Switch label="Guardar lo que copio" on={on['app.clipboard_history']} onChange={set('app.clipboard_history')} />
      </Row>
    </Section>
  )
}
