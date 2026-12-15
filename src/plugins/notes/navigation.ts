// An edit or a newer navigation invalidates any outstanding read.
export async function readAfterSave<T>(
  revision: { current: number },
  save: () => Promise<boolean>,
  read: () => Promise<T>,
  apply: (value: T) => void,
): Promise<void> {
  const request = ++revision.current
  if (!(await save()) || request !== revision.current) return
  const value = await read()
  if (request === revision.current) apply(value)
}
