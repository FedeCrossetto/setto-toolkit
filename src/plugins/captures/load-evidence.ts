// Bound concurrent IPC requests without truncating the evidence.
export async function loadEvidence<T>(ids: string[], read: (id: string) => Promise<T>): Promise<T[]> {
  const result: T[] = []
  const batchSize = 12
  for (let i = 0; i < ids.length; i += batchSize) {
    result.push(...await Promise.all(ids.slice(i, i + batchSize).map((id) => read(id))))
  }
  return result
}
