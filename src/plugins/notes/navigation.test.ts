import { expect, it, vi } from 'vitest'
import { readAfterSave } from './navigation'

it('preserves the current draft when saving fails', async () => {
  const read = vi.fn()
  const apply = vi.fn()
  await readAfterSave({ current: 0 }, async () => false, read, apply)
  expect(read).not.toHaveBeenCalled()
  expect(apply).not.toHaveBeenCalled()
})

it('ignores a read when the user types before it completes', async () => {
  const revision = { current: 0 }
  const apply = vi.fn()
  await readAfterSave(revision, async () => true, async () => {
    revision.current++
    return 'stale'
  }, apply)
  expect(apply).not.toHaveBeenCalled()
})

it('only applies the latest selection', async () => {
  const revision = { current: 0 }
  const apply = vi.fn()
  const open = (id: string) => readAfterSave(revision, async () => true, async () => id, apply)
  await Promise.all([open('old'), open('new')])
  expect(apply.mock.calls).toEqual([['new']])
})
