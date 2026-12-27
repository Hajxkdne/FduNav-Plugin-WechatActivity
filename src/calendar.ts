/**
 * 文化校历直连数据源。
 *
 * 复旦文化校历公开接口（whxl.fudan.edu.cn）无需鉴权，插件通过宿主网络网关
 * （net.fetch）直接读取，把接口原始活动规范化为与 activities.json 一致的
 * ActivityEvent / ActivityGroup，再与公众号数据合并展示。
 *
 * 设计约束：
 * - 只做「读取 + 字段映射 + 展示文案生成」，不做任何需要登录或用户态的操作。
 * - 文化校历失败时不影响公众号主数据：调用方 loadActivities 会吞掉这里的错误。
 * - 不触碰用户隐私：不读取 messagePreferences，不发任何用户资料到接口。
 */
import config from './config.json';
import type {DataClient} from './api';
import type {ActivityEvent, ActivityGroup, ActivityPayload} from './core';
import {sortEvents} from './core';

/** 接口顶层响应。 */
interface WhxlResponse {
    code?: number;
    msg?: string;
    data?: {
        list?: unknown[];
        isLastPage?: boolean;
    };
}

/** 文化校历字段枚举说明（见抓包报告）：1 展览/演出、2 讲座、3 会议/论坛、4 沙龙/发布会、5 课程/培训、6 宣讲会。 */
const ACTIVITY_TYPE_LABEL: Record<number, string> = {
    1: '展览',
    2: '讲座',
    3: '会议',
    4: '沙龙',
    5: '课程',
    6: '宣讲会',
};

const ACTIVITY_FORMAT_LABEL: Record<number, string> = {
    1: '线上',
    2: '线下',
    3: '线上线下',
};

const REGIST_FORMAT_LABEL: Record<number, string> = {
    1: '无需报名',
    2: '现场报名',
    3: '链接报名',
    4: '扫码报名',
    5: '其他方式',
};

function record(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : null;
}

function text(value: unknown, limit = 4000): string {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    return String(value).slice(0, limit).trim();
}

/** 文化校历时间为「2026-12-22 14:30:00」格式，转成带 +08:00 的 ISO 字符串。 */
function toIso(value: unknown): string | null {
    const raw = text(value, 40);
    if (!raw) return null;
    const match = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?$/);
    if (!match) return null;
    return `${match[1]}T${match[2]}:00+08:00`;
}

/** 展示文案：12月22日 14:30。 */
function displayTime(value: unknown): string {
    const raw = text(value, 40);
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/);
    if (!match) return '';
    return `${Number(match[2])}月${Number(match[3])}日 ${match[4]}`;
}

/** 报名截止只保留日期，和 activities.json 契约一致。 */
function dateOnly(value: unknown): string | null {
    const match = text(value, 40).match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
}

/** activityContent 是 HTML：去掉标签、解码常见实体、压缩空白，作为 summary。 */
function htmlToText(value: unknown, limit = 1000): string {
    let raw = text(value, 20000);
    if (!raw) return '';
    raw = raw.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
    raw = raw.replace(/<br\s*\/?\s*>/gi, '\n');
    raw = raw.replace(/<\/p>/gi, '\n');
    raw = raw.replace(/<[^>]+>/g, '');
    raw = raw.replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#(\d+);/g, (_all, code: string) => {
            const num = Number(code);
            return Number.isFinite(num) && num > 0 && num < 0x110000
                ? String.fromCodePoint(num) : '';
        });
    return raw.split('\n').map(line => line.replace(/\s+/g, ' ').trim())
        .filter(Boolean).join('\n').slice(0, limit).trim();
}

