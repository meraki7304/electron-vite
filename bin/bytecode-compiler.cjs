const vm = require('node:vm')
const v8 = require('node:v8')

const params = ['exports', 'require', 'module', '__filename', '__dirname']
let probeSeq = 0

function nextProbeFilename(prefix) {
  return `electron-vite-${prefix}-${++probeSeq}.cjs`
}

function produceCache(code, prefix) {
  const { cachedData } = vm.compileFunction(code, params, {
    filename: nextProbeFilename(prefix),
    produceCachedData: true
  })
  if (!Buffer.isBuffer(cachedData)) throw new Error('V8 did not produce cached data')
  return cachedData
}

function detectFlagHashOffset() {
  const probeCode = 'return 1;'
  let before = produceCache(probeCode, 'flag-before')
  v8.setFlagsFromString('--no-lazy')
  v8.setFlagsFromString('--no-flush-bytecode')
  let after = produceCache(probeCode, 'flag-after')

  const unpatched = vm.compileFunction(probeCode, params, {
    filename: nextProbeFilename('flag-unpatched'),
    cachedData: before
  })
  if (!unpatched.cachedDataRejected) {
    v8.setFlagsFromString('--lazy')
    before = produceCache(probeCode, 'flag-before-toggle')
    v8.setFlagsFromString('--no-lazy')
    v8.setFlagsFromString('--no-flush-bytecode')
    after = produceCache(probeCode, 'flag-after-toggle')
  }

  const limit = Math.min(96, before.length, after.length) - 4
  for (let off = 4; off <= limit; off += 4) {
    if (before.readUInt32LE(off) === after.readUInt32LE(off)) continue
    const candidate = Buffer.from(before)
    after.copy(candidate, off, off, off + 4)
    const fn = vm.compileFunction(probeCode, params, {
      filename: nextProbeFilename('flag-verify'),
      cachedData: candidate
    })
    if (!fn.cachedDataRejected) return off
  }
  return 0
}

function detectSourceHash() {
  const probeCode = 'return 123;'
  const placeholder = '/*1234567*/'
  const realCache = produceCache(probeCode, 'src-real')

  const directFn = vm.compileFunction(placeholder, params, {
    filename: nextProbeFilename('src-direct'),
    cachedData: realCache
  })
  if (!directFn.cachedDataRejected && directFn() === 123) return null

  const phCache = produceCache(placeholder, 'src-placeholder')
  for (const size of [32, 64]) {
    const limit = Math.min(128, realCache.length, phCache.length) - size
    for (let off = 4; off <= limit; off += 4) {
      if (realCache.subarray(off, off + size).equals(phCache.subarray(off, off + size))) continue
      const candidate = Buffer.from(realCache)
      phCache.copy(candidate, off, off, off + size)
      const fn = vm.compileFunction(placeholder, params, {
        filename: nextProbeFilename('src-verify'),
        cachedData: candidate
      })
      if (!fn.cachedDataRejected && fn() === 123) return { offset: off, size }
    }
  }
  throw new Error('Failed to detect V8 code cache source hash layout')
}

const flagHashOffset = detectFlagHashOffset()
const sourceHash = detectSourceHash()

module.exports = function compile(code, tag) {
  if (typeof code !== 'string') throw new TypeError('Compilation source must be a string')
  const cachedData = produceCache(code, 'chunk')
  if (sourceHash !== null) {
    if (typeof tag !== 'string' || code.length < tag.length) {
      throw new TypeError('Compilation tag must be a string no longer than source code')
    }
    const placeholder = tag + ' '.repeat(code.length - tag.length)
    const phCache = produceCache(placeholder, 'placeholder')
    phCache.copy(cachedData, sourceHash.offset, sourceHash.offset, sourceHash.offset + sourceHash.size)
  }
  // Explicit wire format works across both Node IPC and Electron structured clone.
  return { sourceLength: code.length, flagHashOffset, cachedData: cachedData.toString('base64') }
}
