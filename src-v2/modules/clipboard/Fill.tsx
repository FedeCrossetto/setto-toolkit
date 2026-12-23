import { useState } from 'react'
import { Copy } from '@phosphor-icons/react'
import { renderTemplate } from '../../../src/plugins/snippets/template'
import type { Snippet } from '../../../src/plugins/snippets/types'
import { askFor, fill, lastValues, textOf, titleOf } from '../../lib/saved'
import { Button, Field } from '../../ui'
import { Modal } from '../../ui/modal'

/** Un campo por dato a completar y cómo va quedando el texto. */
export function FillFields({ s, values, onChange }: { s: Snippet; values: Record<string, string>; onChange: (v: Record<string, string>) => void }): JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      {askFor(s).map((v, i) => (
        <Field key={v.name} label={v.name}>
          <input autoFocus={i === 0} className="field" value={values[v.name] ?? ''} placeholder={v.defaultValue} onFocus={(e) => e.target.select()} onChange={(e) => onChange({ ...values, [v.name]: e.target.value })} />
        </Field>
      ))}
      <pre aria-label="Así queda" className="selectable max-h-40 overflow-auto rounded-[10px] bg-well px-3 py-2.5 whitespace-pre-wrap break-words font-mono text-[12px] leading-[1.6]">{renderTemplate(textOf(s), values)}</pre>
    </div>
  )
}

export function FillModal({ s, onClose, onDone }: { s: Snippet; onClose: () => void; onDone: (text: string) => void }): JSX.Element {
  const [values, setValues] = useState(() => lastValues(s))
  return (
    <Modal open onClose={onClose} title={titleOf(s)} subtitle="Completá los datos antes de copiar." onSubmit={() => onDone(fill(s, values))}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" icon={Copy} type="submit">Copiar</Button></>}>
      <FillFields s={s} values={values} onChange={setValues} />
    </Modal>
  )
}
