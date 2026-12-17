import {build} from 'esbuild'
import {mkdir, rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = resolve(root, '.test-build/core.test.mjs')

await rm(resolve(root, '.test-build'), {recursive: true, force: true})
await mkdir(resolve(root, '.test-build'), {recursive: true})

await build({
    absWorkingDir: root,
    entryPoints: ['tests/core.test.ts'],
    bundle: true,
    outfile: out,
    format: 'esm',
    platform: 'node',
    target: ['node20'],
    logLevel: 'warning',
})

const result = spawnSync(process.execPath, ['--test', out], {stdio: 'inherit'})
if (result.error) {
    console.error(result.error)
    process.exit(1)
}
process.exit(result.status ?? 1)
