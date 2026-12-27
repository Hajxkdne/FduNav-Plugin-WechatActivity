import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import type {PluginClient} from '@host/plugin-sdk'
import {copyText, loadActivities, type LoadOutcome} from './api'
import {writeDailyReport} from './daily-report'
import {NoticeBanners} from './notices'
import {
    ARTICLE_TIME_WINDOW_LABELS,
    ARTICLE_TIME_WINDOWS,
    CAMPUS_SHORT_LABELS,
    DIMENSIONS,
    DIMENSION_LABELS,
    SORT_LABELS,
    activeFilterCount,
    applyNewSince,
    activeTotals,
    emptyArticleFilter,
    emptyBrowse,
    filterActivities,
    filterArticles,
    firstUseSort,
    formatDateTime,
    isStale,
    listArticleAccounts,
    listSources,
    normalizeBrowse,
    normalizeTriState,
    safeHttpUrl,
    type ActivityArticle,
    type ActivityEvent,
    type ArticleFilterState,
    type BrowseState,
    type Dimension,
    type SortMode,
    type TriState,
} from './core'
import {
    emptyProfile,
    isUsableProfile,
    normalizeProfile,
    profileSummary,
    type UserProfile,
} from './profile'
import {
    buildRecommendationMap,
    type EventRecommendation,
} from './recommend'
import {detectHost, type HostKind} from './host'
import config from './config.json'
import './styles.css'

type Theme = 'auto' | 'light' | 'dark' | 'rhine'
type Setter<T> = (value: T | ((previous: T) => T)) => void

const THEME_LABELS: Record<Theme, string> = {
    auto: '自动',
    light: '浅色',
    dark: '深色',
    rhine: 'RhineLab 纸张',
}

function normalizeTheme(value: unknown): Theme {
    return value === 'light' || value === 'dark' || value === 'rhine' || value === 'auto' ? value : 'auto'
}

function normalizeStringSet(value: unknown): Set<string> {
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
}

function toggleValue(setter: Setter<Set<string>>, key: string) {
    setter(previous => {
        const next = new Set(previous)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
    })
}

function badgesFor(event: ActivityEvent): string[] {
    const badges: string[] = []
    const seen = new Set<string>()
    const push = (value: string) => {
        if (!value || seen.has(value)) return
        seen.add(value)
        badges.push(value)
    }
    if (event.category) push(event.category)
    if (event.discipline) push(event.discipline)
    if (event.campus) push(CAMPUS_SHORT_LABELS[event.campus] ?? event.campus)
    for (const kind of event.tags.kinds) push(kind)
    for (const department of event.departments) push(department)
    if (event.is_new) push('新')
    return badges
}

/**
 * 活动的关键信息行。
 * 卡片只显示核心三项（时间/报名截止/地点）；费用与报名方式折叠进详情弹层。
 */
function eventMeta(event: ActivityEvent, detailed = false): [string, string][] {
    const start = event.start_text || formatDateTime(event.start_at)
    const deadline = event.deadline_text || event.deadline || ''
    const rows: [string, string][] = [
        ['时间', start],
        ['报名截止', deadline],
        ['地点', event.location],
    ]
    if (detailed) {
        rows.push(['费用', event.fee], ['报名方式', event.registration_method])
    }
    return rows.filter((item): item is [string, string] => !!item[1])
}

