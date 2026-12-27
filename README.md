~~deepseek牛逼~~
# 复旦活动 · 微信整合（FduNav 插件）

把“复旦大学相关微信公众号活动整合”的**当前可报名活动**带进 FduNav：一个插件包同时适配
FduNav Desktop、FduNav Mobile，以及作为整窗主题/页面容器的 FduNav Plugin RhineLabUI。

- 插件 ID：`org.fdunav.wechat-activity`
- 仓库：<https://github.com/Hajxkdne/FduNav-Plugin-WechatActivity>
- 版本：`1.4.1`
- 页面：`pages/activities`（在宿主中显示为「复旦活动」）
- 数据源：jsDelivr 上的公开静态 `activities.json`（由采集/处理项目 `wechat_activity_collector` 的云服务器定时更新，GitHub Pages 兜底）；文化校历活动由插件直连公开接口获取
- 许可证：AGPL-3.0-only
- 兼容：`schema_version: 2` 的 `accounts[].audience`、活动院系标签 `departments`、全部文章索引 `articles`、AI 审核 `review_status`/`review_reason` 与旧版无这些字段的数据

## 功能

- 展示当前可报名活动：公众号活动与文化校历活动合并在同一列表，按报名截止/开始时间统一排序；
  列表卡片只显示时间/报名截止/地点，简介、费用、报名方式、来源与原文链接点进详情弹层再看。
- 文化校历：插件直连 `https://whxl.fudan.edu.cn/wechat/activity`，按北京时间动态查询“今天起未来 35 天”
  的活动，规范化后并入同一列表；来源标为“主办单位·文化校历”，校区作为标签，无公开 H5 时详情展示信息而不跳转。
  校历失败不影响公众号主数据。
- 院系 / 校区标签：活动卡展示采集端 AI 抽取/审核并由管理员修正的 FduNav 官方院系与校区；推荐只依据院系标签。
- 所有公众号文章：页面右上角“所有公众号文章”按钮打开文章索引，可按标题、公众号、发布时间窗口和
  “只看已识别活动”筛选，点击标题打开原文。
- 不再在活动卡片显示 AI 审核、低置信度或人工编辑状态徽标（不显示“待审核”“待核对”“已校正”）；`review_status`/`review_reason` 字段仍兼容读取，拒绝项由采集端排除，缺失这些字段不影响筛选、排序或推荐。
- 与采集项目一致的过期判定：有报名截止时间时以截止为准（已开始但仍在报名的活动不隐藏）；已截止/已结束的活动即使存在于旧静态数据中也不显示。
- 搜索标题、地点、摘要、来源、报名方式；按公众号、活动类型、学科做“不限 → 只看 → 屏蔽”三态筛选。
- 按公众号来源筛选、只看今日新增、只看收藏；按推荐优先/最近截止/最近开始/标题排序。
- 可选读取 FduNav 的 `messagePreferences`：在本地**只按档案院系**匹配活动的院系标签推荐；校区仅作展示标签，
  不再参与打分，避免“仅仅因为同校区就推荐”的弱理由。
- 首次使用且档案可用时默认“推荐优先”；已有保存偏好或用户手动改过排序时不覆盖。另有“只看推荐”开关，默认不启用、默认展示全部活动。
- 页面内显示紧凑的档案摘要与隐私提示，不显示性别；档案读取失败或为空时给出重试并回退普通浏览。
- 本地收藏、已读标记（保存在插件 storage，不跨设备同步）。
- 自动刷新：页面打开即拉取，之后每 5 分钟轮询一次，并在窗口重新获得焦点/从后台回到前台时补刷（带 2 分钟节流）；也可手动点“刷新”。
- 日报供数：把**最多 10 条新活动**（新活动优先、再按最近截止，过滤已过期）渲染成精简纯文本（只列名称与时间/地点/来源，不含简介长文），写入插件 storage 的 `daily-report:<校园账号>` 固定键，供 FduNav 日报的「插件」来源读取。**提示词与日报输出格式由 FduNav 宿主的 LLM 设置决定，插件只提供资料、不控制输出**；精简资料让日报只提示“有哪些新活动”。**需在“设置 → 日报”勾选「插件」来源，并登录校园账号**，日报中才会出现；页面会提示一次该设置。刷新只覆盖同一个键并清理账号切换遗留的旧键，不随刷新次数堆积存储。
- 管理端提醒：与管理端读同一批提醒（随 `activities.json` 一起发布），在插件顶部显示横幅；「内容变化后弹一次」需点“知道了”才不再弹，「每次打开都弹」每次刷新都出现。已读指纹只写插件 storage 的一个固定键（最多保留 200 条），不堆积数据垃圾。
- 离线缓存：先显示上次成功缓存；首次无缓存时显示内置快照，并明确标注数据来源与更新时间。
- 通过宿主 `plugins.openLink` 打开原文和报名链接；宿主拒绝时退化为复制链接。
- 主题：自动/浅色/深色/“RhineLab 纸张”。自动模式会跟随系统深浅色；检测到 RhineLabUI 整窗时自动使用纸张主题（仍可手动切换）。

