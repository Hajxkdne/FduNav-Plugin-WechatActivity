import {readFile, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const config = JSON.parse(await readFile(resolve(root, 'src/config.json'), 'utf8'))
const url = process.env.PLUGIN_SNAPSHOT_URL || config.dataUrl
const response = await fetch(url, {headers: {accept: 'application/json'}})
if (!response.ok) {
    console.error(`下载失败：HTTP ${response.status} ${url}`)
    process.exit(1)
}
const text = await response.text()
let data
try {
    data = JSON.parse(text)
} catch (error) {
    console.error('返回内容不是 JSON')
    process.exit(1)
}
if (!data || typeof data !== 'object' || !Array.isArray(data.groups) || typeof data.generated_at !== 'string') {
    console.error('返回内容缺少 groups / generated_at，拒绝覆盖内置快照')
    process.exit(1)
}
await writeFile(resolve(root, 'src/snapshot.json'), JSON.stringify(data, null, 2) + '\n', 'utf8')
console.log(`已更新 src/snapshot.json（generated_at=${data.generated_at}，${data.total ?? '?'} 个活动）`)
