/** Trabajo sin guardar por módulo: main pregunta antes de cerrar la app. */
const bySource = new Map<string, string[]>()
export function setDirty(source: string, names: string[]): void {
  if (names.length) bySource.set(source, names); else if (!bySource.delete(source)) return
  window.api.send('app:dirty', [...bySource.values()].flat())
}