## 安装

### 1. 本地安装（无需发布）

1. 运行 `npm install && npm run check` 生成 `dist/` 与 `release/package.zip`。
2. 打开 FduNav Desktop：插件管理 → 安装压缩包（选择 `release/package.zip`）或安装目录（选择 `dist/`）。
3. 打开 FduNav Mobile：插件管理 → 用文件选择器安装同一个 `package.zip`。
4. 启用插件，在页面列表/档案架中打开「复旦活动」。

> 修改清单权限或表面后，宿主可能要求重新启用插件。

### 2. 使用 FduNav CLI（仅 Desktop，可选）

在已安装 FduNav Desktop、且安装目录的 `bin\fdunav.cmd`（或系统 `PATH` 中的 `fdunav`）可用时：

```powershell
# 用 --file 传入 JSON，避免 cmd/PowerShell 对 --json 引号的二次解析。
# 压缩包路径、启用参数、测试档案各写一个 UTF-8 文件：
'"D:/absolute/path/to/package.zip"' | Set-Content -Encoding UTF8 .\install.json
'{"id":"org.fdunav.wechat-activity","enabled":true}' | Set-Content -Encoding UTF8 .\enable.json
'{"identity":"student","gender":"","department":"数学科学学院","educationLevel":"undergraduate","grade":2024,"major":"数学与应用数学","campus":"邯郸校区"}' | Set-Content -Encoding UTF8 .\profile.json

fdunav plugins install-archive --file .\install.json
fdunav plugins set-enabled --file .\enable.json
fdunav preferences set-messages --file .\profile.json
fdunav plugins get
```

CLI 的完整命令/参数见 FduNav Desktop 仓库 `docs/cli.md`。安装后插件页会按宿主规则加入侧边栏；
如果当前未登录 FduNav，插件页能否直接显示取决于宿主版本。`--json` 也支持，但 Windows 的 `.cmd`
封装可能吞掉参数中的引号；在 PowerShell 下建议使用上面的 `--file` 写法。

### 3. 直接从 GitHub Release URL 安装（无需市场 PR）

FduNav Desktop / Mobile 也支持从 URL 安装压缩包：

```text
https://github.com/Hajxkdne/FduNav-Plugin-WechatActivity/releases/latest/download/package.zip
```

在插件管理器选择“从 URL 安装”并粘贴该地址即可。这个路径不会进入 FduNav 市场的“检查更新”链条，
新版本需要手动重新安装；需要市场更新检查时请使用下一节。

### 4. 通过市场分发

1. 本仓库：<https://github.com/Hajxkdne/FduNav-Plugin-WechatActivity>（插件代码为 AGPL-3.0-ready）。
2. 推送 `v1.4.0` tag 后，[release workflow](.github/workflows/release.yml) 会自动创建 GitHub Release 并上传
   资产名 **`package.zip`**；也可以手动创建 Release，tag 使用 `v1.4.0`，确认最新 Release 的资产名为
   **`package.zip`**。
3. 向 `CPJiNan/FduNav-Desktop` 仓库根 `plugins.json` 的 `plugins` 数组提 PR：

```json
{
  "id": "org.fdunav.wechat-activity",
  "name": "复旦活动 · 微信整合",
  "description": "浏览复旦大学相关微信公众号的当前可报名活动。",
  "repo": "https://github.com/Hajxkdne/FduNav-Plugin-WechatActivity"
}
```

并更新 `updatedAt`。桌面与移动端共用这份市场清单，移动端不需要单独提交；Mobile 仓库里的
`plugins.json` 只是副本。

## 数据流与权限

