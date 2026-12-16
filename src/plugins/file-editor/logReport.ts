import { findTimestamp, isStackTraceLine, parseLogLevel } from './logParsing'

export interface Incident {
  level: 'error' | 'warn'
  message: string
  first: number
  last: number
  count: number
  trace: string[]
}

export function analyzeLog(text: string) {
  const groups = new Map<string, Incident>()
  let previous: Incident | undefined
  let errors = 0, warnings = 0, lines = 0, omitted = 0
  for (const match of text.matchAll(/[^\n]+|\n/g)) {
    if (match[0] === '\n') { lines++; continue }
    const line = match[0].slice(0, 4096).trimEnd()
    const level = parseLogLevel(line)
    if (previous && isStackTraceLine(line) && previous.trace.length < 6) {
      previous.trace.push(line.slice(0, 300))
      if (!level) continue
    }
    previous = undefined
    if (!level || (level.level !== 'error' && level.level !== 'warn')) continue
    if (level.level === 'error') errors++
    else warnings++
    const stamp = findTimestamp(line)
    const start = stamp && stamp.from < level.from ? stamp.to : 0
    const message = line.slice(start).replace(/^[\s\]]+/, '').slice(0, 500)
    const key = message.replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, '<id>')
      .replace(/\b\d{5,}\b/g, '<n>').replace(/\s+/g, ' ')
    const found = groups.get(key)
    if (found) {
      found.count++
      found.last = lines + 1
    } else if (groups.size < 5000) {
      previous = { level: level.level, message, count: 1, first: lines + 1, last: lines + 1, trace: [] }
      groups.set(key, previous)
    } else omitted++
  }
  return { errors, warnings, omitted, groups: [...groups.values()].sort((a,b) => b.count - a.count || a.first - b.first) }
}
