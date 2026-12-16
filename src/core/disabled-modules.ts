import { scoreMatch } from './palette-logic'
import type { PluginManifest } from './types'

export function matchDisabledModules(plugins: PluginManifest[], disabled: string[], query: string) {
  const term = query.trim().replace(/^activar(?:\s+|$)/i, '')
  if (!query.trim() || (term && term.length < 2)) return []
  return plugins.flatMap((plugin) => {
    if (!disabled.includes(plugin.id)) return []
    const score = scoreMatch(term, plugin.name, ...(plugin.keywords ?? []))
    return score < 0 ? [] : [{ plugin, score }]
  })
}