function ArticleBrowser(props: {
    articles: ActivityArticle[]
    filter: ArticleFilterState
    onFilterChange: (filter: ArticleFilterState) => void
    onOpen: (url: string) => void
    onClose: () => void
}) {
    const {articles, filter} = props
    const accounts = useMemo(() => listArticleAccounts(articles), [articles])
    const filtered = useMemo(() => filterArticles(articles, filter), [articles, filter])
    const hasFilters = Boolean(filter.q.trim() || filter.account
        || filter.timeWindow !== 'all' || filter.onlyActivity)
    const clearFilters = () => props.onFilterChange(emptyArticleFilter())

    return <div
        className="modal-backdrop"
        role="presentation"
        onMouseDown={event => {
            if (event.target === event.currentTarget) props.onClose()
        }}
    >
        <div
            className="modal article-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="article-browser-title"
        >
            <div className="modal-head">
                <h2 id="article-browser-title">所有公众号文章</h2>
                <button type="button" className="button" onClick={props.onClose}>关闭</button>
            </div>
            {articles.length === 0
                ? <div className="state article-empty">
                    <p>当前数据没有包含公众号文章索引。</p>
                    <p className="article-empty-hint">旧版数据源可能尚未提供该字段；活动列表不受影响。</p>
                </div>
                : <>
                    <div className="article-filters">
                        <input
                            type="search"
                            className="search-input"
                            value={filter.q}
                            autoFocus
                            onChange={event => {
                                const q = event.target.value
                                props.onFilterChange({...filter, q})
                            }}
                            placeholder="搜索文章标题…"
                            aria-label="搜索文章标题"
                        />
                        <label className="select-label">
                            <span>公众号</span>
                            <select
                                value={filter.account}
                                onChange={event => {
                                    const account = event.target.value
                                    props.onFilterChange({...filter, account})
                                }}
                                aria-label="按公众号筛选"
                            >
                                <option value="">全部公众号</option>
                                {accounts.map(account =>
                                    <option key={account} value={account}>{account}</option>)}
                            </select>
                        </label>
                        <label className="select-label">
                            <span>发布时间</span>
                            <select
                                value={filter.timeWindow}
                                onChange={event => {
                                    const timeWindow = event.target.value as ArticleFilterState['timeWindow']
                                    props.onFilterChange({...filter, timeWindow})
                                }}
                                aria-label="按发布时间筛选"
                            >
                                {ARTICLE_TIME_WINDOWS.map(window =>
                                    <option key={window} value={window}>
                                        {ARTICLE_TIME_WINDOW_LABELS[window]}
                                    </option>)}
                            </select>
                        </label>
                        <label className="checkbox-label">
                            <input
                                type="checkbox"
                                checked={filter.onlyActivity}
                                onChange={event => {
                                    const onlyActivity = event.target.checked
                                    props.onFilterChange({...filter, onlyActivity})
                                }}
                            /> 只看已识别活动
                        </label>
                        {hasFilters &&
                            <button type="button" className="text-button" onClick={clearFilters}>清空筛选</button>}
                    </div>
                    <div className="article-count" role="status">
                        显示 {filtered.length} / 共 {articles.length} 篇文章
                    </div>
                    {filtered.length === 0
                        ? <div className="state">
                            <p>没有符合条件的文章，试试放宽筛选条件。</p>
                            {hasFilters &&
                                <button type="button" className="button" onClick={clearFilters}>清空筛选</button>}
                        </div>
                        : <ul className="article-list">
                            {filtered.map((article, index) => {
                                const published = formatDateTime(article.published_at)
                                return <li className="article-row" key={`${article.article_key}:${index}`}>
                                    {article.url
                                        ? <button
                                            type="button"
                                            className="article-title"
                                            title="打开原文"
                                            onClick={() => props.onOpen(article.url)}
                                        >{article.title}</button>
                                        : <span className="article-title">{article.title}</span>}
                                    <div className="article-meta">
                                        {article.account && <span>{article.account}</span>}
                                        {published && <span>{published}</span>}
                                        {!article.account && !published && <span>账号与发布时间未知</span>}
                                        {article.is_activity && <span className="badge badge-new">活动</span>}
                                    </div>
                                </li>
                            })}
                        </ul>}
                </>}
        </div>
    </div>
}

function ChipGroup(props: {
    dimension: Dimension
    values: string[]
    selected: Record<string, TriState>
    onCycle: (value: string) => void
}) {
    if (!props.values.length) return null
    return <div className="chip-group">
        <div className="chip-group-label">{DIMENSION_LABELS[props.dimension]}</div>
        <div className="chips">
            {props.values.map(value => {
                const mode = normalizeTriState(props.selected[value])
                const stateClass = mode === 1 ? 'chip-include' : mode === 2 ? 'chip-exclude' : ''
                return <button
                    type="button"
                    key={value}
                    className={`chip ${stateClass}`}
                    aria-pressed={mode !== 0}
                    title="点击切换：不限 → 只看 → 屏蔽"
                    onClick={() => props.onCycle(value)}
                >{mode === 1 ? '✓ ' : mode === 2 ? '✕ ' : ''}{props.dimension === 'campuses'
                    ? (CAMPUS_SHORT_LABELS[value] ?? value) : value}</button>
            })}
        </div>
    </div>
}

