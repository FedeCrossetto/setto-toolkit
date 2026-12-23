/** Ordena por parecido con lo escrito: nombre igual, que empieza, que contiene, iniciales salteadas y, al final, la ruta. */
export function rank<T extends { name: string; path: string }>(items: T[], q: string, max: number): T[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return items.slice(0, max)
  const out: { it: T; s: number; i: number }[] = []
  items.forEach((it, i) => {
    const name = it.name.toLowerCase(), path = it.path.toLowerCase().replaceAll('/', '\\')
    let s = 0
    for (const raw of words) {
      const w = raw.replaceAll('/', '\\')
      const at = name.indexOf(w)
      const one = name === w ? 100 : at === 0 ? 80 : at > 0 ? 60 : path.includes(w) ? 30 : inOrder(name, w) ? 15 : 0
      if (!one) return
      s += one
    }
    out.push({ it, s: s - name.length / 100, i })
  })
  return out.sort((a, b) => b.s - a.s || a.i - b.i).slice(0, max).map((x) => x.it)
}
function inOrder(text: string, q: string): boolean {
  let at = -1
  for (const c of q) { at = text.indexOf(c, at + 1); if (at < 0) return false }
  return true
}
