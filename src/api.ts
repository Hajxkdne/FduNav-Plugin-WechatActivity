import snapshot from './snapshot.json';
import config from './config.json';
import {normalizePayload, type ActivityPayload} from './core';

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
 * 加载顺序：GitHub Pages 实时 JSON → 上次成功缓存 → 内置快照。
 * 这样三端在离线/网络受限时仍能看到最近一次已知活动，并明确标出来源。
 */
export async function loadActivities(client: DataClient): Promise<LoadOutcome> {
    let cached: CachedPayload | null = null;
    try {
        const raw = await client.storage.get<CachedPayload>(config.cacheKey);
        if (raw && typeof raw === 'object' && raw.payload !== undefined) cached = raw;
    } catch {
        // 存储不可用不阻塞实时数据
    }

    try {
        const response = await client.net.fetch({
            url: `${config.dataUrl}?t=${Date.now()}`,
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
        return {payload, source: 'network', savedAt, message: ''};
    } catch (error) {
        const message = errorText(error);
        if (cached) {
            return {
                payload: normalizePayload(cached.payload),
                source: 'cache',
                savedAt: cached.saved_at,
                message: `实时更新失败，正在显示上次缓存：${message}`,
            };
        }
        return {
            payload: normalizePayload(snapshot),
            source: 'snapshot',
            savedAt: normalizePayload(snapshot).generated_at,
            message: `实时更新失败，正在显示内置快照：${message}`,
        };
    }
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
