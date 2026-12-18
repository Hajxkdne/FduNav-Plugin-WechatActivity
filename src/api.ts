import snapshot from './snapshot.json';
import config from './config.json';
import {normalizePayload, type ActivityPayload} from './core';
import {fetchWhxlGroup, mergeWhxl} from './calendar';

export type LoadSource = 'network' | 'cache' | 'snapshot';

export interface LoadOutcome {
    payload: ActivityPayload;
    source: LoadSource;
    savedAt: string;
    message: string;
}

interface CachedPayload {
    saved_at: string;
    payload: unknown;
}

/** 只依赖插件 SDK 的最小接口，便于用一个对象同时适配 Desktop / Mobile / RhineLab。 */
export interface DataClient {
    storage: {
        get<T = unknown>(key: string): Promise<T | null>;
        set(key: string, value: unknown): Promise<void>;
    };
    net: {
        fetch(request: {
            url: string;
            method?: 'GET';
            responseType?: 'json';
            timeoutMs?: number;
        }): Promise<{status: number; ok: boolean; body: unknown}>;
    };
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * 加载顺序：jsDelivr（GitHub 仓库数据的 CDN）→ GitHub Pages 兜底 → 上次缓存 → 内置快照。
 * 公众号主数据就绪后，再直连文化校历公开接口并入；校历失败不影响主数据。
 * FduNav 的网络服务会拒绝解析到回环/私有地址的目标；当本机 GitHub 域名被 hosts/代理
 * 指向 127.0.0.1 时，jsDelivr 仍可从公网读取同一份 GitHub 数据。每个来源都受
 * plugin.json 的 hostPermissions 约束。
 */
export async function loadActivities(client: DataClient): Promise<LoadOutcome> {
    let cached: CachedPayload | null = null;
    try {
        const raw = await client.storage.get<CachedPayload>(config.cacheKey);
        if (raw && typeof raw === 'object' && raw.payload !== undefined) cached = raw;
    } catch {
        // 存储不可用不阻塞实时数据
    }

    const liveUrls = [config.dataUrl, ...(config.dataFallbackUrls ?? [])];
    const failures: string[] = [];
    for (const liveUrl of liveUrls) {
        try {
            const response = await client.net.fetch({
                url: `${liveUrl}?t=${Date.now()}`,
                method: 'GET',
                responseType: 'json',
                timeoutMs: 20_000,
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const payload = normalizePayload(response.body);
            if (!payload.groups.length && payload.total === 0) {
                // 合法的空结果也接受，但保留 generated_at；避免把错误对象当空数据。
                const generated = payload.generated_at;
                if (!generated) throw new Error('返回内容不是有效的 activities.json');
            }
            const savedAt = new Date().toISOString();
            try {
                await client.storage.set(config.cacheKey, {saved_at: savedAt, payload});
            } catch {
                // 缓存失败不影响本次展示
            }
            // 文化校历直连失败时保留原 payload，不触发降级。
            const merged = mergeWhxl(payload, await fetchWhxlGroup(client));
            return {payload: merged, source: 'network', savedAt, message: ''};
        } catch (error) {
            failures.push(`${new URL(liveUrl).host}: ${errorText(error)}`);
        }
    }

    const message = failures.join('；') || '实时数据获取失败';
    if (cached) {
        const payload = normalizePayload(cached.payload);
        return {
            payload: mergeWhxl(payload, await fetchWhxlGroup(client)),
            source: 'cache',
            savedAt: cached.saved_at,
            message: `实时更新失败，正在显示上次缓存：${message}`,
        };
    }
    const snapshotPayload = normalizePayload(snapshot);
    return {
        payload: mergeWhxl(snapshotPayload, await fetchWhxlGroup(client)),
        source: 'snapshot',
        savedAt: snapshotPayload.generated_at,
        message: `实时更新失败，正在显示内置快照：${message}`,
    };
}

export async function copyText(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // 某些 WebView/自定义协议下 Clipboard API 不可用，走下面的兜底
    }
    try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(area);
        return ok;
    } catch {
        return false;
    }
}
