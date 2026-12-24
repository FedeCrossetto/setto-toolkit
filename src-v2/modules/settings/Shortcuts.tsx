import { useEffect, useState } from 'react'
import { useActive } from '../../lib/hooks'
import { call } from '../../lib/ipc'
import { Section } from './Settings'

type Global = Record<'widget' | 'note' | 'saved' | 'snip' | 'next' | 'ocr', string | null>
const ANYWHERE: [keyof Global, string][] = [
  ['saved', 'Pegar un texto guardado o algo que copiaste'],
  ['snip', 'Recortar la pantalla y copiar'],
  ['widget', 'Abrir el widget'],
  ['note', 'Nota rápida'],
  ['ocr', 'Copiar el texto de la imagen copiada'],
  ['next', 'Pegar el siguiente de una secuencia'],
]
const INSIDE: [string, string][] = [
  ['Ctrl+K', 'Buscar en todo Setto'], ['Ctrl+1…9', 'Ir a una sección'], ['Ctrl+B', 'Achicar la barra lateral'], ['Ctrl+,', 'Ajustes'],
]

/** Los globales se le piden a main: si otra app usa uno, queda activo su suplente. */
export function Shortcuts(): JSX.Element {
  const active = useActive()
  const [keys, setKeys] = useState<Global | null>(null)
  useEffect(() => { if (active) call<Global>('app:shortcuts').then(setKeys, () => undefined) }, [active])
  return (
    <Section title="Atajos" i={5}>
      <List title="Desde cualquier programa" items={ANYWHERE.map(([k, text]) => [keys ? keys[k] : '', text])} />
      <List title="Dentro de Setto" items={INSIDE} />
    </Section>
  )
}

function List({ title, items }: { title: string; items: [string | null, string][] }): JSX.Element {
  return (
    <div className="px-4 py-3">
      <h3 className="mb-1 text-[12px] text-ink-3">{title}</h3>
      <ul>
        {items.map(([keys, text]) => (
          <li key={text} className="flex items-center gap-4 h-8">
            <span className="flex-1 truncate">{text}</span>
            {keys === null
              ? <span className="text-[12px] text-ink-3" title="Lo está usando otro programa">No disponible</span>
              : <span className="flex gap-1">{keys.split('+').filter(Boolean).map((k) => <kbd key={k} className="kbd">{k === 'Space' ? 'Espacio' : k}</kbd>)}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
