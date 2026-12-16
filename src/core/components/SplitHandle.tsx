import { useRef } from 'react'
import { useApp } from '../AppContext'
import { splitRatio } from '../workspaces'

export function SplitHandle(): JSX.Element {
  const { state: { spaces }, dispatch } = useApp()
  const { current, items } = spaces
  const space = items[current]!
  const { rows, ratio } = space
  const preview = useRef<number | undefined>(undefined)
  const commit = (value: number): void => {
    dispatch({ type: 'SET_SPACES', spaces: { current, items: items.map((s,i) =>
      i === current ? { ...s, ratio: splitRatio(value) } : s) } })
  }
  return <div role="separator" tabIndex={0} aria-valuemin={25} aria-valuemax={75} aria-valuenow={ratio} aria-label="Tamaño del primer panel"
    aria-orientation={rows ? 'horizontal' : 'vertical'}
    className={'split-handle ' + (rows ? 'rows' : 'columns')}
    title="Arrastrá para ajustar · Doble clic para centrar"
    onDoubleClick={() => commit(50)}
    onKeyDown={e => {
      if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
        e.preventDefault()
        commit(ratio + (['ArrowLeft','ArrowUp'].includes(e.key) ? -2 : 2))
      }
    }}
    onPointerDown={e => {
      e.preventDefault()
      e.currentTarget.focus()
      e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={e => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
      const grid = e.currentTarget.parentElement!
      const rect = grid.getBoundingClientRect()
      const value = splitRatio(100 * (rows ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width))
      grid.style.setProperty('--drag-size', value + '%')
      preview.current = value
    }}
    onLostPointerCapture={e => {
      e.currentTarget.parentElement?.style.removeProperty('--drag-size')
      if (preview.current !== undefined) commit(preview.current)
      preview.current = undefined
    }} />
}
