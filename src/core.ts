/**
 * 与宿主无关的活动数据模型、校验、筛选、排序逻辑。
 * Desktop / Mobile / RhineLabUI 三个前端共用这一份实现，保证业务行为一致。
 */
import {KNOWN_CAMPUSES, normalizeAudience, type AccountAudience} from './profile';

export type Dimension = 'kinds' | 'categories' | 'disciplines' | 'campuses';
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
    /** 活动面向的 FduNav 官方院系全称；旧数据缺失时为空数组。 */
    departments: string[];
    /** 活动举办校区（官方校区名）；缺失为空串。用于校区标记与筛选，不参与推荐。 */
    campus: string;
    /** 活动入库（收集）时间，来自公开数据；用于「上次打开后新增」判定。 */
    created_at: string;
}

/** 公众号文章索引条目；与活动抽取无关，用于“所有公众号文章”浏览。 */
export interface ActivityArticle {
    article_key: string;
    title: string;
    url: string;
    account: string;
    published_at: string;
    is_activity: boolean;
}

export interface ActivityGroup {
    title: string;
    events: ActivityEvent[];
}

export interface Taxonomy {
    kinds: string[];
    categories: string[];
    disciplines: string[];
    campuses: string[];
}

export interface ActivityAccount {
    name: string;
    kind: string;
    audience: AccountAudience;
}

/** 管理端配置的提醒，随 activities.json 一起发布，插件和管理端显示同一批。 */
export interface AdminNotice {
    id: string;
    text: string;
    mode: 'once' | 'every';
    fingerprint: string;
}

export interface ActivityPayload {
    generated_at: string;
    new_count: number;
    total: number;
    taxonomy: Taxonomy;
    groups: ActivityGroup[];
    accounts: ActivityAccount[];
    /** 全部已抓取公众号文章索引；旧版数据缺失时为空数组。 */
    articles: ActivityArticle[];
    /** 管理端提醒；旧版数据缺失时为空数组。 */
    notices: AdminNotice[];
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

export type ArticleTimeWindow = 'all' | '7d' | '30d' | '90d';

export interface ArticleFilterState {
    q: string;
    account: string;
    timeWindow: ArticleTimeWindow;
    onlyActivity: boolean;
}

export const DIMENSIONS: readonly Dimension[] = ['kinds', 'categories', 'disciplines', 'campuses'];
export const DIMENSION_LABELS: Record<Dimension, string> = {
    kinds: '公众号类型',
    categories: '活动类型',
    disciplines: '学科',
    campuses: '校区',
};
/** 筛选栏与卡片上的校区短标记（内部仍使用「XX校区」官方全称匹配）。 */
export const CAMPUS_SHORT_LABELS: Record<string, string> = {
    '邯郸校区': '邯郸',
    '枫林校区': '枫林',
    '江湾校区': '江湾',
    '张江校区': '张江',
};
export const SORT_LABELS: Record<SortMode, string> = {
    recommended: '推荐优先',
    deadline: '最近截止',
    start: '最近开始',
    title: '按标题',
};
export const ARTICLE_TIME_WINDOWS: readonly ArticleTimeWindow[] = ['all', '7d', '30d', '90d'];
export const ARTICLE_TIME_WINDOW_LABELS: Record<ArticleTimeWindow, string> = {
    all: '全部时间',
    '7d': '最近7天',
    '30d': '最近30天',
    '90d': '最近90天',
};

function record(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : null;
}

function text(value: unknown, limit = 4000): string {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    return String(value).slice(0, limit).trim();
}

/** 只接受字符串（不接受数字/布尔），用于文章索引这类外来数据。 */
function strictText(value: unknown, limit = 4000): string {
    return typeof value === 'string' ? value.slice(0, limit).trim() : '';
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

/** 与 stringList 相同，但只接受字符串条目，忽略数字/布尔/对象。 */
function strictStringList(value: unknown, limit = 64): string[] {
    if (!Array.isArray(value)) return [];
    const out: string[] = [];
    for (const item of value.slice(0, limit)) {
        const value = strictText(item, 200);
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
        departments: strictStringList(item.departments),
        campus: text(item.campus, 40),
        created_at: text(item.created_at, 64),
    };
}

/** 规范化单篇文章；标题缺失/非字符串时丢弃，URL 仅保留安全 http(s) 地址。 */
export function normalizeArticle(raw: unknown): ActivityArticle | null {
    const item = record(raw);
    if (!item) return null;
    const title = strictText(item.title, 300);
    if (!title) return null;
    return {
        article_key: strictText(item.article_key, 300),
        title,
        url: safeHttpUrl(item.url) ?? '',
        account: strictText(item.account, 200),
        published_at: strictText(item.published_at, 64),
        is_activity: item.is_activity === true,
    };
}

export function normalizeArticles(raw: unknown): ActivityArticle[] {
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeArticle).filter((item): item is ActivityArticle => item !== null);
}

export function emptyArticleFilter(): ArticleFilterState {
    return {q: '', account: '', timeWindow: 'all', onlyActivity: false};
}

const ARTICLE_TIME_WINDOW_DAYS: Record<Exclude<ArticleTimeWindow, 'all'>, number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
};

