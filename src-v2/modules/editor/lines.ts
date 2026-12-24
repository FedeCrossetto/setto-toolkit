/** Herramientas de líneas del editor: reciben las elegidas (o todas) y devuelven cómo quedan. */
export const LINE_TOOLS: { label: string; run: (l: string[]) => string[] }[] = [
  { label: 'Ordenar las líneas', run: (l) => [...l].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })) },
  { label: 'Quitar líneas repetidas', run: (l) => [...new Set(l)] },
  { label: 'Quitar líneas vacías', run: (l) => l.filter((x) => x.trim()) },
  { label: 'Pasar a mayúsculas', run: (l) => l.map((x) => x.toLocaleUpperCase('es')) },
  { label: 'Pasar a minúsculas', run: (l) => l.map((x) => x.toLocaleLowerCase('es')) },
  { label: 'Armar una lista para SQL', run: sqlList },
]

/** Una columna pegada de una grilla → `(1, 2, 3)` o `('a', 'b')`, para un IN. */
export function sqlList(l: string[]): string[] {
  const v = [...new Set(l.map((x) => x.trim().replace(/,$/, '').trim()).filter(Boolean))]
  if (!v.length) return l
  // Un cero adelante es parte de un código, no de un número.
  const numbers = v.every((x) => /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(x))
  const items = v.map((x) => (numbers || /^N?'.*'$/.test(x) ? x : `'${x.replaceAll("'", "''")}'`))
  const rows: string[] = []
  for (const it of items) {
    const last = rows.at(-1)
    if (last !== undefined && last.length + it.length < 118) rows[rows.length - 1] = `${last}, ${it}`; else { if (last !== undefined) rows[rows.length - 1] = `${last},`; rows.push(rows.length ? ` ${it}` : `(${it}`) }
  }
  rows[rows.length - 1] += ')'
  return rows
}

/** Las líneas que tienen el texto (o las que no), sin distinguir mayúsculas. Varias opciones se separan con `|`. */
export function filterLines(l: string[], text: string, keep: boolean): string[] {
  const any = text.toLowerCase().split('|').map((x) => x.trim()).filter(Boolean)
  return l.filter((x) => { const t = x.toLowerCase(); return any.some((a) => t.includes(a)) === keep })
}
