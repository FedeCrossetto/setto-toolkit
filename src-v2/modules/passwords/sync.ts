import { useEffect } from 'react'
import { credentialsApi, loadCredentialList, loadLocalCredentialList } from '../../../src/plugins/credentials/data'

const EVERY_MS = 5 * 60_000
const FOCUS_MS = 60_000

/** Avisa a Claves y al widget que lo guardado cambió. */
export const passwordsChanged = (): void => { window.dispatchEvent(new Event('setto2:passwords')) }

/** Trae y sube contraseñas aunque Claves no esté abierta. Con la sincronización apagada no usa la red. */
export function usePasswordSync(): void {
  useEffect(() => {
    let last = Date.now()
    let busy = false
    const run = async (): Promise<void> => {
      if (busy) return
      busy = true
      try {
        const { items } = await loadLocalCredentialList()
        if (!items.some((c) => c.e2e)) return
        last = Date.now()
        await loadCredentialList(true)
        passwordsChanged()
      } catch { /* sin conexión: se reintenta en la próxima vuelta */ } finally { busy = false }
    }
    const onFocus = (): void => { if (Date.now() - last > FOCUS_MS) void run() }
    const t = setInterval(() => void run(), EVERY_MS)
    window.addEventListener('focus', onFocus)
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus) }
  }, [])
}

export const resolveConflict = async (id: string, choice: 'local' | 'remote' | 'undo'): Promise<void> => {
  const r = await credentialsApi.e2eResolve(id, choice)
  if (!r.ok) throw new Error(r.error ?? 'No se pudo resolver')
  passwordsChanged()
}