function articleWithinWindow(article: ActivityArticle, timeWindow: ArticleTimeWindow, now: Date): boolean {
    if (timeWindow === 'all') return true;
    if (!article.published_at) return false;
    const published = new Date(article.published_at).getTime();
    if (Number.isNaN(published)) return false;
    return published >= now.getTime() - ARTICLE_TIME_WINDOW_DAYS[timeWindow] * 86_400_000;
}

/**
 * “所有公众号文章”的纯筛选逻辑：标题搜索、账号、发布时间窗口与只看已识别活动。
 * 保持原始顺序；无法解析发布时间的文章只在“全部时间”下显示。
 */
export function filterArticles(
    articles: readonly ActivityArticle[],
    filter: ArticleFilterState,
    now: Date = new Date(),
): ActivityArticle[] {
    const terms = filter.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return articles.filter(article => {
        if (filter.account && article.account !== filter.account) return false;
        if (filter.onlyActivity && !article.is_activity) return false;
        if (!articleWithinWindow(article, filter.timeWindow, now)) return false;
        if (terms.length) {
            const title = article.title.toLowerCase();
            if (!terms.every(term => title.includes(term))) return false;
        }
        return true;
    });
}

/** 文章索引中出现过的公众号，供账号下拉框使用。 */
export function listArticleAccounts(articles: readonly ActivityArticle[]): string[] {
    return unique(articles.map(article => article.account))
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

function normalizeNotices(raw: unknown): AdminNotice[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .map(record)
        .filter((item): item is Record<string, unknown> => item !== null)
        .map(item => ({
            id: text(item.id, 80),
            text: text(item.text, 2000),
            mode: item.mode === 'every' ? 'every' as const : 'once' as const,
            fingerprint: text(item.fingerprint, 80),
        }))
        .filter(item => item.text && item.fingerprint)
        .slice(0, 50);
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
        campuses: unique([
            ...Object.keys(CAMPUS_SHORT_LABELS),
            ...KNOWN_CAMPUSES,
            ...stringList(rawTaxonomy.campuses),
            ...events.map(event => event.campus),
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
        articles: normalizeArticles(root.articles),
        notices: normalizeNotices(root.notices),
    };
}

export function emptyBrowse(): BrowseState {
    return {
        q: '',
        selection: {kinds: {}, categories: {}, disciplines: {}, campuses: {}},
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

function dimensionMatches(
    values: readonly string[],
    selected: Record<string, TriState> | undefined,
): boolean {
    const include: string[] = [];
    const exclude: string[] = [];
    for (const [key, mode] of Object.entries(selected ?? {})) {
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
        event.registration_method, event.fee, event.campus,
        ...event.sources, ...event.tags.kinds, ...event.departments,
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
    if (!dimensionMatches(event.campus ? [event.campus] : [], browse.selection.campuses)) return false;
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

/**
 * 把「今日新增」重算为「自用户上次打开以后收集到的活动」。
 *
 * 依据公开数据的 created_at（入库/收集时间，不是文章发布时间）；
 * 首次打开没有历史基线时由调用方传入当前时间，避免把历史活动全标成新。
 * 旧缓存没有 created_at 时保留原 is_new，兼容性更好。
 */
export function applyNewSince(payload: ActivityPayload, sinceIso: string): ActivityPayload {
    const since = Date.parse(sinceIso);
    if (Number.isNaN(since)) return payload;
    let changed = false;
    const groups = payload.groups.map(group => ({
        ...group,
        events: group.events.map(event => {
            const created = Date.parse(event.created_at);
            const next = Number.isNaN(created) ? event.is_new : created > since;
            if (next === event.is_new) return event;
            changed = true;
            return {...event, is_new: next};
        }),
    }));
    if (!changed) return payload;
    const newCount = groups.reduce(
        (sum, group) => sum + group.events.filter(event => event.is_new).length, 0,
    );
    return {...payload, groups, new_count: newCount};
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
