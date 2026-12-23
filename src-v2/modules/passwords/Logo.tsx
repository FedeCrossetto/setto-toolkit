import { useState } from 'react'
import { credentialLogoUrl, initials } from '../../../src/plugins/credentials/data'

/** Logo del sitio; si no hay, las iniciales. */
export function Logo({ c, size = 22 }: { c: { nombre: string; url?: string; usuario?: string }; size?: number }): JSX.Element {
  const url = credentialLogoUrl(c)
  const [failed, setFailed] = useState<string | null>(null)
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) }
  if (url && failed !== url) {
    return (
      <span style={style} className="grid place-items-center rounded-md bg-white border border-line overflow-hidden shrink-0">
        <img src={url} alt="" draggable={false} className="w-[68%] h-[68%] object-contain" onError={() => setFailed(url)} />
      </span>
    )
  }
  return <span aria-hidden style={style} className="grid place-items-center rounded-md font-semibold shrink-0 bg-well border border-line text-ink-2">{initials(c.nombre)}</span>
}
