/**
 * 与宿主无关的活动数据模型、校验、筛选、排序逻辑。
 * Desktop / Mobile / RhineLabUI 三个前端共用这一份实现，保证业务行为一致。
 */
import {normalizeAudience, type AccountAudience} from './profile';

export type Dimension = 'kinds' | 'categories' | 'disciplines';
export type TriState = 0 | 1 | 2;
export type SortMode = 'deadline' | 'start' | 'title' | 'recommended';

export interface ActivityTags {
    kinds: string[];
    categories: string[];
    disciplines: string[];
}

export interface ActivityEvent {
    article_key: string;
    title: string;
    url: string;
    category: string;
    discipline: string;
    start_text: string;
    start_at: string | null;
    end_at: string | null;
    deadline_text: string;
    deadline: string | null;
    location: string;
    registration_url: string;
    registration_method: string;
    fee: string;
    summary: string;
    sources: string[];
    confidence: number;
    is_new: boolean;
    manual_edited: boolean;
    review_status: string;
    review_reason: string;
    tags: ActivityTags;
}

export interface ActivityGroup {
    title: string;
    events: ActivityEvent[];
}

export interface Taxonomy {
    kinds: string[];
    categories: string[];
    disciplines: string[];
}

export interface ActivityAccount {
    name: string;
    kind: string;
    audience: AccountAudience;
}

export interface ActivityPayload {
    generated_at: string;
    new_count: number;
    total: number;
    taxonomy: Taxonomy;
    groups: ActivityGroup[];
    accounts: ActivityAccount[];
}

export interface BrowseState {
    q: string;
    selection: Record<Dimension, Record<string, TriState>>;
    source: string;
    onlyNew: boolean;
    favoritesOnly: boolean;
    recommendedOnly: boolean;
    sort: SortMode;
}

/** 推荐状态的最小结构；recommend.ts 在此基础上提供分数与原因。 */
export interface RecommendationInfo {
    recommended: boolean;
    score: number;
    reasons: string[];
}

export type RecommendationMap = ReadonlyMap<ActivityEvent, RecommendationInfo>;

export interface FilterResult {
    groups: ActivityGroup[];
    matched: number;
    recommended: number;
}

export const DIMENSIONS: readonly Dimension[] = ['kinds', 'categories', 'disciplines'];
export const DIMENSION_LABELS: Record<Dimension, string> = {
    kinds: '公众号类型',
    categories: '活动类型',
    disciplines: '学科',
};
export const SORT_LABELS: Record<SortMode, string> = {
    recommended: '推荐优先',
    deadline: '最近截止',
    start: '最近开始',
    title: '按标题',
};

function record(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : null;
}

function text(value: unknown, limit = 4000): string {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    return String(value).slice(0, limit).trim();
}

function stringList(value: unknown, limit = 64): string[] {
    if (!Array.isArray(value)) return [];
    const out: string[] = [];
    for (const item of value.slice(0, limit)) {
        const value = text(item, 200);
        if (value && !out.includes(value)) out.push(value);
    }
    return out;
}

function unique(values: readonly string[]): string[] {
    return [...new Set(values.filter(Boolean))];
}

/** 只允许 http(s) 且不带账号密码的地址；拒绝 javascript:、data: 等。 */
export function safeHttpUrl(value: unknown): string | null {
    const raw = text(value, 2048);
    if (!raw) return null;
    try {
        const url = new URL(raw);
        if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
            return null;
        }
        return url.href;
    } catch {
        return null;
    }
}

function dateOnly(value: unknown): string | null {
    const raw = text(value, 64);
    const match = raw.match(/^\d{4}-\d{2}-\d{2}/);
    return match ? match[0] : null;
}

/**
 * 数据质量徽标：AI 审核完成时以审核状态为准；未审核的旧数据退回抽取置信度。
 * `approved` 不显示标记；`needs_review` 必须显示“待审核”。
 */
