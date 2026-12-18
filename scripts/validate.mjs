import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {unzipSync} from 'fflate'

const root = fileURLToPath(new URL('..', import.meta.url))
const failures = []
const check = (condition, message) => {
    if (!condition) failures.push(message)
}

const manifest = JSON.parse(await readFile(resolve(root, 'plugin.json'), 'utf8'))
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const config = JSON.parse(await readFile(resolve(root, 'src/config.json'), 'utf8'))

check(manifest.apiVersion === 1, 'plugin.json: apiVersion 必须为 1')
check(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(manifest.id), 'plugin.json: id 格式无效')
check(typeof manifest.name === 'string' && manifest.name.length <= 80, 'plugin.json: name 长度无效')
check(typeof manifest.version === 'string' && manifest.version.length <= 40, 'plugin.json: version 无效')
check(manifest.version === pkg.version, 'plugin.json 与 package.json 版本不一致')
check(typeof manifest.description === 'string' && manifest.description.length <= 280, 'plugin.json: description 过长')
check(Array.isArray(manifest.pages) && manifest.pages.length > 0, 'plugin.json: 至少需要一个 pages 页面')
check(manifest.permissions?.includes('plugins'), 'plugin.json: 缺少 plugins 权限（plugins.openLink）')
check(manifest.permissions?.includes('messagePreferences'), 'plugin.json: 缺少 messagePreferences 权限（本地推荐）')
check(manifest.accessPermissions?.includes('net'), 'plugin.json: 缺少 net 访问权限')
check(manifest.accessPermissions?.includes('fudan-uis'), 'plugin.json: 缺少 fudan-uis 访问权限（日报供数需要账号标识）')
check(config.dailyReportKeyPrefix === 'daily-report:', 'config.json: dailyReportKeyPrefix 必须与宿主约定的 daily-report: 一致')
check(manifest.hostPermissions?.includes(config.dataOrigin), 'plugin.json: hostPermissions 未包含数据源 origin')

const dataUrl = new URL(config.dataUrl)
check(dataUrl.protocol === 'https:', 'config.json: dataUrl 必须是 HTTPS')
check(dataUrl.origin === config.dataOrigin, 'config.json: dataOrigin 与 dataUrl 不一致')
check(!/^https?:\/\/(?:127\.0\.0\.1|localhost|\d+\.\d+\.\d+\.\d+)/i.test(config.dataUrl),
    'config.json: 不能使用本机/IP 数据源（FduNav 会拒绝）')
const fallbackUrls = Array.isArray(config.dataFallbackUrls) ? config.dataFallbackUrls : []
for (const raw of fallbackUrls) {
    const fallback = new URL(raw)
    check(fallback.protocol === 'https:', 'config.json: dataFallbackUrls 必须是 HTTPS')
    check(manifest.hostPermissions?.includes(fallback.origin), 'plugin.json: hostPermissions 未包含回退数据源 origin')
    check(!/^https?:\/\/(?:127\.0\.0\.1|localhost|\d+\.\d+\.\d+\.\d+)/i.test(raw),
        'config.json: 回退数据源不能使用本机/IP 地址')
}

const calendarUrl = new URL(config.calendarUrl)
check(calendarUrl.protocol === 'https:', 'config.json: calendarUrl 必须是 HTTPS')
check(calendarUrl.origin === config.calendarOrigin, 'config.json: calendarOrigin 与 calendarUrl 不一致')
check(manifest.hostPermissions?.includes(config.calendarOrigin), 'plugin.json: hostPermissions 未包含文化校历 origin')
const calendarDetail = new URL(config.calendarDetailUrl)
check(calendarDetail.origin === config.calendarOrigin, 'config.json: calendarDetailUrl 与文化校历 origin 不一致')
check(typeof config.calendarQuery === 'string' && config.calendarQuery.includes('pageNum='),
    'config.json: calendarQuery 需包含分页参数')

