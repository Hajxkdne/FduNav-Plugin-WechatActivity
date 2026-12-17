import type {PluginClient} from '@host/plugin-sdk'

export type HostKind = 'desktop' | 'mobile' | 'rhinelab'

/** RhineLabUI 的清单 id；仅用于选择默认主题/样式 profile，不改变任何业务行为。 */
export const RHINELAB_PLUGIN_ID = 'top.cpjinan.rhinelabui'

export function resolveHost(
    location: {protocol: string; hostname: string},
    application: string | null | undefined,
): HostKind {
    if (location.protocol === 'http:' && location.hostname === '127.0.0.1') return 'mobile'
    if (typeof application === 'string' && application.toLowerCase().includes('rhinelab')) return 'rhinelab'
    return 'desktop'
}

/**
 * 宿主适配层：Desktop（fdunav-plugin://）、Mobile（127.0.0.1 回环 HTTP）、
 * RhineLabUI（整窗插件）共用同一页面；这里只返回展示 profile，不复制业务逻辑。
 */
export async function detectHost(client: PluginClient): Promise<HostKind> {
    const immediate = resolveHost(window.location, null)
    if (immediate === 'mobile') return 'mobile'
    try {
        const state = await client.call('plugins.get')
        if (state.ok) return resolveHost(window.location, state.data?.application)
    } catch {
        // 无 plugins 权限或宿主不提供 plugins.get 时按普通 Desktop 处理
    }
    return resolveHost(window.location, null)
}
