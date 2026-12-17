# FduNav Plugin SDK（随包固定副本）

来源：`https://github.com/CPJiNan/FduNav-Desktop`

- 复制自 Desktop 仓库 `src/plugin-sdk/` 与 `src/shared/`（调研快照 `3069e52`，2026-12）。
- 许可证：AGPL-3.0（见同目录 `LICENSE`）。
- 目的：让插件构建不依赖同级 Desktop 仓库与 `node_modules`，并让产物可同时运行在
  Desktop（`fdunav-plugin://`）与 Mobile（`127.0.0.1` 回环 HTTP）上。

## 本地修改（仅一处）

`src/plugin-sdk/index.ts` 的握手来源校验原本只接受
`window.location.protocol === 'fdunav-plugin:' && window.location.hostname === handshake.pluginId`。
Mobile 宿主在提供 JS 时会对该判断做文本替换；为了避免依赖构建器是否内联常量/改写变量名，
这里改为显式同时接受：

- Desktop：`fdunav-plugin://<pluginId>`
- Mobile：`http://127.0.0.1:<port>`（不含路径；mobile/server.ts 的实际形态）

其余 SDK 代码保持不变并随仓库固定；升级 SDK 时请同步本说明与
`scripts/validate.mjs` 里的来源校验检查。
