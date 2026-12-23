/** Marca o desmarca la casilla número `index` (`- [ ]`), en el orden en que se ven. Lo que está entre ``` no cuenta. */
export function toggleTask(md: string, index: number): string {
  let fence = ''
  let n = -1
  return md.split('\n').map((line) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (f && !fence) { fence = f; return line }
    if (fence) { if (f && f[0] === fence[0] && f.length >= fence.length) fence = ''; return line }
    const m = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s[^]*)$/.exec(line)
    if (!m || ++n !== index) return line
    return `${m[1]}${m[2] === ' ' ? 'x' : ' '}${m[3]}`
  }).join('\n')
}