```text
wechat_activity_collector（云服务器 cron，每天 17:53）
  └─ Apify API 抓取全部公众号 → AI 审核 → scripts/export_public.py → activities.json
       └─ fudan-vx-activity-collection (GitHub 公开仓库)
            ├─ jsDelivr CDN（首选）→ https://cdn.jsdelivr.net/gh/Hajxkdne/fudan-vx-activity-collection@main/activities.json
            └─ GitHub Pages（兜底）→ https://hajxkdne.github.io/fudan-vx-activity-collection/activities.json
                 └─ 本插件 net.fetch（需 hostPermissions + accessPermissions:["net"]）

复旦文化校历（插件直连公开接口）
  └─ https://whxl.fudan.edu.cn/wechat/activity?pageNum=1&pageSize=50&beginTime=...&endTime=...
       └─ 规范化后与公众号活动合并为同一列表（校历失败不影响主数据）

两路数据 → 规范化/缓存/筛选/排序 → 三端同一页面
       └─ 自动刷新（进入即拉取 / 每 5 分钟 / 回到前台补刷，带节流）

FduNav 消息偏好（client.call('messagePreferences.get')，可选 onChanged 订阅）
  └─ 只保留在插件页面内存中
       └─ 档案院系 ↔ 活动院系标签在本地匹配
            └─ 推荐标记 / “推荐优先”排序 / “只看推荐”筛选

活动数据 → 渲染为纯文本 → client.storage.set('daily-report:<校园账号>', 文本)（固定键覆盖）
  └─ FduNav 日报「插件」来源读取（需在设置-日报启用，并登录校园账号）
```

清单申请以下能力：

| 声明 | 用途 |
|---|---|
| `permissions: ["plugins"]` | 调用 `plugins.openLink` 打开原文/报名链接（该权限同时也暴露插件管理服务，属于宿主现有粗粒度权限） |
| `permissions: ["messagePreferences"]` | 调用 `messagePreferences.get`（以及可选的 `messagePreferences.onChanged`）读取用户填写的消息偏好用于本地推荐；宿主按服务粒度授权，未授予时插件仍可正常浏览 |
| `accessPermissions: ["net"]` + `hostPermissions: ["https://cdn.jsdelivr.net", "https://hajxkdne.github.io", "https://whxl.fudan.edu.cn"]` | 用宿主网络网关读取公开 JSON（jsDelivr 首选、GitHub Pages 兜底）与复旦文化校历公开接口 |
| `accessPermissions: ["fudan-uis"]` | 读取当前校园账号 username（`auth.getStatus`），仅用于拼接宿主日报约定的 `daily-report:<username>` 键；未登录或拒绝时不写、不影响浏览 |

- **只消费公开静态 JSON**：采集后台只在本机/私有仓库运行，旧的邮件门户与安卓端已经归档。
  FduNav 插件网关只接受 HTTPS + 精确域名，且没有 Cookie 登录能力，因此本插件不连接任何登录接口。
- **隐私与不收集个人信息**：推荐使用的 FduNav 档案（身份/院系/学历/年级/专业/校区）只保存在当前页面的
  React 内存中；不写入 `client.storage`、不写入活动缓存、不随任何网络请求发送。插件 storage 里只有主题、
  浏览筛选/排序、收藏、已读键，以及给日报供数的 `daily-report:<校园账号>` 文本（仅公开活动信息，不含档案）。
  档案中的性别字段不会进入插件数据结构，也不参与推荐。校园账号 username 只用于拼日报键，不写进文本、不外发。
- **不要使用 `<a target="_blank">` 或 `window.fetch`**：宿主 CSP（`connect-src 'self'`、`sandbox` 无弹窗）
  会拦截；本实现统一走 SDK 的 `net.fetch` 与 `plugins.openLink`。

## 本地推荐规则（谁会被推荐什么）

- **唯一信号 = 档案院系 ↔ 活动院系标签**。1.4.0 起推荐只按院系：档案院系与活动 `departments` 标签精确命中
  得 40 分、去后缀别名命中得 32 分，达到阈值（30）才标为推荐。校区、学科、专业、学历、年级、账号受众标签
  都不再参与打分——避免过去“仅仅因为同校区就推荐”的弱理由。校区仍作为展示标签保留。
- **数据来源**：活动院系标签 `events[].departments` 由采集端 AI 抽取/审核并经管理员修正；文化校历活动的
  院系来自主办/承办单位文本匹配。旧数据缺少该字段时无法命中推荐，但活动仍在普通浏览中可见。
- **审核字段**：`events[].review_status`/`review_reason` 由采集端 AI 审核写入；缺失时按旧数据兼容处理，
  不影响筛选、排序或推荐。
