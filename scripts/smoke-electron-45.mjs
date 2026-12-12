/* eslint-disable @typescript-eslint/explicit-function-return-type */
// Run after pnpm build: node scripts/smoke-electron-45.mjs (Linux/macOS).
// Uses the real npm Electron entry with a stand-in executable; no GUI or Electron binary download.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

if (process.platform === 'win32') throw new Error('This smoke test requires a POSIX executable symlink')

const cwd = mkdtempSync(path.join(tmpdir(), 'electron-vite-smoke-'))
const env = { ...process.env }
for (const key of ['ELECTRON_EXEC_PATH', 'ELECTRON_OVERRIDE_DIST_PATH', 'ELECTRON_MAJOR_VER', 'ELECTRON_ENTRY']) {
  delete env[key]
}
const run = (command, args, overrides = {}) =>
  execFileSync(command, args, { cwd, env: { ...env, ...overrides }, encoding: 'utf8', timeout: 120_000 })
const write = (file, content) => writeFileSync(path.join(cwd, file), content)

try {
  const pack = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--pack-destination', cwd], { encoding: 'utf8', timeout: 120_000 })
  )[0]
  write('package.json', JSON.stringify({ private: true, main: 'out/main/index.js' }))
  run('npm', [
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    path.join(cwd, pack.filename),
    'electron@45.7.0',
    'vite@8.3.1'
  ])

  const packageRoot = path.join(cwd, 'node_modules', pack.name)
  const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'))
  assert.equal(manifest.name, pack.name)
  assert.equal(manifest.version, pack.version)
  const bin = manifest.bin?.['electron-vite']
  assert.equal(typeof bin, 'string', 'the package must expose the electron-vite command')
  const cli = path.join(packageRoot, bin)

  for (const dir of ['src/main', 'src/preload', 'src/renderer', 'override']) {
    mkdirSync(path.join(cwd, dir), { recursive: true })
  }
  write('src/main/index.js', "console.log('main')")
  write('src/preload/index.js', "console.log('preload')")
  write('src/renderer/index.html', '<!doctype html><html><body>Smoke test</body></html>')
  write('launch.cjs', "console.log('launched the configured executable')")
  write(
    'electron.vite.config.mjs',
    `const preset = part => ({ plugins: [{
      name: 'observe-' + part,
      configResolved(config) { console.log('TARGET_' + part + '=' + config.build.target) }
    }] })
    export default { main: preset('main'), preload: preset('preload'), renderer: preset('renderer') }`
  )
  assert.match(run(process.execPath, [cli, '--version']), /electron-vite\//)
  const build = run(process.execPath, [cli, 'build'])
  assert.match(build, /TARGET_main=node24\.22/)
  assert.match(build, /TARGET_preload=node24\.22/)
  assert.match(build, /TARGET_renderer=chrome156/)
  assert.equal(existsSync(path.join(cwd, 'node_modules/electron/path.txt')), false)

  // A failing first dev build must reject, not leave createServer pending or return a false success.
  for (const part of ['main', 'preload']) {
    const marker = `intentional-${part}-failure`
    write(
      'broken.config.mjs',
      `export default { ${part}: { plugins: [{
        name: 'fail-build',
        buildStart() { throw new Error('${marker}') }
      }] } }`
    )
    const result = spawnSync(process.execPath, [cli, 'dev', '--config', 'broken.config.mjs'], {
      cwd,
      env,
      encoding: 'utf8',
      timeout: 30_000
    })
    assert.ifError(result.error)
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, new RegExp(marker))
  }

  symlinkSync(process.execPath, path.join(cwd, 'override/electron'))
  const launch = run(process.execPath, [cli, 'preview'], {
    ELECTRON_ENTRY: path.join(cwd, 'launch.cjs'),
    ELECTRON_OVERRIDE_DIST_PATH: path.join(cwd, 'override')
  })
  assert.match(launch, /launched the configured executable/)
  console.log('Electron 45 package smoke passed')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
