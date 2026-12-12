/* eslint-disable @typescript-eslint/explicit-function-return-type */
// Build the package first, then run with a real Electron executable and a working desktop.
// node scripts/smoke-bytecode.mjs /path/to/electron 45.5.0 accept
// node scripts/smoke-bytecode.mjs /path/to/electron 45.7.0 reject
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const [executable, version, expected] = process.argv.slice(2)
assert.ok(executable && existsSync(executable), 'Provide the Electron executable')
assert.match(version, /^\d+\.\d+\.\d+$/)
assert.ok(['accept', 'reject'].includes(expected))
const cli = fileURLToPath(new URL('../bin/electron-vite.js', import.meta.url))
const cwd = mkdtempSync(path.join(tmpdir(), 'electron-vite-bytecode-'))
const env = {
  ...process.env,
  ELECTRON_EXEC_PATH: path.resolve(executable),
  ELECTRON_MAJOR_VER: version.split('.')[0]
}
delete env.ELECTRON_RUN_AS_NODE
const run = (cmd, args) => {
  const result = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 60_000 })
  if (result.error) throw result.error
  assert.equal(result.signal, null, result.stderr)
  return { status: result.status, log: result.stdout + result.stderr }
}
const write = (file, content) => writeFileSync(path.join(cwd, file), content)

try {
  write('package.json', JSON.stringify({ name: 'bytecode-fixture', private: true, main: 'out/main/index.js' }))
  for (const target of ['main', 'preload']) {
    mkdirSync(path.join(cwd, 'src', target), { recursive: true })
    write(
      'src/' + target + '/index.js',
      target === 'main'
        ? "const { app } = require('electron'); app.whenReady().then(() => { console.log('loaded:汉字😀:' + process.versions.electron); app.exit(0) })"
        : "globalThis.answer = '汉字😀'"
    )
    write(
      'electron.vite.config.mjs',
      'export default { ' + target + ': { build: { bytecode: { transformArrowFunctions: false } } } }'
    )
    const build = run(process.execPath, [cli, 'build'])
    const out = path.join(cwd, 'out', target, 'index.js')
    if (expected === 'reject') {
      assert.notEqual(build.status, 0, build.log)
      assert.ok(build.log.includes('incompatible with Electron ' + version), build.log)
      assert.match(build.log, /cachedDataRejected/)
      assert.ok(!existsSync(out) && !existsSync(out + 'c'), 'must not emit JavaScript or unusable bytecode')
    } else {
      assert.equal(build.status, 0, build.log)
      assert.equal(
        readFileSync(out + 'c')
          .subarray(0, 8)
          .toString(),
        'EVBC0001'
      )
      assert.ok(!readFileSync(out, 'utf8').includes('汉字'))
      if (target === 'main') {
        const app = run(env.ELECTRON_EXEC_PATH, ['--user-data-dir=' + path.join(cwd, 'profile'), out])
        assert.equal(app.status, 0, app.log)
        assert.ok(app.log.includes('loaded:汉字😀:' + version), app.log)
      }
    }
    console.log(version, target, expected, 'passed')
  }
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