- **所有文章索引**：顶层 `articles` 是采集端启用的公众号全部文章（标题、账号、发布时间、原文链接和
  “是否已识别为活动”）。旧数据缺少该字段时按钮显示空说明，不影响活动浏览。
- **“只看推荐”**：默认关闭，只显示达到推荐阈值的活动；无可用档案时复选框禁用并提示，不进行过滤。
  该开关只保存布尔偏好，不保存档案。
- **默认排序**：仅当本地没有任何已保存偏好且档案可用时，首次使用默认“推荐优先”；已有保存的排序或用户
  手动改过排序时不会被覆盖。没有可用档案时始终使用普通排序（最近截止）。
- **档案更新**：有 `messagePreferences` 权限时会尝试订阅 `messagePreferences.onChanged`；宿主未触发或
  订阅失败时，在窗口获得焦点/页面重新可见时重新读取，也可点击页面上的“刷新档案/重试”。
- **权限拒绝或读取失败**：页面显示简短原因并可重试，推荐排序回退为最近截止，“只看推荐”禁用，所有活动
  仍可浏览和筛选。
- **确定性**：同一档案 + 同一公开数据得到相同推荐分数与排序；不依赖随机数、时间或网络。
- **不使用性别**：不读取、不展示、不存储、不参与匹配。

## 开发

环境：Node.js（建议 ≥ 24，用于运行 TS 测试；构建使用 esbuild）、npm。

```bash
npm install
npm run typecheck   # tsc --noEmit（使用随包固定的 FduNav SDK 源码类型）
npm run test        # 纯函数测试（不联网）
npm run build       # dist/：index.html + assets/app.js + assets/app.css
npm run package     # release/package.zip（根目录含 plugin.json）
npm run validate    # 清单、CSP、相对路径、zip 结构与体积检查
npm run check       # 以上全部
```

- 另有 `.github/workflows/ci.yml`：push/PR 时在 Node 24 上运行 `npm run check` 并上传 `package.zip` artifact；
  v1.3.0 已实际运行成功。

- `src/core.ts`：规范化（含 `accounts[].audience`）、三态筛选、搜索、推荐优先/普通排序、数据质量判断；三端唯一业务实现。
- `src/profile.ts`：FduNav 消息偏好与受众标签规范化、可用性判断、院系→学科映射、档案摘要；不包含性别。
- `src/recommend.ts`：纯本地推荐打分，只按档案院系 ↔ 活动院系标签命中，输出确定性的推荐分数与原因。
- `src/calendar.ts`：文化校历公开接口直连、动态日期范围查询、字段规范化与合并去重；失败时返回空组不影响主数据。
- `src/api.ts`：`net.fetch` → storage 缓存 → 内置快照的降级链，三路都与文化校历合并。
- `src/daily-report.ts`：把活动渲染成纯文本并写入宿主日报的 `daily-report:<校园账号>` 固定键（覆盖写 + 清理旧键）；文本渲染为纯函数，便于离线测试。
- `src/host.ts`：宿主适配层——用 `window.location` + 可选 `plugins.get` 识别 Desktop / Mobile / RhineLabUI，只影响展示 profile 与默认主题，不改业务规则。
- `src/App.tsx`：响应式页面；宽屏双列卡片、窄屏单列、触控按钮 ≥36px，适配 Desktop/Mobile；负责读取/刷新消息偏好、默认推荐排序与“只看推荐”。
- `src/styles.css`：自动/浅色/深色/莱茵纸张四套主题（`data-theme`）；档案条与“推荐”徽标延续现有 token。
- `vendor/fdunav/`：从 FduNav Desktop 固定复制的 Plugin SDK 与 shared 元数据源码（AGPL-3.0）；`src/plugin-sdk/index.ts`
  只做了一处来源校验修改：同时接受 Desktop 的 `fdunav-plugin://<id>` 与 Mobile 的 `127.0.0.1` 回环 HTTP。
  这样不依赖宿主对 SDK 文本的正则改写，避免 esbuild/Vite 对常量、变量名做不同处理后移动端握手失败。
  `messagePreferences` 的院系/学历/校区枚举直接复用 `vendor/fdunav/src/shared/message-preferences.ts`，
  不在插件里另存一份，减少与宿主枚举漂移。
- `src/snapshot.json`：内置离线快照；`npm run snapshot` 可从线上重新拉取。

### 修改数据源