function EventCard(props: {
    event: ActivityEvent
    recommendation: EventRecommendation | null
    favorite: boolean
    read: boolean
    onOpenDetail: () => void
    onToggleFavorite: () => void
    onToggleRead: () => void
}) {
    const {event} = props
    const badges = badgesFor(event)
    const meta = eventMeta(event)

    return <article className={`event-card ${props.read ? 'is-read' : ''}`}>
        <div className="event-head">
            <button
                type="button"
                className={`star-button ${props.favorite ? 'is-favorite' : ''}`}
                aria-label={props.favorite ? '取消收藏' : '收藏活动'}
                aria-pressed={props.favorite}
                title={props.favorite ? '取消收藏' : '收藏'}
                onClick={props.onToggleFavorite}
            >{props.favorite ? '★' : '☆'}</button>
            <div className="event-title-wrap">
                <button type="button" className="event-title" title="查看详情" onClick={props.onOpenDetail}>{event.title}</button>
                <div className="badges">
                    {props.recommendation?.recommended && <span
                        className="badge badge-recommend"
                        title={props.recommendation.reasons.length
                            ? `推荐依据：${props.recommendation.reasons.join('；')}`
                            : '与本机消息偏好匹配'}
                    >推荐</span>}
                    {badges.map((badge, index) => <span
                        className={`badge ${badge === '新' ? 'badge-new' : ''}`}
                        key={`${badge}-${index}`}
                    >{badge}</span>)}
                    {props.read && <span className="badge badge-read">已读</span>}
                </div>
            </div>
        </div>

        {meta.length > 0 && <dl className="event-meta">
            {meta.map(([label, value]) => <div className="meta-row" key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
            </div>)}
        </dl>}

        <div className="event-foot">
            <span className="sources">来源：{event.sources.join('、') || '—'}</span>
            <div className="event-actions">
                <button type="button" className="text-button" onClick={props.onOpenDetail}>详情</button>
                <button type="button" className="text-button" onClick={props.onToggleRead}>{props.read ? '标为未读' : '标为已读'}</button>
            </div>
        </div>
    </article>
}

/** 活动详情弹层：简介只在点进详情后显示。 */
function EventDetail(props: {
    event: ActivityEvent
    recommendation: EventRecommendation | null
    favorite: boolean
    onOpen: (url: string) => void
    onToggleFavorite: () => void
    onClose: () => void
}) {
    const {event} = props
    const badges = badgesFor(event)
    const meta = eventMeta(event, true)

    return <div
        className="modal-backdrop"
        role="presentation"
        onMouseDown={event => {
            if (event.target === event.currentTarget) props.onClose()
        }}
    >
        <div
            className="modal event-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="event-detail-title"
        >
            <div className="modal-head">
                <h2 id="event-detail-title">活动详情</h2>
                <button type="button" className="button" onClick={props.onClose}>关闭</button>
            </div>
            <div className="event-detail-body">
                <div className="event-detail-heading">
                    <button
                        type="button"
                        className={`star-button ${props.favorite ? 'is-favorite' : ''}`}
                        aria-label={props.favorite ? '取消收藏' : '收藏活动'}
                        aria-pressed={props.favorite}
                        onClick={props.onToggleFavorite}
                    >{props.favorite ? '★' : '☆'}</button>
                    <div className="event-title-wrap">
                        <h3 className="event-detail-title">{event.title}</h3>
                        {(badges.length > 0 || props.recommendation?.recommended) && <div className="badges">
                            {props.recommendation?.recommended && <span className="badge badge-recommend">推荐</span>}
                            {badges.map((badge, index) => <span
                                className={`badge ${badge === '新' ? 'badge-new' : ''}`}
                                key={`${badge}-${index}`}
                            >{badge}</span>)}
                        </div>}
                    </div>
                </div>

                {meta.length > 0 && <dl className="event-meta event-detail-meta">
                    {meta.map(([label, value]) => <div className="meta-row" key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                    </div>)}
                </dl>}

                <div className="event-detail-section">
                    <h4>简介</h4>
                    {event.summary
                        ? <p className="event-summary">{event.summary}</p>
                        : <p className="event-detail-empty">该活动暂无简介。</p>}
                </div>

                <p className="event-detail-sources">来源：{event.sources.join('、') || '—'}</p>
            </div>
            <div className="event-detail-footer">
                {event.url && <button type="button" className="button" onClick={() => props.onOpen(event.url)}>打开原文</button>}
                {event.registration_url &&
                    <button type="button" className="button" onClick={() => props.onOpen(event.registration_url)}>报名链接</button>}
                <button type="button" className="button" onClick={props.onClose}>关闭</button>
            </div>
        </div>
    </div>
}

