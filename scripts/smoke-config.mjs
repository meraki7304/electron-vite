/* eslint-disable @typescript-eslint/explicit-function-return-type */
// Run after building the package. Uses the currently installed Vite, no Electron binary or network.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build, resolveConfig } from '../dist/index.js'

const originalCwd = process.cwd()
const cwd = mkdtempSync(path.join(tmpdir(), 'electron-vite-config-'))
const write = (file, content) => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

try {
  process.chdir(cwd)
  process.env.ELECTRON_MAJOR_VER = '45'
  write('package.json', JSON.stringify({ name: 'fixture', type: 'commonjs', dependencies: { 'foo.bar': '1.0.0' } }))
  for (const name of ['foo.bar', 'fooxbar']) {
    write(`node_modules/${name}/package.json`, JSON.stringify({ name, version: '1.0.0' }))
    write(`node_modules/${name}/sub.js`, `export default '${name}-bundled'`)
  }

  const require = createRequire(import.meta.url)
  const extension = '.cjs' in require.extensions ? '.cjs' : '.js'
  const original = require.extensions[extension]
  const resolve = () => resolveConfig({ configFile: 'config.cjs', logLevel: 'silent' }, 'build')
  write('config.cjs', 'throw new Error("failed config")')
  await assert.rejects(resolve(), /failed config/)
  assert.equal(require.extensions[extension], original)
  write('config.cjs', 'module.exports = { main: {} }')
  assert.ok((await resolve()).config.main)
  assert.equal(require.extensions[extension], original)

  const targets = ['main', 'preload']
  for (const target of targets) {
    write(
      `src/${target}/index.js`,
      `import { ipcRenderer } from 'electron'
       import exact from 'foo.bar/sub'
       import neighbor from 'fooxbar/sub'
       import custom from 'custom-only'
       console.log(ipcRenderer, exact, neighbor, custom)`
    )
  }

  for (const mode of ['callback', 'callback-no-deps', 'patterns']) {
    const auto = mode !== 'callback-no-deps'
    write(
      'electron.vite.config.mjs',
      `const external = ${
        mode === 'patterns'
          ? '[/^custom-only$/]'
          : `(id, importer, resolved) => id === 'custom-only' && typeof importer === 'string' && typeof resolved === 'boolean'`
      }
       export default {
         main: { build: { externalizeDeps: ${auto}, rollupOptions: { external } } },
         preload: { build: { externalizeDeps: ${auto}, rolldownOptions: { external } } }
       }`
    )
    await build({ build: { outDir: mode }, logLevel: 'silent' })
    for (const target of targets) {
      const code = readFileSync(`${mode}/${target}/index.js`, 'utf8')
      assert.match(code, /require\(["']electron["']\)/)
      assert.match(code, /require\(["']custom-only["']\)/)
      assert.match(code, /fooxbar-bundled/)
      assert.doesNotMatch(code, /require\(["']fooxbar\/sub["']\)/)
      if (auto) assert.match(code, /require\(["']foo\.bar\/sub["']\)/)
      else assert.match(code, /foo\.bar-bundled/)
    }
  }
  console.log('Config loader and externalization smoke passed')
} finally {
  process.chdir(originalCwd)
  rmSync(cwd, { recursive: true, force: true })
}
