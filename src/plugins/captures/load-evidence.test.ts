import { expect, it } from 'vitest'
import { loadEvidence } from './load-evidence'

it('loads more than 60 items in order with bounded concurrency', async () => {
  const ids = Array.from({ length: 81 }, (_, i) => String(i))
  let active = 0
  let peak = 0
  const result = await loadEvidence(ids, async (id) => {
    peak = Math.max(peak, ++active)
    await Promise.resolve()
    active--
    return id
  })
  expect(result).toEqual(ids)
  expect(peak).toBeLessThanOrEqual(12)
})

it('reports missing evidence instead of returning partial results', async () => {
  await expect(loadEvidence(['a', 'b'], async (id) => {
    if (id === 'b') throw new Error('missing')
    return id
  })).rejects.toThrow('missing')
})