当前数据源固定为：

```json
{
  "dataUrl": "https://cdn.jsdelivr.net/gh/Hajxkdne/fudan-vx-activity-collection@main/activities.json",
  "dataOrigin": "https://cdn.jsdelivr.net",
  "dataFallbackUrls": [
    "https://hajxkdne.github.io/fudan-vx-activity-collection/activities.json"
  ]
}
```

优先走 jsDelivr（它从同一个公开 GitHub 仓库读取 `activities.json`），失败再尝试 GitHub Pages。
这样即使本机把 GitHub Pages/GitHub 域名映射到 `127.0.0.1`、触发 FduNav 的“目标网络未获准”，
jsDelivr 仍能作为公网来源工作。若迁移域名，需要同时改 `src/config.json` 的
`dataUrl` / `dataOrigin` / `dataFallbackUrls`、`plugin.json` 的 `hostPermissions`，然后重新构建、打包；
`npm run validate` 会检查这些 origin 都已在清单中。

### 与 RhineLabUI 的适配

- RhineLabUI 是 `views.app` 整窗主题插件，不是另一套宿主 SDK；它通过 `client.pages.open` 嵌入
  其他插件的普通 `pages` 页面。本插件以普通 `pages` 插件交付，因此天然可在 RhineLabUI 中打开。
- RhineLabUI 的 iframe CSS 不会继承到本插件页面，所以本插件提供独立“RhineLab 纸张”主题
  （暖灰底、墨色文字、直角、无阴影），检测到当前整窗应用是 RhineLabUI 时自动采用（用户仍可在右上角切换）。
- 设置入口放在本插件页面内（筛选面板），不申请 `views.settings.*`，不依赖宿主内置设置页。

## 已知限制

- 仅做只读浏览；不能在插件内管理公众号、修改来源账号或编辑活动。插件侧按 Asia/Shanghai 的截止/结束时间隐藏过期活动；活动是否“进行中”没有独立分组。运营者在独立的采集项目 `webui`（8000，仅本机）审核编辑。
- 静态 `activities.json` 由云服务器 cron 更新；若采集/推送失败或静态站未更新，插件会显示旧数据/快照并给出“超过 48 小时未更新”提示。
- 文化校历活动来自公开接口的实时查询，只覆盖“今天起未来 35 天”；接口不可达时该类活动不显示，但公众号活动不受影响。
- FduNav 的网络服务会拒绝解析到回环/私有地址的公网目标。若本机 hosts 或代理把 `github.io`/`github.com`
  映射到 `127.0.0.1`，GitHub Pages 直连会显示“目标网络未获准”；因此 1.3.2 起首选 jsDelivr 的同一份
  GitHub 数据，GitHub Pages 仅作兜底。若 jsDelivr 也不可达，则回退缓存/内置快照。
- 收藏/已读只存当前设备（FduNav 插件 storage），不同端之间不同步。
- 推荐质量取决于档案完整度与采集端维护的 `accounts[].audience` 标签；旧 JSON 没有受众标签时只能依据学科
  与事件文本，推荐数量会更少（仍不会隐藏普通活动）。
- 宿主当前的 `messagePreferences.onChanged` 对部分设置路径可能不触发；插件在窗口焦点/页面可见性变化时
  重新读取，并提供手动“刷新档案”。档案本身不会持久化到插件侧。
- 教职工只按院系/校区推荐，学历/专业/年级等学生字段即使存在也不参与。
- 原文链接可能随微信签名过期；报名前请以原文为准。
- `plugins`、`messagePreferences` 与 `fudan-uis` 权限均按服务粒度授权；若从 1.0.0 升级，宿主可能要求重新启用插件。
  如果 `messagePreferences` 未授予或读取失败，插件仍可正常浏览；`fudan-uis` 未授予/未登录时仅不写日报来源，不影响活动浏览。
- 与 FduNav Desktop 的 `plugins.openLink` 交互在无网络/宿主拒绝时降级为复制链接。

## 版本记录

- **1.4.1（当前）**：新增按校区筛选（邯郸/枫林/江湾/张江，卡片用短标记）；把“今日新增”改为“上次打开后新增”，
  依据公开数据的 `created_at`（入库时间）并在本机记录上次打开时间重算，旧缓存缺省 `created_at` 时保留原
  `is_new`；搜索关键词纳入校区字段；文化校历活动显式置空 `created_at`，不参与新增判定。
