# Source-free bytecode compatibility

Electron 45.6.1 introduced a V8 change in the Electron 45 release line: [V8 now hashes the source text by default](https://github.com/v8/v8/commit/9fbf1131a9a32380d9d75c3833573f8ed69d3148). The same-length placeholder used by the original bytecode loader no longer matches. [Node's function cache API](https://github.com/nodejs/node/blob/v24.23.0/doc/api/vm.md#L1357-L1360) requires the same source and parameter list when consuming cached code.

This fork validates each source-free cache against the loader input in the target Electron process before emitting it. If V8 rejects the cache, the build fails with `cachedDataRejected`. The build does not silently fall back to shipping JavaScript.

- To ship without bundled source, use a runtime verified to support your bytecode build on the target OS and architecture. Rebuild and test the packaged app whenever that runtime changes. A passing older version is a test baseline, not a recommendation to skip security updates.
- If shipping bundled JavaScript is acceptable, explicitly set `build.bytecode: false` for the affected main or preload target and remove any explicit `bytecodePlugin()` registration there. Rebuild from a clean output directory.

## Regression test

From the repository root, use the exact Electron executables on a machine with a working desktop session:

~~~sh
pnpm build
node scripts/smoke-bytecode.mjs /path/to/45.5.0/electron 45.5.0 accept
node scripts/smoke-bytecode.mjs /path/to/45.7.0/electron 45.7.0 reject
~~~

`accept` verifies the main and preload builds and launches the main fixture. `reject` requires the compatibility diagnostic for both targets and checks that neither target emits a JavaScript entry or bytecode artifact. An unrelated process crash does not count as a passing rejection.
