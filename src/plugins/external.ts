import type { ExternalOption } from 'rolldown'

// Vite's mergeConfig concatenates an array and a callback into an invalid
// external list. Keep native pattern matching unless the user supplied a callback.
export function mergeExternal(patterns: (string | RegExp)[], external?: ExternalOption): ExternalOption {
  if (typeof external !== 'function') return patterns.concat(external ?? [])
  if (!patterns.length) return external

  const names = new Set(patterns.filter(pattern => typeof pattern === 'string'))
  const expressions = patterns.filter(pattern => pattern instanceof RegExp)
  return function (this: unknown, id, importer, isResolved) {
    if (names.has(id) || expressions.some(pattern => pattern.test(id))) return true
    return external.call(this, id, importer, isResolved)
  }
}
