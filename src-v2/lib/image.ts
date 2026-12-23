export const loadImage = (src: string): Promise<HTMLImageElement> => new Promise((res, rej) => {
  const i = new Image()
  // Sin esto el lienzo queda bloqueado y no se puede guardar lo dibujado.
  i.crossOrigin = 'anonymous'
  i.onload = () => res(i)
  i.onerror = () => rej(new Error('No se pudo abrir la imagen'))
  i.src = src
})

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas')
  c.width = Math.round(w); c.height = Math.round(h)
  return [c, c.getContext('2d')!]
}

export async function copyCanvas(c: HTMLCanvasElement): Promise<void> {
  const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo armar la imagen'))), 'image/png'))
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}

/** Copia el cuadro de un video en ese segundo, a su tamaño original. */
export async function copyFrame(src: string, time: number): Promise<void> {
  const v = document.createElement('video')
  v.crossOrigin = 'anonymous'; v.muted = true; v.preload = 'auto'
  try {
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => { v.currentTime = time }
      v.onseeked = () => res()
      v.onerror = () => rej(new Error('No se pudo leer ese cuadro'))
      v.src = src
    })
    const [c, ctx] = canvas(v.videoWidth, v.videoHeight)
    ctx.drawImage(v, 0, 0)
    await copyCanvas(c)
  } finally { v.removeAttribute('src'); v.load() }
}
