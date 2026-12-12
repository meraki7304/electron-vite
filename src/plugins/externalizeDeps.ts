import type { Plugin } from 'vite'
import { mergeExternal } from './external'
import { loadPackageData } from '../utils'

export interface ExternalOptions {
  exclude?: string[]
  include?: string[]
}

/**
 * Automatically externalize dependencies.
 *
 * @deprecated use `build.externalizeDeps` config option instead
 */
export function externalizeDepsPlugin(options: ExternalOptions = {}): Plugin | null {
  const { exclude = [], include = [] } = options

  const pkg = loadPackageData() || {}
  let deps = Object.keys(pkg.dependencies || {})

  if (include.length) {
    deps = deps.concat(include.filter(dep => dep.trim() !== ''))
  }

  if (exclude.length) {
    deps = deps.filter(dep => !exclude.includes(dep))
  }

  deps = [...new Set(deps)]
  const patterns: (string | RegExp)[] = [...deps]
  if (deps.length) {
    // Package names are literals, e.g. "foo.bar" must not match "fooxbar/sub".
    const names = deps.map(dep => dep.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    patterns.push(new RegExp(`^(?:${names.join('|')})/.+`))
  }

  return {
    name: 'vite:externalize-deps',
    enforce: 'pre',
    config(config): void {
      const build = (config.build ??= {})
      const options = (build.rolldownOptions ??= build.rollupOptions ?? {})
      options.external = mergeExternal(patterns, options.external)
      build.rollupOptions = options
    }
  }
}
