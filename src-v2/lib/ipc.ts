/** Mensaje de error de main sin el prefijo de Electron. */
export const errText = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

export const call = <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => window.api.invoke<T>(channel, ...args)
