import { credentialsApi } from '../../../src/plugins/credentials/data'
import type { Credential } from '../../../src/plugins/credentials/types'
import { errText } from '../../lib/ipc'
import { toast } from '../../ui/toast'
import { askPin } from './Pin'

/** Copia en main (la contraseña no pasa por la interfaz). Si está bloqueado pide el PIN y reintenta. */
export async function copySecret(c: Pick<Credential, 'id' | 'nombre'>, what: 'password' | 'username'): Promise<boolean> {
  try {
    const copy = what === 'password' ? credentialsApi.copyPassword : credentialsApi.copyUsername
    let r = await copy(c.id)
    if (!r.ok && r.locked) {
      if (!await askPin()) return false
      r = await copy(c.id)
    }
    if (!r.ok) { toast(r.error, 'error'); return false }
    toast(what === 'password' ? `Contraseña de ${c.nombre} copiada. Se borra en 30 s.` : `Usuario de ${c.nombre} copiado`)
    window.dispatchEvent(new Event('setto2:passwords'))
    return true
  } catch (e) { toast(errText(e), 'error'); return false }
}