export function reviewBadgeText(event: ActivityEvent): string {
    if (event.review_status === 'needs_review') return '待审核'
    if (event.review_status === 'approved' || event.review_status === 'rejected') return ''
    if (!event.manual_edited && event.confidence < 0.6) return '待核对'
    return ''
}

export function normalizeEvent(raw: unknown): ActivityEvent | null {
    const item = record(raw);
    if (!item) return null;
    const title = text(item.title, 300);
    const key = text(item.article_key, 300);
    if (!title) return null;
    const rawTags = record(item.tags) ?? {};
    return {
        article_key: key || title,
        title,
        url: safeHttpUrl(item.url) ?? '',
        category: text(item.category, 40),
        discipline: text(item.discipline, 40),
        start_text: text(item.start_text, 200),
        start_at: text(item.start_at, 64) || null,
        end_at: text(item.end_at, 64) || null,
        deadline_text: text(item.deadline_text, 200),
        deadline: dateOnly(item.deadline),
        location: text(item.location, 300),
        registration_url: safeHttpUrl(item.registration_url) ?? '',
        registration_method: text(item.registration_method, 500),
        fee: text(item.fee, 120),
        summary: text(item.summary, 1000),
        sources: stringList(item.sources),
        confidence: typeof item.confidence === 'number' && Number.isFinite(item.confidence)
            ? item.confidence : 0,
        is_new: item.is_new === true,
        manual_edited: item.manual_edited === true,
        review_status: text(item.review_status, 40),
        review_reason: text(item.review_reason, 500),
        tags: {
            kinds: stringList(rawTags.kinds),
            categories: stringList(rawTags.categories),
            disciplines: stringList(rawTags.disciplines),
        },
    };
}

/**
 * 把静态 activities.json 规范化为安全、稳定的结构。
 * 兼容顶层 groups[].events[] 和旧版 events[] 两种形状；无效条目会被丢弃。
 */
export function normalizePayload(raw: unknown): ActivityPayload {
    const root = record(raw) ?? {};
    const rawGroups = Array.isArray(root.groups) ? root.groups : [];
    const groups: ActivityGroup[] = [];
    const events: ActivityEvent[] = [];
    for (const rawGroup of rawGroups) {
        const group = record(rawGroup);
        if (!group) continue;
        const list = Array.isArray(group.events) ? group.events : [];
        const items = list.map(normalizeEvent).filter((item): item is ActivityEvent => item !== null);
        if (!items.length) continue;
        groups.push({title: text(group.title, 120) || '活动', events: items});
        events.push(...items);
    }
    if (!groups.length && Array.isArray(root.events)) {
        const items = root.events.map(normalizeEvent)
            .filter((item): item is ActivityEvent => item !== null);
        if (items.length) groups.push({title: '全部活动', events: items});
        events.push(...items);
    }

    const rawTaxonomy = record(root.taxonomy) ?? {};
    const taxonomy: Taxonomy = {
        kinds: unique([
            ...stringList(rawTaxonomy.kinds),
            ...events.flatMap(event => event.tags.kinds),
        ]),
        categories: unique([
            ...stringList(rawTaxonomy.categories),
            ...events.map(event => event.category),
        ]),
        disciplines: unique([
            ...stringList(rawTaxonomy.disciplines),
            ...events.map(event => event.discipline),
        ]),
    };
    const accounts: ActivityAccount[] = (Array.isArray(root.accounts) ? root.accounts : [])
        .map(record)
        .filter((item): item is Record<string, unknown> => item !== null)
        .map(item => ({
            name: text(item.name, 200),
            kind: text(item.kind, 40),
            audience: normalizeAudience(item.audience),
        }))
        .filter(item => item.name);

    return {
        generated_at: text(root.generated_at, 64),
        new_count: events.filter(event => event.is_new).length,
        total: events.length,
        taxonomy,
        groups,
        accounts,
    };
}

export function emptyBrowse(): BrowseState {
    return {
        q: '',
        selection: {kinds: {}, categories: {}, disciplines: {}},
        source: '',
        onlyNew: false,
        favoritesOnly: false,
        recommendedOnly: false,
        sort: 'deadline',
    };
}