- **1.4.0**：文化校历直连并与公众号活动合并为同一列表（按报名截止排序，来源标“主办单位·文化校历”，
  校区作标签）；列表卡片精简为时间/截止/地点，简介/费用/报名方式/来源移入详情弹层；推荐改为只按档案院系
  匹配活动院系标签，校区不再参与打分；`plugin.json` 增加 `https://whxl.fudan.edu.cn` 白名单。
  新增自动刷新（定时 + 回到前台补刷，带节流）、向 FduNav 日报供数（插件来源，固定键覆盖写入并清理旧键，
  不随刷新堆积），相应新增 `fudan-uis` 访问权限。公开数据新增 `notices` 字段，
  插件与管理端显示同一批提醒（同一指纹去重，已读记录固定键覆盖）。本版本为上述功能的首个正式发布。
- **1.3.4**：移除活动卡片上的“待审核”“待核对”“已校正”徽标，不再用审核/低置信度/人工编辑状态标记活动。
- **1.3.3**：移除推荐档案栏中的本机计算/不上传隐私提示行，其余功能不变。
- **1.3.2**：实时数据优先从 jsDelivr 读取同一份 GitHub 公开仓库的 `activities.json`，
  GitHub Pages 作为兜底；解决本机 GitHub 域名解析到 `127.0.0.1` 时 FduNav 网络拒绝实时读取的问题。
- **1.3.1**：内置快照更新为 2026-12-17 19:15 的公开数据（8 个当前可报名活动、152 条全部公众号
  文章索引，含当前活动的院系标签）；其余代码与 1.3.0 相同。
- **1.3.0**：活动卡展示院系标签并用于本地推荐加权；新增“所有公众号文章”索引浏览（标题/公众号/
  发布时间/只看活动筛选）；兼容缺少 `departments`、`articles` 的旧数据。
- **1.2.0**：读取并展示采集端 AI 审核的 `review_status`/`review_reason`，为 `needs_review` 活动增加
  “待审核”徽标与审核原因提示；旧数据仍按抽取置信度回退显示“待核对”；兼容 `schema_version: 2`；
  manifest/package 版本同步与离线测试。
- **1.1.0**：新增 `messagePreferences` 权限与本地推荐（推荐优先排序、“只看推荐”、档案摘要与隐私
  提示、权限/错误回退）；兼容 `schema_version: 2` 的 `accounts[].audience` 与旧版无 `audience` 数据；
  manifest/package 版本同步；补充院系→学科映射与离线测试。
- **1.0.0**：首个版本，只读浏览公开活动、三态筛选、搜索、收藏/已读与离线缓存。

## 验证

- `npm run check`：TypeScript 类型检查、**37** 个纯函数测试、构建、打包、清单/CSP/zip 校验；
  `plugin.json` 与 `package.json` 均为 `1.4.1`。
- 已在 FduNav Desktop v1.0.0（仓库源码构建）中用真实 `plugins:install-archive` / `plugins:set-enabled`
  安装启用，并在真实 Electron 窗口中加载 `fdunav-plugin://org.fdunav.wechat-activity/index.html`；
  真实宿主的 `messagePreferences` 读取、推荐排序与“只看推荐”已验证（该次数据来自内置 v2 快照）。
- 手工验收清单：
  1. 桌面端安装目录/压缩包 → 启用 → 页面打开且在 8 秒内就绪；
  2. 刷新成功/断网/超时/空数据时显示网络、缓存或内置快照来源；
  3. 搜索、三态筛选、只看收藏、排序、收藏/已读（重启后保留）；
  4. 完成消息偏好后首次打开：默认“推荐优先”、显示档案摘要与“推荐”徽标；清除/保留本地偏好后重启，
     确认已有排序不被覆盖；
  5. 勾选“只看推荐”：结果缩小且不显示普通活动；取消后恢复全部；档案为空/权限拒绝时复选框禁用并提示；
  6. 修改 FduNav 消息偏好后，观察 onChanged 或切回页面时的刷新；读取失败时“重试”可用；
  7. 点击标题/原文/报名链接由宿主打开，宿主拒绝时复制链接；
  8. RhineLabUI 整窗下打开页面，切换“RhineLab 纸张”并确认档案条/推荐徽标样式正常；
  9. 移动端窄屏单列、触控尺寸、长标题/长报名方式不溢出；
  10. 检查移动端宿主提供的 JS 仍保留握手来源校验（本包不依赖其正则改写，但请确认未被破坏）。
