import {mkdir, readdir, readFile, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve, relative, sep} from 'node:path'
import {zipSync} from 'fflate'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = resolve(root, 'dist')

async function collect(directory) {
    const files = []
    for (const entry of await readdir(directory, {withFileTypes: true})) {
        const path = resolve(directory, entry.name)
        if (entry.isDirectory()) files.push(...await collect(path))
        else if (entry.isFile()) files.push(path)
    }
    return files
}

const files = await collect(dist)
const entries = {}
const list = []
for (const file of files.sort()) {
    const name = relative(dist, file).split(sep).join('/')
    entries[name] = new Uint8Array(await readFile(file))
    list.push({name, size: entries[name].length})
}
if (!list.some(item => item.name === 'plugin.json')) {
    console.error('dist 中缺少 plugin.json，请先运行 npm run build')
    process.exit(1)
}

const zip = zipSync(entries, {level: 9})
const target = resolve(root, 'release/package.zip')
await mkdir(resolve(root, 'release'), {recursive: true})
await writeFile(target, zip)
console.log(`已生成 ${target}（${list.length} 个文件，${(zip.length / 1024).toFixed(1)} KiB）`)
for (const item of list) console.log(`  ${item.name} (${item.size} B)`)