/** 单个文化校历活动 → 与 activities.json 一致的 ActivityEvent。 */
export function normalizeWhxlEvent(raw: unknown): ActivityEvent | null {
    const item = record(raw);
    if (!item) return null;
    const sourceId = text(item.id, 40);
    const title = text(item.activityName, 300);
    if (!title) return null;

    const typeNum = typeof item.activityType === 'number' ? item.activityType : 0;
    const formatNum = typeof item.activityFormat === 'number' ? item.activityFormat : 0;
    const registNum = typeof item.registFormat === 'number' ? item.registFormat : 0;
    const category = ACTIVITY_TYPE_LABEL[typeNum] ?? '其他';

    const startAt = toIso(item.activityStart);
    const endAt = toIso(item.activityEnd);
    const deadline = dateOnly(item.registEnd);
    const deadlineText = deadline ? `报名截止 ${displayTime(item.registEnd)}` : '';

    const schoolName = text(item.schoolName, 40);
    const address = text(item.address, 200);
    const location = [schoolName, address].filter(Boolean).join(' · ');
    const formatLabel = ACTIVITY_FORMAT_LABEL[formatNum];
    const locationText = formatLabel ? `${location}（${formatLabel}）` : location;

    const org = text(item.orgName, 120);
    const subtitle = text(item.activitySubtitle, 200);
    const summaryParts = [subtitle, htmlToText(item.activityContent)].filter(Boolean);
    const registration = REGIST_FORMAT_LABEL[registNum] ?? '';

    const departments: string[] = [];
    const rawDepartments = item.departments;
    if (Array.isArray(rawDepartments)) {
        for (const dep of rawDepartments) {
            const name = text(dep, 120);
            if (name && !departments.includes(name)) departments.push(name);
        }
    }

    return {
        article_key: `whxl:${sourceId || title}`,
        title,
        // 文化校历是纯小程序，详情接口返回 JSON 而非网页，电脑/手机浏览器都打不开成可读页面。
        // 因此不提供外链；完整信息已在详情弹层展示。（若日后拿到官方 H5 页面地址，可在此填回。）
        url: '',
        category,
        discipline: '综合',
        start_text: displayTime(item.activityStart) || text(item.activityStart, 100),
        start_at: startAt,
        end_at: endAt,
        deadline_text: deadlineText,
        deadline,
        location: locationText,
        registration_url: '',
        registration_method: registration,
        fee: '未注明',
        summary: summaryParts.join('\n').slice(0, 1000),
        // 来源标注为「主办单位·文化校历」，明确区分于公众号渠道。
        sources: [org ? `${org}·文化校历` : '文化校历'],
        confidence: 0.9,
        is_new: false,
        manual_edited: false,
        review_status: '',
        review_reason: '',
        tags: {
            kinds: ['官方'],
            categories: [category],
            disciplines: ['综合'],
        },
        departments,
        // 文化校历自带校区字段，直接作为校区标签（官方校区名，如「邯郸校区」）。
        campus: schoolName,
        // 校历每次打开都会重新拉取，不参与「上次打开后新增」判定。
        created_at: '',
    };
}

/** 把文化校历响应规范化为活动列表（供 api.ts 合并进统一列表）。 */
export function normalizeWhxlGroup(raw: unknown): ActivityGroup | null {
    const root = record(raw);
    if (!root || root.code !== 0) return null;
    const list = record(root.data)?.list;
    if (!Array.isArray(list)) return null;
    const events = list.map(normalizeWhxlEvent).filter((item): item is ActivityEvent => item !== null);
    if (!events.length) return null;
    // 标题仅作内部占位：合并时会并入统一列表，不会单独渲染成一个分组。
    return {title: config.mergedGroupTitle, events};
}

/**
 * 计算「今天起未来 N 天」的日期范围，按北京时间（UTC+8）对齐。
 * 用日期范围查询而非 recommend=1 推荐流：推荐流混入了大量早已截止的历史活动，
 * 会被插件的过期过滤吃掉，导致用户几乎看不到文化校历内容。
 */
function calendarDateRange(now: Date = new Date()): {beginTime: string; endTime: string} {
    const shanghaiToday = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
    const begin = new Date(`${shanghaiToday}T00:00:00Z`);
    const end = new Date(begin.getTime() + config.calendarWindowDays * 86_400_000);
    return {
        beginTime: `${shanghaiToday} 00:00:00`,
        endTime: `${end.toISOString().slice(0, 10)} 23:59:59`,
    };
}

/** 从宿主网络网关拉取文化校历活动。任何失败都返回 null，交由调用方降级。 */
export async function fetchWhxlGroup(client: DataClient): Promise<ActivityGroup | null> {
    const range = calendarDateRange();
    const query = new URLSearchParams({
        ...Object.fromEntries(new URLSearchParams(config.calendarQuery)),
        beginTime: range.beginTime,
        endTime: range.endTime,
    });
    const url = `${config.calendarUrl}?${query.toString()}`;
    try {
        const response = await client.net.fetch({
            url,
            method: 'GET',
            responseType: 'json',
            timeoutMs: 20_000,
        });
        if (!response.ok) return null;
        return normalizeWhxlGroup(response.body);
    } catch {
        return null;
    }
}

/**
 * 把文化校历活动并入公众号数据。
 *
 * - 不单独开分组：所有来源的活动合并进一个统一列表（同「旦旦活动簿」的单一信息流）。
 * - 按报名截止时间往后排：复用 core.ts 的 deadline 排序，和界面默认排序一致。
 * - 不动筛选：taxonomy 完全沿用主数据源（activities.json），不注入「官方/综合/沙龙/
 *   宣讲会」等新选项，顶部筛选栏保持不变；文化校历活动只是多了一批可筛选的数据。
 * - 去重按 article_key；文化校历失败（group 为空）时原样返回，不影响主数据。
 */
export function mergeWhxl(payload: ActivityPayload, group: ActivityGroup | null): ActivityPayload {
    if (!group || !group.events.length) return payload;
    const seen = new Set<string>();
    const events = [...payload.groups.flatMap(item => item.events), ...group.events]
        .filter(event => {
            if (seen.has(event.article_key)) return false;
            seen.add(event.article_key);
            return true;
        });
    const sorted = sortEvents(events, 'deadline');
    return {
        ...payload,
        // 单一列表：不再保留「未来 7 天开始 / 更远或长期」等分组切分。
        groups: [{title: config.mergedGroupTitle, events: sorted}],
        total: sorted.length,
        // taxonomy 原样透传（由 ...payload 继承），筛选选项不增不减。
    };
}
