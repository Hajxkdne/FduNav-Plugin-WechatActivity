import {build} from 'esbuild'
import {cp, mkdir, rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = resolve(root, 'dist')

await rm(dist, {recursive: true, force: true})
await mkdir(resolve(dist, 'assets'), {recursive: true})

await build({
    absWorkingDir: root,
    entryPoints: ['src/main.tsx'],
    bundle: true,
    outdir: resolve(dist, 'assets'),
    entryNames: 'app',
    chunkNames: 'chunk-[hash]',
    assetNames: 'asset-[hash]',
    format: 'esm',
    platform: 'browser',
    target: ['chrome140'],
    jsx: 'automatic',
    // 不压缩：保留 SDK 来源校验的可读性，也避免 Mobile 宿主按文本改写 SDK 时误判。
    minify: false,
    sourcemap: false,
    legalComments: 'inline',
    define: {'process.env.NODE_ENV': '"production"'},
    alias: {
        '@host/plugin-sdk': resolve(root, 'vendor/fdunav/src/plugin-sdk/index.ts'),
    },
    loader: {'.json': 'json', '.css': 'css'},
    logLevel: 'info',
})

for (const [from, to] of [
    ['static/index.html', 'index.html'],
    ['plugin.json', 'plugin.json'],
    ['README.md', 'README.md'],
    ['LICENSE', 'LICENSE'],
    ['vendor/fdunav/README.md', 'vendor/fdunav/README.md'],
    ['vendor/fdunav/LICENSE', 'vendor/fdunav/LICENSE'],
]) {
    await cp(resolve(root, from), resolve(dist, to))
}

console.log(`已构建 ${dist}`)