/** 读取旧版本地存储时做容错，避免脏数据让界面崩溃。 */
export function normalizeBrowse(raw: unknown): BrowseState {
    const input = record(raw) ?? {};
    const base = emptyBrowse();
    const selectionRaw = record(input.selection) ?? {};
    for (const dimension of DIMENSIONS) {
        const values = record(selectionRaw[dimension]) ?? {};
        for (const [key, rawValue] of Object.entries(values)) {
            if (rawValue === 1 || rawValue === 2) base.selection[dimension][key] = rawValue;
        }
    }
    base.q = text(input.q, 200);
    base.source = text(input.source, 200);
    base.onlyNew = input.onlyNew === true;
    base.favoritesOnly = input.favoritesOnly === true;
    base.recommendedOnly = input.recommendedOnly === true;
    base.sort = input.sort === 'start' || input.sort === 'title'
        || input.sort === 'deadline' || input.sort === 'recommended'
        ? input.sort : 'deadline';
    return base;
}

/**
 * 首次使用（本地没有任何已保存偏好）且档案可用时，默认把推荐排序放在第一位；
 * 已有保存偏好、或档案不可用时，使用普通的最近截止排序。
 */
export function firstUseSort(hasSavedPreferences: boolean, profileUsable: boolean): SortMode {
    return !hasSavedPreferences && profileUsable ? 'recommended' : 'deadline';
}

export function normalizeTriState(value: unknown): TriState {
    return value === 1 || value === 2 ? value : 0;
}

function dimensionMatches(values: readonly string[], selected: Record<string, TriState>): boolean {
    const include: string[] = [];
    const exclude: string[] = [];
    for (const [key, mode] of Object.entries(selected)) {
        if (mode === 1) include.push(key);
        else if (mode === 2) exclude.push(key);
    }
    if (include.length && !include.some(value => values.includes(value))) return false;
    if (exclude.some(value => values.includes(value))) return false;
    return true;
}

function eventHaystack(event: ActivityEvent): string {
    return [
        event.title, event.summary, event.location, event.category, event.discipline,
        event.registration_method, event.fee, ...event.sources, ...event.tags.kinds,
    ].join(' ').toLowerCase();
}

function eventMatches(event: ActivityEvent, browse: BrowseState, favorites: ReadonlySet<string>): boolean {
    if (browse.favoritesOnly && !favorites.has(event.article_key)) return false;
    if (browse.onlyNew && !event.is_new) return false;
    if (browse.source && !event.sources.includes(browse.source)) return false;
    const terms = browse.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length) {
        const haystack = eventHaystack(event);
        if (!terms.every(term => haystack.includes(term))) return false;
    }
    if (!dimensionMatches(event.tags.kinds, browse.selection.kinds)) return false;
    if (!dimensionMatches(event.category ? [event.category] : [], browse.selection.categories)) return false;
    if (!dimensionMatches(event.discipline ? [event.discipline] : [], browse.selection.disciplines)) return false;
    return true;
}

