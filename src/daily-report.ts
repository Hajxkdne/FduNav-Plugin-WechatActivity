/**
 * 向 FduNav 日报供数。
 *
 * 宿主在生成日报时会读取每个已启用插件 storage 里的
 * `daily-report:<当前登录校园账号 username>` 这个键，当作一份纯文本文档
 * （取前 24000 字）交给 LLM 抽取「事项」。因此本模块：
 *
 * - 把当前活动列表渲染成结构化的纯文本摘要，标题/时间/地点等作为原文证据；
 * - 用固定键覆盖写入，绝不按刷新次数新增键或追加历史，避免存储垃圾堆积；
 * - 写入前清理本插件遗留的其他 `daily-report:` 键（例如切换账号后的旧键），
 *   进一步保证存储里始终只有一份日报数据。
 *
 * 隐私：只写公开活动信息；username 仅用于拼接宿主约定的键，不进入文本，
 * 不随网络请求发出。用户需在「设置 → 日报」勾选「插件」来源才会生效，
 * 且需登录校园账号（否则宿主日报本身也无法生成）。
 */
import config from './config.json';
import {isActivityExpired, type ActivityEvent, type ActivityPayload} from './core';

/** 宿主日报对单个来源的文本截断上限（见 FduNav-Desktop daily-report.ts）。 */
const BODY_LIMIT = 24_000;

/** 供数活动数量上限（只让日报提示有哪些新活动，不做完整清单）。 */
const MAX_EVENTS = Number.isFinite(config.dailyReportMaxEvents)
    ? Math.max(1, Math.floor(config.dailyReportMaxEvents))
    : 10;

/** 供数所需的宿主能力最小接口，便于用假对象单测。 */
export interface DailyReportClient {
    storage: {
        set(key: string, value: unknown): Promise<void>;
        delete(key: string): Promise<void>;
        keys(): Promise<string[]>;
    };
    auth: {
        getStatus(provider: 'fudan-uis'): Promise<{signedIn: boolean; account?: string | null}>;
    };
}

export interface DailyWriteResult {
    written: boolean;
    key?: string;
    chars?: number;
    reason?: string;
}

/** 单行文本：去掉换行，压空白，限长度。 */
function line(value: string | null | undefined, limit = 200): string {
    if (typeof value !== 'string') return '';
    return value.replace(/\s+/g, ' ').trim().slice(0, limit);
}

/**
 * 按「新活动优先 → 报名最近截止」挑选供数活动，并过滤已过期项。
 *
 * 日报的目的是让用户快速知道「有哪些新活动」，不是完整活动清单，
 * 因此只取最多 MAX_EVENTS 条。is_new 在前，组内按报名截止时间升序（无截止置后）。
 */
export function pickDailyEvents(payload: ActivityPayload, now: Date = new Date(), max = MAX_EVENTS): ActivityEvent[] {
    const events = payload.groups.flatMap(group => group.events)
        .filter(event => !isActivityExpired(event, now) && !!event.title.trim());
    events.sort((a, b) => {
        if (a.is_new !== b.is_new) return a.is_new ? -1 : 1;
        const ad = a.deadline || '9999-12-31';
        const bd = b.deadline || '9999-12-31';
        return ad.localeCompare(bd);
    });
    return events.slice(0, max);
}

/**
 * 把活动数据渲染成日报用的精简纯文本（纯函数，可单测）。
 *
 * 只含最多 MAX_EVENTS 条活动，每条以标题为主，附最少的时间/地点/来源作为原文证据；
 * 不含简介、费用、报名方式等长文本——宿主 AI 据此只会生成简短摘要。
 * 总量以宿主 24000 字上限为硬约束，按整条截断，不产出半条记录。
 */
export function renderDailyReportText(payload: ActivityPayload, limit = BODY_LIMIT, now: Date = new Date()): string {
    const picked = pickDailyEvents(payload, now);
    const lines: string[] = [
        '复旦校园新活动（微信公众号与文化校历整合，数据更新于 '
        + line(payload.generated_at || '未知', 40) + '）',
        '以下是近期值得关注的活动，列出名称与关键信息。',
        '',
    ];
    for (const event of picked) {
        const parts: string[] = ['活动：' + line(event.title, 160)];
        const when = line(event.start_text || event.deadline_text || event.deadline, 120);
        if (when) parts.push('时间：' + when);
        const location = line(event.location, 160);
        if (location) parts.push('地点：' + location);
        const sources = event.sources.filter(Boolean).map(value => line(value, 80));
        if (sources.length) parts.push('来源：' + sources.join('、'));

        const block = parts.join(' ') + '\n';
        if (lines.join('\n').length + block.length > limit) break;
        lines.push(block);
    }
    return lines.join('\n').trim().slice(0, limit);
}

/** 账号 username 是否可作为 storage key 的组成部分。 */
function validUser(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 80
        && !/[\x00-\x1f]/.test(value);
}

/**
 * 把当前活动写入宿主日报来源。
 *
 * - 拿不到登录账号 / 未登录时不写，并返回原因（不抛错、不影响活动展示）。
 * - 固定键覆盖写入；随后删除本插件遗留的其他日报键，避免堆积。
 */
export async function writeDailyReport(client: DailyReportClient, payload: ActivityPayload): Promise<DailyWriteResult> {
    let username: string | null = null;
    try {
        const status = await client.auth.getStatus('fudan-uis');
        if (status?.signedIn && validUser(status.account)) username = status.account;
    } catch {
        return {written: false, reason: '未获取到校园账号登录状态'};
    }
    if (!username) return {written: false, reason: '需先登录校园账号，日报才能读取插件来源'};

    const key = config.dailyReportKeyPrefix + username;
    const text = renderDailyReportText(payload);
    try {
        await client.storage.set(key, text);

        // 清理本插件遗留的其他日报键（如切换账号后的旧键），保证始终只有一份。
        try {
            const keys = await client.storage.keys();
            await Promise.all(keys
                .filter(item => item.startsWith(config.dailyReportKeyPrefix) && item !== key)
                .map(item => client.storage.delete(item)));
        } catch {
            // 清理失败不影响本次写入
        }
        return {written: true, key, chars: text.length};
    } catch {
        return {written: false, reason: '写入日报来源失败（插件存储空间可能已满）'};
    }
}
