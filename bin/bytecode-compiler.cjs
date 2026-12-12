const vm = require('node:vm')
const v8 = require('node:v8')

v8.setFlagsFromString('--no-lazy')
v8.setFlagsFromString('--no-flush-bytecode')

const params = ['exports', 'require', 'module', '__filename', '__dirname']

module.exports = function compile(code, id) {
  if (typeof code !== 'string') throw new TypeError('Compilation source must be a string')
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) throw new TypeError('Invalid bytecode module ID')

  // The unique identity must fit even in an otherwise empty module.
  const tag = '/*' + id + '*/'
  const source = code + '\n' + tag
  const { cachedData } = vm.compileFunction(source, params, { produceCachedData: true })
  if (!Buffer.isBuffer(cachedData)) throw new Error('V8 did not produce cached data')

  // Producing a cache does not imply V8 will consume it without the source.
  // Validate the exact EVBC0001 loader input in the target process. Never call the wrapper.
  const placeholder = tag + ' '.repeat(source.length - tag.length)
  const check = vm.compileFunction(placeholder, params, { cachedData })
  if (check.cachedDataRejected !== false) {
    throw new Error(
      'Source-free bytecode is incompatible with Electron ' +
        process.versions.electron +
        ' (' +
        process.type +
        ', V8 ' +
        process.versions.v8 +
        '): cachedDataRejected. No JavaScript fallback was applied. ' +
        'Choose a compatible Electron runtime or explicitly disable bytecode if shipping JavaScript is acceptable.'
    )
  }
  // Explicit wire format works across both Node IPC and Electron structured clone.
  return { sourceLength: source.length, cachedData: cachedData.toString('base64') }
}