function compareOptional(a: string | null, b: string | null): number {
    if (a === b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    return a.localeCompare(b);
}

function compareDeadline(a: ActivityEvent, b: ActivityEvent): number {
    return compareOptional(a.deadline, b.deadline)
        || compareOptional(a.start_at, b.start_at)
        || a.title.localeCompare(b.title, 'zh-Hans-CN');
}

/**
 * 排序。recommended 模式按推荐分数从高到低；没有可用推荐（例如无档案）时回退到最近截止。
 * 非推荐事件不会被删除，只会在推荐排序中排到后面。
 */
export function sortEvents(
    events: ActivityEvent[],
    mode: SortMode,
    recommendations?: RecommendationMap,
): ActivityEvent[] {
    if (mode === 'recommended' && recommendations && recommendations.size) {
        return events.slice().sort((a, b) => {
            const scoreA = recommendations.get(a)?.score ?? 0;
            const scoreB = recommendations.get(b)?.score ?? 0;
            return scoreB - scoreA || compareDeadline(a, b);
        });
    }
    return events.slice().sort((a, b) => {
        if (mode === 'title') return a.title.localeCompare(b.title, 'zh-Hans-CN');
        if (mode === 'start') {
            return compareOptional(a.start_at, b.start_at) || compareOptional(a.deadline, b.deadline);
        }
        return compareDeadline(a, b);
    });
}

function shanghaiDate(now: Date): string {
    // 与抓取项目一致：固定 Asia/Shanghai（UTC+8）判断日期，不依赖浏览器本地时区。
    return new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * 与 main.py 的 is_expired 对齐：有报名截止时间时以截止时间为准；否则才看结束/开始时间。
 * 静态快照可能过期，即使线上 JSON 未及时刷新，也不应把已截止活动当成“可报名”。
 */
export function isActivityExpired(event: ActivityEvent, now: Date = new Date()): boolean {
    const today = shanghaiDate(now);
    if (event.deadline && event.deadline < today) return true;
    if (event.end_at) {
        const end = new Date(event.end_at);
        if (!Number.isNaN(end.getTime()) && end.getTime() < now.getTime()) return true;
    }
    if (event.start_at && event.start_at.slice(0, 10) < today && !event.deadline && !event.end_at) return true;
    return false;
}

export interface ActiveTotals {
    total: number;
    newCount: number;
    groups: ActivityGroup[];
}

/** 只统计未过期的活动，用于总览数字与“共 N 个”。 */
export function activeTotals(payload: ActivityPayload, now: Date = new Date()): ActiveTotals {
    const groups: ActivityGroup[] = [];
    let total = 0;
    let newCount = 0;
    for (const group of payload.groups) {
        const events = group.events.filter(event => !isActivityExpired(event, now));
        if (!events.length) continue;
        groups.push({title: group.title, events});
        total += events.length;
        newCount += events.filter(event => event.is_new).length;
    }
    return {total, newCount, groups};
}

export function filterActivities(
    payload: ActivityPayload,
    browse: BrowseState,
    favorites: ReadonlySet<string>,
    now: Date = new Date(),
    recommendations?: RecommendationMap,
): FilterResult {
    // 空推荐表（例如无可用档案）一律视为“没有推荐”，自动回退普通浏览，避免误隐藏全部活动。
    const activeRecommendations = recommendations && recommendations.size > 0 ? recommendations : undefined;
    const groups: ActivityGroup[] = [];
    let matched = 0;
    let recommended = 0;
    for (const group of payload.groups) {
        const events = group.events.filter(event => {
            if (isActivityExpired(event, now)) return false;
            if (browse.recommendedOnly && activeRecommendations
                && activeRecommendations.get(event)?.recommended !== true) return false;
            return eventMatches(event, browse, favorites);
        });
        if (activeRecommendations) {
            recommended += events.filter(event => activeRecommendations.get(event)?.recommended === true).length;
        }
        const sorted = sortEvents(events, browse.sort, activeRecommendations);
        if (!sorted.length) continue;
        groups.push({title: group.title, events: sorted});
        matched += sorted.length;
    }
    return {groups, matched, recommended};
}

export function listSources(payload: ActivityPayload): string[] {
    return unique(payload.groups.flatMap(group => group.events.flatMap(event => event.sources)))
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

export function activeFilterCount(browse: BrowseState): number {
    let count = 0;
    if (browse.q.trim()) count++;
    if (browse.source) count++;
    if (browse.onlyNew) count++;
    if (browse.favoritesOnly) count++;
    if (browse.recommendedOnly) count++;
    for (const dimension of DIMENSIONS) {
        count += Object.values(browse.selection[dimension])
            .filter(mode => mode === 1 || mode === 2).length;
    }
    return count;
}

export function formatDateTime(value: string | null | undefined): string {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString('zh-Hans-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false,
    });
}

export function isStale(generatedAt: string, now = Date.now(), hours = 48): boolean {
    if (!generatedAt) return false;
    const time = new Date(generatedAt).getTime();
    if (Number.isNaN(time)) return false;
    return now - time > hours * 3_600_000;
}