const dist = resolve(root, 'dist')
const html = await readFile(resolve(dist, 'index.html'), 'utf8')
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
check(scripts.length === 1, 'index.html: 应恰好有一个外链脚本')
for (const [, attrs, body] of scripts) {
    check(/\bsrc\s*=/.test(attrs), 'index.html: <script> 必须使用外链 src（CSP 禁止内联脚本）')
    check(!body.trim(), 'index.html: <script> 不能包含内联代码')
    check(!/\son\w+\s*=/i.test(attrs), 'index.html: 不能使用内联事件处理器')
}
check(!/\son\w+\s*=\s*["']/i.test(html), 'index.html: 不能使用内联事件属性')
for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    const value = match[1]
    check(!value.startsWith('/') && !/^[a-z]+:/i.test(value), `index.html: 资源必须使用相对路径：${value}`)
}
check(!/<form\b/i.test(html), 'index.html: CSP 禁止表单提交')

for (const page of manifest.pages) {
    const target = resolve(dist, page.entry)
    let exists = true
    try {
        await readFile(target)
    } catch {
        exists = false
    }
    check(exists, `dist 中缺少页面入口：${page.entry}`)
    check(/^[a-z][a-z0-9-]{0,47}$/.test(page.id), `页面 ID 无效：${page.id}`)
    check(typeof page.title === 'string' && page.title.length <= 48, `页面标题无效：${page.title}`)
}

const js = await readFile(resolve(dist, 'assets/app.js'), 'utf8')
const css = await readFile(resolve(dist, 'assets/app.css'), 'utf8')
check(js.length > 10_000, 'dist/assets/app.js 过小，疑似未正确构建')
check(js.includes('fdunav-plugin'), 'JS 未包含 FduNav Desktop 来源校验特征')
check(js.includes('127.0.0.1'), 'JS 未包含 FduNav Mobile 回环来源校验特征')
check(js.includes('plugins.openLink'), 'JS 未包含 plugins.openLink 调用')
check(js.includes('messagePreferences.get'), 'JS 未包含 messagePreferences.get 调用（本地推荐）')
check(js.includes('daily-report:'), 'JS 未包含日报供数键（daily-report:）')
check(js.includes('auth.status') || js.includes('fudan-uis'), 'JS 未包含日报供数所需的校园账号读取')
check(!js.includes('sourceMappingURL'), 'JS 不应包含 source map')
check(css.length > 1_000, 'dist/assets/app.css 为空或过小')

// 发布包检查
const zipBytes = await readFile(resolve(root, 'release/package.zip'))
const zip = unzipSync(new Uint8Array(zipBytes))
const names = Object.keys(zip)
check(names.includes('plugin.json'), 'package.zip: 根目录缺少 plugin.json')
check(!names.some(name => name.startsWith('src/')), 'package.zip: 不应包含未打包的 src/')
let total = 0
for (const name of names) {
    check(!name.startsWith('/') && !name.split('/').includes('..'), `package.zip: 非法路径 ${name}`)
    check(!name.includes('node_modules/') && !name.includes('.git/'), `package.zip: 不应包含 ${name}`)
    check(!/\.env(?:\.|$)/.test(name), `package.zip: 不应包含环境文件 ${name}`)
    total += zip[name].length
}
check(names.length <= 10_000, 'package.zip: 文件数超过 10000')
check(total <= 256 * 1024 * 1024, 'package.zip: 解压后超过 256 MiB')
for (const page of manifest.pages) {
    check(names.includes(page.entry), `package.zip: 缺少页面入口 ${page.entry}`)
}
check(names.some(name => name.startsWith('assets/app.js')), 'package.zip: 缺少 assets/app.js')
check(names.some(name => name.startsWith('assets/app.css')), 'package.zip: 缺少 assets/app.css')

if (failures.length) {
    console.error('插件校验失败：')
    for (const message of failures) console.error(' - ' + message)
    process.exit(1)
}
console.log(`插件校验通过：${manifest.id}@${manifest.version}，${names.length} 个打包文件，${(total / 1024).toFixed(1)} KiB`)