export function App({client}: {client: PluginClient}) {
    const [theme, setTheme] = useState<Theme>('auto')
    const [browse, setBrowse] = useState<BrowseState>(emptyBrowse)
    const [favorites, setFavorites] = useState<Set<string>>(new Set)
    const [read, setRead] = useState<Set<string>>(new Set)
    const [prefsLoaded, setPrefsLoaded] = useState(false)
    const [outcome, setOutcome] = useState<LoadOutcome | null>(null)
    const [loading, setLoading] = useState(true)
    const [refreshing, setRefreshing] = useState(false)
    const [filtersOpen, setFiltersOpen] = useState(() => window.innerWidth >= 900)
    const [toast, setToast] = useState('')
    const [articlesOpen, setArticlesOpen] = useState(false)
    const [detailEvent, setDetailEvent] = useState<ActivityEvent | null>(null)
    const [dailyHintDismissed, setDailyHintDismissed] = useState(false)
    const [articleFilter, setArticleFilter] = useState<ArticleFilterState>(emptyArticleFilter)
    const [host, setHost] = useState<HostKind>('desktop')
    // 消息偏好只保存在 React 内存中；绝不写入 storage，也不随网络请求发出。
    const [profile, setProfile] = useState<UserProfile>(emptyProfile)
    const [profileStatus, setProfileStatus] = useState<'loading' | 'ready' | 'error'>('loading')
    const [profileError, setProfileError] = useState('')
    const toastTimer = useRef<number | undefined>(undefined)
    const profileRequestId = useRef(0)
    const hasSavedPreferences = useRef(false)
    const sortTouched = useRef(false)
    const defaultSortApplied = useRef(false)
    const lastOpenAtRef = useRef<string | null>(null)
    const lastOpenInitRef = useRef<Promise<string> | null>(null)

    const notify = useCallback((message: string) => {
        setToast(message)
        window.clearTimeout(toastTimer.current)
        toastTimer.current = window.setTimeout(() => setToast(''), 3600)
    }, [])

    useEffect(() => () => window.clearTimeout(toastTimer.current), [])

    // 文章浏览弹层打开时：Esc 关闭并锁住背景滚动。
    useEffect(() => {
        if (!articlesOpen) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setArticlesOpen(false)
        }
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        document.addEventListener('keydown', onKeyDown)
        return () => {
            document.removeEventListener('keydown', onKeyDown)
            document.body.style.overflow = previousOverflow
        }
    }, [articlesOpen])

    // 活动详情弹层打开时：Esc 关闭并锁住背景滚动。
    useEffect(() => {
        if (!detailEvent) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setDetailEvent(null)
        }
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        document.addEventListener('keydown', onKeyDown)
        return () => {
            document.removeEventListener('keydown', onKeyDown)
            document.body.style.overflow = previousOverflow
        }
    }, [detailEvent])

    // 宿主有 8 秒启动超时：先把连接标记为就绪，再慢慢拉取/渲染数据。
    useEffect(() => {
        client.ready()
    }, [client])

    const usableProfile = isUsableProfile(profile)

    const loadProfile = useCallback(async (showLoading = false) => {
        const requestId = ++profileRequestId.current
        if (showLoading) setProfileStatus('loading')
        try {
            const result = await client.call('messagePreferences.get')
            if (requestId !== profileRequestId.current) return
            if (result?.ok) {
                setProfile(normalizeProfile(result.data))
                setProfileError('')
                setProfileStatus('ready')
            } else {
                setProfile(emptyProfile())
                setProfileError(result?.error || '宿主未返回消息偏好')
                setProfileStatus('error')
            }
        } catch (error) {
            if (requestId !== profileRequestId.current) return
            setProfile(emptyProfile())
            setProfileError(error instanceof Error ? error.message : String(error))
            setProfileStatus('error')
        }
    }, [client])

    // 先读取一次档案；随后通过 onChanged（若宿主支持）和焦点/可见性重新读取保持更新。
    useEffect(() => {
        void loadProfile()
    }, [loadProfile])

    useEffect(() => {
        let disposed = false
        let unsubscribe: (() => void) | undefined
        void (async () => {
            try {
                const off = await client.on('messagePreferences.onChanged', next => {
                    if (disposed) return
                    profileRequestId.current++
                    setProfile(normalizeProfile(next))
                    setProfileError('')
                    setProfileStatus('ready')
                })
                if (disposed) off()
                else unsubscribe = off
            } catch {
                // 宿主未实现 onChanged 或权限不可用时，由焦点/可见性重新读取兜底。
            }
        })()
        return () => {
            disposed = true
            unsubscribe?.()
        }
    }, [client])

    useEffect(() => {
        const refreshOnFocus = () => {
            if (document.visibilityState === 'visible') void loadProfile()
        }
        window.addEventListener('focus', refreshOnFocus)
        document.addEventListener('visibilitychange', refreshOnFocus)
        return () => {
            window.removeEventListener('focus', refreshOnFocus)
            document.removeEventListener('visibilitychange', refreshOnFocus)
        }
    }, [loadProfile])

    useEffect(() => {
        let cancelled = false
        void detectHost(client).then(value => {
            if (!cancelled) setHost(value)
        })
        return () => {
            cancelled = true
        }
    }, [client])

    useEffect(() => {
        document.documentElement.dataset.host = host
    }, [host])

    useEffect(() => {
        let cancelled = false
        void (async () => {
            try {
                const raw = await client.storage.get<unknown>(config.prefsKey)
                if (!cancelled && raw && typeof raw === 'object' && !Array.isArray(raw)) {
                    hasSavedPreferences.current = true
                    const saved = raw as Record<string, unknown>
                    const savedBrowse = normalizeBrowse(saved.browse)
                    setTheme(normalizeTheme(saved.theme))
                    // 若用户在偏好读取完成前就手动改了排序，保留这次显式选择。
                    setBrowse(previous => sortTouched.current
                        ? {...savedBrowse, sort: previous.sort}
                        : savedBrowse)
                    setFavorites(normalizeStringSet(saved.favorites))
                    setRead(normalizeStringSet(saved.read))
                    setDailyHintDismissed(saved.dailyHintDismissed === true)
                }
            } catch {
                // 本地存储不可用/格式旧：使用默认值即可
            } finally {
                if (!cancelled) setPrefsLoaded(true)
            }
        })()
        return () => {
            cancelled = true
        }
    }, [client])

    // 仅“首次使用 + 档案可用”时把默认排序切到推荐优先；已有保存偏好或用户手动改过排序则绝不覆盖。
    useEffect(() => {
        if (!prefsLoaded || sortTouched.current || defaultSortApplied.current) return
        if (firstUseSort(hasSavedPreferences.current, usableProfile) !== 'recommended') return
        defaultSortApplied.current = true
        setBrowse(previous => previous.sort === 'deadline' ? {...previous, sort: 'recommended'} : previous)
    }, [prefsLoaded, usableProfile])

    useEffect(() => {
        if (!prefsLoaded) return
        const timer = window.setTimeout(() => {
            void client.storage.set(config.prefsKey, {
                theme,
                browse,
                favorites: [...favorites],
                read: [...read],
                dailyHintDismissed,
            }).catch(() => undefined)
        }, 250)
        return () => window.clearTimeout(timer)
    }, [prefsLoaded, theme, browse, favorites, read, dailyHintDismissed, client])

    useEffect(() => {
        const media = window.matchMedia('(prefers-color-scheme: dark)')
        const apply = () => {
            const resolved = theme === 'auto'
                ? (host === 'rhinelab' ? 'rhine' : media.matches ? 'dark' : 'light')
                : theme
            document.documentElement.dataset.theme = resolved
            document.documentElement.style.colorScheme = resolved === 'dark' ? 'dark' : 'light'
        }
        apply()
        if (theme !== 'auto') return
        media.addEventListener('change', apply)
        return () => media.removeEventListener('change', apply)
    }, [theme, host])

    // 把当前活动发布为 FduNav 日报的「插件」来源。失败静默，绝不影响活动浏览。
    // 只在拿到有效数据时写；用固定键覆盖，配合模块内的旧键清理，刷新不会堆积存储。
    const publishReport = useCallback(async (payload: NonNullable<LoadOutcome['payload']>) => {
        try {
            await writeDailyReport(client, payload)
        } catch {
            // 日报供数失败不影响主流程
        }
    }, [client])

    // 「上次打开后新增」的本机基线：每次打开插件时读取上次记录并写入当前时间。
    // 同一会话内刷新沿用本次基线，所以会话中新收集到的活动仍会计入新增。
    useEffect(() => {
        const nowIso = new Date().toISOString()
        lastOpenInitRef.current = (async () => {
            let since = nowIso
            try {
                const saved = await client.storage.get<unknown>(config.lastOpenKey)
                if (typeof saved === 'string' && !Number.isNaN(Date.parse(saved))) since = saved
            } catch {
                // 存储不可用：按首次打开处理
            }
            lastOpenAtRef.current = since
            try {
                await client.storage.set(config.lastOpenKey, nowIso)
            } catch {
                // 写入失败不影响本次展示
            }
            return since
        })()
    }, [client])

    const refresh = useCallback(async (manual = false) => {
        if (manual) setRefreshing(true)
        else setLoading(true)
        try {
            const since = lastOpenInitRef.current
                ? await lastOpenInitRef.current
                : (lastOpenAtRef.current ?? new Date().toISOString())
            const loaded = await loadActivities(client)
            const payload = applyNewSince(loaded.payload, since)
            const result: LoadOutcome = {...loaded, payload}
            setOutcome(result)
            void publishReport(payload)
            if (manual) {
                notify(result.source === 'network' ? '活动数据已更新' : '实时更新失败，已使用离线数据')
            }
        } catch (error) {
            notify(`加载活动失败：${error instanceof Error ? error.message : String(error)}`)
        } finally {
            setLoading(false)
            setRefreshing(false)
        }
    }, [client, notify, publishReport])

    const lastLoadRef = useRef(0)
    useEffect(() => {
        void refresh().then(() => {
            lastLoadRef.current = Date.now()
        })
    }, [refresh])

    // 自动刷新：定时轮询 + 回到前台时补刷，均带节流，避免频繁请求与重复写入。
    useEffect(() => {
        const minGapMs = 2 * 60 * 1000
        const auto = () => {
            if (document.visibilityState !== 'visible') return
            if (Date.now() - lastLoadRef.current < minGapMs) return
            lastLoadRef.current = Date.now()
            void refresh()
        }
        const timer = window.setInterval(auto, 5 * 60 * 1000)
        const onVisible = () => {
            if (document.visibilityState === 'visible') auto()
        }
        document.addEventListener('visibilitychange', onVisible)
        window.addEventListener('focus', onVisible)
        return () => {
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', onVisible)
            window.removeEventListener('focus', onVisible)
        }
    }, [refresh])

    const payload = outcome?.payload ?? null
    const sources = useMemo(() => payload ? listSources(payload) : [], [payload])
    const active = useMemo(
        () => payload ? activeTotals(payload) : {total: 0, newCount: 0, groups: []},
        [payload],
    )
    const recommendationMap = useMemo(
        () => payload && usableProfile ? buildRecommendationMap(payload, profile) : undefined,
        [payload, usableProfile, profile],
    )
    const result = useMemo(
        () => payload
            ? filterActivities(payload, browse, favorites, undefined, recommendationMap)
            : {groups: [], matched: 0, recommended: 0},
        [payload, browse, favorites, recommendationMap],
    )
    // “只看推荐”在无可用档案时不会实际生效，因此不计入筛选计数。
    const activeFilters = activeFilterCount(browse) - (!usableProfile && browse.recommendedOnly ? 1 : 0)

    const openExternal = useCallback(async (raw: string) => {
        const url = safeHttpUrl(raw)
        if (!url) {
            notify('链接无效，已阻止打开')
            return
        }
        try {
            const response = await client.call('plugins.openLink', url)
            if (response && response.ok === false) throw new Error(response.error || '宿主拒绝打开链接')
        } catch (error) {
            const copied = await copyText(url)
            notify(copied ? `宿主未能打开链接，已复制地址：${error instanceof Error ? error.message : ''}` : `无法打开链接：${url}`)
        }
    }, [client, notify])

    const cycle = (dimension: Dimension, value: string) => {
        setBrowse(previous => ({
            ...previous,
            selection: {
                ...previous.selection,
                [dimension]: {
                    ...previous.selection[dimension],
                    [value]: normalizeTriState(((previous.selection[dimension][value] ?? 0) + 1) % 3),
                },
            },
        }))
    }

    const clearFilters = () => setBrowse(previous => ({...emptyBrowse(), sort: previous.sort}))
    const stale = payload ? isStale(payload.generated_at) : false
    const generated = payload ? formatDateTime(payload.generated_at) : ''
    const profileLabels = profileSummary(profile)
    const profileText = profileStatus === 'loading'
        ? '正在读取消息偏好…'
        : profileLabels.length ? profileLabels.join(' · ') : '尚未读取到消息偏好'
    const profileHint = profileStatus === 'loading'
        ? '推荐依据来自 FduNav 的消息偏好，仅在本机使用。'
        : profileStatus === 'error'
            ? `读取失败：${profileError || '宿主未返回消息偏好'}；可重试，或继续普通浏览。`
            : usableProfile
                ? ''
                : '档案信息不足，暂不启用推荐；全部活动仍可浏览。'
    const profileActionLabel = profileStatus === 'loading' ? '读取中…' : profileStatus === 'error' ? '重试' : '刷新档案'
    const recommendedOnlyActive = usableProfile && browse.recommendedOnly

    return <div className="app">
        <header className="topbar">
            <div className="brand">
                <h1>复旦活动 · 微信整合</h1>
                <p className="subtitle">复旦大学相关微信公众号 · 当前可报名活动</p>
            </div>
            <div className="top-actions">
                <button
                    type="button"
                    className="button"
                    onClick={() => setArticlesOpen(true)}
                    disabled={!payload}
                    title="浏览已抓取的全部公众号文章"
                >所有公众号文章</button>
                <label className="select-label">
                    <span>主题</span>
                    <select value={theme} onChange={event => setTheme(normalizeTheme(event.target.value))}>
                        {(Object.keys(THEME_LABELS) as Theme[]).map(value =>
                            <option key={value} value={value}>{THEME_LABELS[value]}</option>)}
                    </select>
                </label>
                <button type="button" className="button primary" onClick={() => void refresh(true)} disabled={refreshing || loading}>
                    {refreshing ? '更新中…' : '刷新'}
                </button>
            </div>
        </header>

        {payload && <NoticeBanners client={client} notices={payload.notices} />}

        {outcome && outcome.source !== 'network' && outcome.message &&
            <div className="banner banner-warn" role="status">{outcome.message}</div>}
        {stale && payload &&
            <div className="banner banner-warn" role="status">
                这份数据生成于 {generated}，已超过 48 小时未更新；请检查 GitHub Actions 或网络。
            </div>}
        {payload && !dailyHintDismissed &&
            <div className="banner banner-info" role="status">
                <span>已把活动提供给 FduNav 日报。若想在日报中看到，请在「设置 → 日报」勾选「插件」来源（需登录校园账号）。</span>
                <button
                    type="button"
                    className="text-button"
                    onClick={() => setDailyHintDismissed(true)}
                >知道了</button>
            </div>}

        <main>
            {!payload && loading
                ? <div className="state" role="status">正在加载活动数据…</div>
                : !payload
                    ? <div className="state">
                        <p>暂时无法加载活动数据。</p>
                        <button type="button" className="button primary" onClick={() => void refresh(true)}>重试</button>
                    </div>
                    : <>
                        <section className="profile-bar" aria-label="消息偏好与推荐">
                            <div className="profile-main">
                                <span className="profile-title">推荐档案</span>
                                <span className="profile-value">{profileText}</span>
                                {profileHint && <span className="profile-hint">{profileHint}</span>}
                            </div>
                            <button
                                type="button"
                                className="text-button"
                                onClick={() => void loadProfile(true)}
                                disabled={profileStatus === 'loading'}
                            >{profileActionLabel}</button>
                        </section>

                        <section className="summary" aria-label="数据概览">
                            <div className="summary-item">
                                <strong>{active.total}</strong>
                                <span>当前活动</span>
                            </div>
                            <div className="summary-item">
                                <strong>{active.newCount}</strong>
                                <span>上次打开后新增</span>
                            </div>
                            <div className="summary-item">
                                <strong>{result.matched}</strong>
                                <span>当前匹配</span>
                            </div>
                            {usableProfile && <div className="summary-item">
                                <strong>{result.recommended}</strong>
                                <span>按档案推荐</span>
                            </div>}
                            <div className="summary-item">
                                <strong>{favorites.size}</strong>
                                <span>已收藏</span>
                            </div>
                            <div className="summary-updated">
                                {generated ? `数据更新于 ${generated}` : '数据更新时间未知'}
                                {outcome?.source === 'snapshot' && ' · 内置快照'}
                                {outcome?.source === 'cache' && ' · 本地缓存'}
                            </div>
                        </section>

                        <section className="controls" aria-label="搜索与筛选">
                            <div className="search-row">
                                <input
                                    type="search"
                                    className="search-input"
                                    value={browse.q}
                                    onChange={event => {
                                        const q = event.target.value
                                        setBrowse(previous => ({...previous, q}))
                                    }}
                                    placeholder="搜索标题、地点、摘要、来源…"
                                    aria-label="搜索活动"
                                />
                                <button
                                    type="button"
                                    className="button"
                                    aria-expanded={filtersOpen}
                                    onClick={() => setFiltersOpen(value => !value)}
                                >筛选{activeFilters ? ` (${activeFilters})` : ''}</button>
                                <label className="checkbox-label">
                                    <input
                                        type="checkbox"
                                        checked={browse.onlyNew}
                                        onChange={event => {
                                            const onlyNew = event.target.checked
                                            setBrowse(previous => ({...previous, onlyNew}))
                                        }}
                                    /> 只看新增
                                </label>
                                <label className="checkbox-label">
                                    <input
                                        type="checkbox"
                                        checked={browse.favoritesOnly}
                                        onChange={event => {
                                            const favoritesOnly = event.target.checked
                                            setBrowse(previous => ({...previous, favoritesOnly}))
                                        }}
                                    /> 只看收藏
                                </label>
                                <label
                                    className="checkbox-label"
                                    title={usableProfile ? '只显示按本机消息偏好判断为推荐的活动' : '读取到可用的消息偏好后可用'}
                                >
                                    <input
                                        type="checkbox"
                                        checked={usableProfile && browse.recommendedOnly}
                                        disabled={!usableProfile}
                                        onChange={event => {
                                            const recommendedOnly = event.target.checked
                                            setBrowse(previous => ({...previous, recommendedOnly}))
                                        }}
                                    /> 只看推荐
                                </label>
                                {!usableProfile && <span className="hint">
                                    {profileStatus === 'loading' ? '（档案读取中）' : '（档案不可用）'}
                                </span>}
                                <label
                                    className="select-label"
                                    title={usableProfile ? undefined : '无可用档案时，推荐排序会回退为最近截止'}
                                >
                                    <span>排序</span>
                                    <select
                                        value={browse.sort}
                                        onChange={event => {
                                            sortTouched.current = true
                                            const sort = event.target.value as SortMode
                                            setBrowse(previous => ({...previous, sort}))
                                        }}
                                    >
                                        {(Object.keys(SORT_LABELS) as SortMode[]).map(value =>
                                            <option key={value} value={value}>{SORT_LABELS[value]}</option>)}
                                    </select>
                                </label>
                            </div>

                            {filtersOpen && <div className="filter-panel">
                                <div className="filter-head">
                                    <span>点击标签切换：不限 → 只看 → 屏蔽</span>
                                    <button
                                        type="button"
                                        className="text-button"
                                        onClick={clearFilters}
                                        disabled={!activeFilters}
                                    >清空筛选</button>
                                </div>
                                <div className="chip-group">
                                    <div className="chip-group-label">公众号来源</div>
                                    <select
                                        className="source-select"
                                        value={browse.source}
                                        onChange={event => {
                                            const source = event.target.value
                                            setBrowse(previous => ({...previous, source}))
                                        }}
                                        aria-label="按公众号来源筛选"
                                    >
                                        <option value="">全部公众号</option>
                                        {sources.map(source =>
                                            <option key={source} value={source}>{source}</option>)}
                                    </select>
                                </div>
                                {DIMENSIONS.map(dimension =>
                                    <ChipGroup
                                        key={dimension}
                                        dimension={dimension}
                                        values={payload.taxonomy[dimension]}
                                        selected={browse.selection[dimension]}
                                        onCycle={value => cycle(dimension, value)}
                                    />)}
                            </div>}
                        </section>

                        {loading && !result.groups.length
                            ? <div className="state" role="status">正在刷新…</div>
                            : result.groups.length === 0
                                ? <div className="state">
                                    <p>{active.total === 0
                                        ? '当前没有可报名的活动。'
                                        : recommendedOnlyActive
                                            ? '没有符合当前档案的推荐活动，可取消“只看推荐”查看全部。'
                                            : '没有匹配的活动，试试放宽筛选条件。'}</p>
                                    {active.total > 0 && activeFilters > 0 &&
                                        <button type="button" className="button" onClick={clearFilters}>清空筛选</button>}
                                </div>
                                : <>
                                    <div className="result-line">
                                        匹配 {result.matched} / 共 {active.total} 个活动
                                        {usableProfile && ` · 按档案推荐 ${result.recommended} 个`}
                                        {recommendedOnlyActive && ' · 只看推荐'}
                                    </div>
                                    {result.groups.map(group =>
                                        <section className="group" key={group.title}>
                                            <h2 className="group-title">
                                                {group.title}
                                                <span className="group-count">{group.events.length}</span>
                                            </h2>
                                            <div className="event-grid">
                                                {group.events.map(event =>
                                                    <EventCard
                                                        key={`${group.title}:${event.article_key}`}
                                                        event={event}
                                                        recommendation={recommendationMap?.get(event) ?? null}
                                                        favorite={favorites.has(event.article_key)}
                                                        read={read.has(event.article_key)}
                                                        onOpenDetail={() => setDetailEvent(event)}
                                                        onToggleFavorite={() => toggleValue(setFavorites, event.article_key)}
                                                        onToggleRead={() => toggleValue(setRead, event.article_key)}
                                                    />)}
                                            </div>
                                        </section>)}
                                </>}
                    </>}
        </main>

        {payload && <footer className="footer">
            <p>报名条件、时间与地点以原文为准；活动信息由程序自动抽取，可能存在误差。</p>
            <p>推荐只在本机按消息偏好（院系/学历/专业/年级/校区）与公众号公开受众标签计算，不使用性别，也不上传档案。</p>
            <p>收藏和已读只保存在当前设备，不会同步到其他终端。</p>
            {outcome?.source === 'snapshot' && <p>当前显示插件内置快照，可能不是最新数据。</p>}
        </footer>}

        {detailEvent && <EventDetail
            event={detailEvent}
            recommendation={recommendationMap?.get(detailEvent) ?? null}
            favorite={favorites.has(detailEvent.article_key)}
            onOpen={url => void openExternal(url)}
            onToggleFavorite={() => toggleValue(setFavorites, detailEvent.article_key)}
            onClose={() => setDetailEvent(null)}
        />}

        {articlesOpen && payload && <ArticleBrowser
            articles={payload.articles}
            filter={articleFilter}
            onFilterChange={setArticleFilter}
            onOpen={url => void openExternal(url)}
            onClose={() => setArticlesOpen(false)}
        />}

        {toast && <div className="toast" role="status">{toast}</div>}
    </div>
}
