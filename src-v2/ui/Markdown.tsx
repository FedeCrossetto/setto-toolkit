import { useEffect, useMemo, useRef, useState } from 'react'
import { marked } from 'marked'
import { linkifyWikiLinks } from '../../src/plugins/notes/NoteLinks'
import { sanitizeMarkdownHtml } from '../../src/plugins/file-editor/components/markdown-safety'
import { call } from '../lib/ipc'

/** Imágenes de internet que ya se cargaron con un clic (URL → data:), por sesión. */
const loadedRemote = new Map<string, string>()

/**
 * Nota en modo lectura. El HTML se sanea y nada se descarga de internet sin un clic.
 * `onTask` recibe la posición de la casilla tocada; `onNote`, el título de un [[enlace]].
 */
export function Markdown({ text, onTask, onNote }: { text: string; onTask: (i: number) => void; onNote: (title: string) => void }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useRef({ onTask, onNote })
  cb.current = { onTask, onNote }
  const [version, setVersion] = useState(0)
  const html = useMemo(() => sanitizeMarkdownHtml(marked.parse(linkifyWikiLinks(text), { async: false, gfm: true, breaks: true }), loadedRemote), [text, version])

  useEffect(() => {
    const el = ref.current!
    const click = (e: MouseEvent): void => {
      const t = e.target as Element
      const link = t.closest('a')
      if (link) {
        // Nunca navega la ventana de la app: notas por título y http(s) en el navegador.
        e.preventDefault()
        const note = link.getAttribute('data-note-link')
        if (note) cb.current.onNote(note)
        else if (/^https?:/i.test(link.getAttribute('href') ?? '')) window.open(link.href, '_blank', 'noopener')
        return
      }
      const img = t.closest<HTMLButtonElement>('button.md-remote-img')
      if (img && !img.disabled) {
        const url = img.dataset['remoteSrc'] ?? ''
        img.disabled = true
        img.textContent = 'Cargando imagen…'
        const failed = (): void => { img.disabled = false; img.textContent = 'No se pudo cargar. Reintentar' }
        call<{ ok: boolean; dataUrl?: string }>('app:fetch-remote-image', url).then((r) => { if (r.ok && r.dataUrl) { loadedRemote.set(url, r.dataUrl); setVersion((v) => v + 1) } else failed() }, failed)
        return
      }
      const box = t.closest('li')?.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]')
      if (box && !window.getSelection()?.toString()) cb.current.onTask([...el.querySelectorAll('li input[type="checkbox"]')].indexOf(box))
    }
    el.addEventListener('click', click)
    return () => el.removeEventListener('click', click)
  }, [])

  return <div ref={ref} className="md selectable" dangerouslySetInnerHTML={{ __html: html }} />
}
