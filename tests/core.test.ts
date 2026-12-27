import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {
    ARTICLE_TIME_WINDOW_LABELS,
    SORT_LABELS,
    activeFilterCount,
    activeTotals,
    applyNewSince,
    emptyArticleFilter,
    emptyBrowse,
    filterActivities,
    filterArticles,
    firstUseSort,
    isActivityExpired,
    isStale,
    listArticleAccounts,
    listSources,
    normalizeArticle,
    normalizeArticles,
    normalizeBrowse,
    normalizePayload,
    normalizeTriState,
    safeHttpUrl,
    sortEvents,
    type ActivityArticle,
    type ActivityPayload,
    type BrowseState,
} from '../src/core'
import {loadActivities, type DataClient} from '../src/api'
import {normalizeWhxlGroup, normalizeWhxlEvent, mergeWhxl} from '../src/calendar'
import {
    KNOWN_CAMPUSES,
    KNOWN_DEPARTMENTS,
    disciplineForDepartment,
    emptyAudience,
    emptyProfile,
    isGeneralAudience,
    isUsableProfile,
    normalizeAudience,
    normalizeProfile,
    profileSummary,
} from '../src/profile'
import {
    RECOMMENDATION_THRESHOLD,
    buildRecommendationMap,
    recommendEvent,
} from '../src/recommend'
import {resolveHost} from '../src/host'
import {pickDailyEvents, renderDailyReportText, writeDailyReport, type DailyReportClient} from '../src/daily-report'

function rawPayload() {
    return {
        generated_at: '2026-12-17T09:00:00+08:00',
        accounts: [
            {name: '复旦A', kind: '官方'},
            {name: '复旦B', kind: '学院'},
        ],
        taxonomy: {
            kinds: ['官方', '学院', '团委'],
            categories: ['讲座', '比赛'],
            disciplines: ['理工', '文社'],
        },
        groups: [
            {
                title: '⏰ 3 天内截止',
                events: [
                    {
                        article_key: 'a',
                        title: 'A 讲座',
                        url: 'https://mp.weixin.qq.com/s/a',
                        category: '讲座',
                        discipline: '理工',
                        start_text: '周三 19:00',
                        deadline: '2026-12-20',
                        deadline_text: '12月20日',
                        location: '图书馆',
                        summary: '关于读书与理工的讲座',
                        registration_method: '扫码',
                        sources: ['复旦A'],
                        confidence: 0.9,
                        is_new: true,
                        review_status: 'approved',
                        review_reason: '时间地点与原文一致',
                        tags: {kinds: ['官方'], categories: ['讲座'], disciplines: ['理工']},
                    },
                    {
                        article_key: 'b',
                        title: 'B 比赛',
                        url: 'https://mp.weixin.qq.com/s/b',
                        category: '比赛',
                        discipline: '文社',
                        start_at: '2026-12-19T09:00:00+08:00',
                        deadline: '2026-12-25',
                        location: '线上',
                        fee: '免费',
                        summary: '文科比赛',
                        sources: ['复旦B'],
                        confidence: 0.5,
                        is_new: false,
                        manual_edited: true,
                        review_status: 'needs_review',
                        review_reason: '地点待人工确认',
                        tags: {kinds: ['学院'], categories: ['比赛'], disciplines: ['文社']},
                    },
                ],
            },
        ],
    }
}

function payload(): ActivityPayload {
    return normalizePayload(rawPayload())
}

function browse(patch: Partial<BrowseState> = {}): BrowseState {
    return {...emptyBrowse(), ...patch}
}

const NOW = new Date('2026-12-17T12:00:00+08:00')

function runFilter(data: ActivityPayload, state: BrowseState, favorites: ReadonlySet<string>) {
    return filterActivities(data, state, favorites, NOW)
}

function keys(result: {groups: {events: {article_key: string}[]}[]}): string[] {
    return result.groups.flatMap(group => group.events.map(event => event.article_key))
}

function articleFixture(): ActivityArticle[] {
    return normalizeArticles([
        {
            article_key: 'math', title: '数学前沿讲座', url: 'https://mp.weixin.qq.com/s/math',
            account: '数学学院号', published_at: '2026-12-17T09:00:00+08:00', is_activity: true,
        },
        {
            article_key: 'photo', title: '校园摄影比赛', url: 'https://mp.weixin.qq.com/s/photo',
            account: '综合通知号', published_at: '2026-12-11T09:00:00+08:00', is_activity: false,
        },
        {
            article_key: 'festival', title: '数学文化节', url: '',
            account: '综合通知号', published_at: '2026-11-20T09:00:00+08:00', is_activity: true,
        },
        {
            article_key: 'summer', title: '暑期夏令营回顾', url: 'https://mp.weixin.qq.com/s/summer',
            account: '哲学学院号', published_at: '2026-09-01T09:00:00+08:00', is_activity: false,
        },
        {
            article_key: 'undated', title: '日期未知的文章', url: '',
            account: '数学学院号', published_at: '', is_activity: true,
        },
    ])
}

function articleKeys(articles: readonly ActivityArticle[]): string[] {
    return articles.map(article => article.article_key)
}

function recommendationProfile() {
    return normalizeProfile({
        identity: 'student',
        gender: 'female',
        department: '数学科学学院',
        educationLevel: 'undergraduate',
        grade: 2024,
        major: '数学与应用数学',
        campus: '邯郸校区',
    })
}

function recommendationPayload(): ActivityPayload {
    return normalizePayload({
        schema_version: 2,
        generated_at: '2026-12-17T09:00:00+08:00',
        accounts: [
            {name: '数学学院号', kind: '学院', audience: {departments: ['数学科学学院']}},
            {name: '本科讲座号', kind: '学院', audience: {educationLevels: ['undergraduate']}},
            {name: '哲学学院号', kind: '学院', audience: {departments: ['哲学学院']}},
            {name: '江湾生活号', kind: '官方', audience: {campuses: ['江湾校区']}},
            {name: '综合通知号', kind: '官方'},
        ],
        taxonomy: {
            kinds: ['官方', '学院'],
            categories: ['讲座', '课程', '其他'],
            disciplines: ['理工', '文社', '医科', '综合', '其他'],
        },
        groups: [{
            title: '推荐测试',
            events: [
                {
                    article_key: 'math', title: '数学前沿讲座', discipline: '理工',
                    category: '讲座', sources: ['数学学院号'], summary: '面向数学科学学院学生的学术报告',
                    departments: ['数学科学学院'], deadline: '2026-12-30',
                },
                {
                    article_key: 'undergrad', title: '本科生科研训练', discipline: '综合',
                    category: '课程', sources: ['本科讲座号'], summary: '本科生科研入门',
                    deadline: '2026-12-29',
                },
                {
                    article_key: 'philosophy', title: '哲学前沿讲座', discipline: '文社',
                    category: '讲座', sources: ['哲学学院号'], deadline: '2026-12-24',
                },
                {
                    article_key: 'general-stem', title: '物理实验开放日', discipline: '理工',
                    category: '其他', sources: ['综合通知号'], deadline: '2026-12-23',
                },
                {
                    article_key: 'general-garden', title: '校园花园志愿活动', discipline: '其他',
                    category: '其他', sources: ['综合通知号'], deadline: '2026-12-18',
                },
                {
                    article_key: 'general-major', title: '数学文化节', discipline: '综合',
                    category: '其他', sources: ['综合通知号'], deadline: '2026-12-25',
                },
                {
                    article_key: 'general-campus', title: '邯郸校园跑', discipline: '综合',
                    category: '其他', sources: ['综合通知号'], location: '邯郸校区',
                    deadline: '2026-12-27',
                },
                {
                    article_key: 'jiangwan', title: '江湾夜跑', discipline: '综合',
                    category: '其他', sources: ['江湾生活号'], location: '江湾校区',
                    deadline: '2026-12-26',
                },
                {
                    article_key: 'other1', title: '校园招新', discipline: '综合',
                    category: '其他', sources: ['综合通知号'], deadline: '2026-12-20',
                },
                {
                    article_key: 'other2', title: '校友年度捐赠', discipline: '综合',
                    category: '其他', sources: ['综合通知号'], deadline: '2026-12-21',
                },
                {
                    article_key: 'other3', title: '摄影比赛作品征集', discipline: '文社',
                    category: '其他', sources: ['综合通知号'], deadline: '2026-12-22',
                },
                {
                    article_key: 'other4', title: '国际交流项目说明会', discipline: '文社',
                    category: '其他', sources: ['综合通知号'], deadline: '2026-12-28',
                },
            ],
        }],
    })
}

function recommendedKeys(map: ReturnType<typeof buildRecommendationMap>): string[] {
    return [...map.entries()]
        .filter(([, value]) => value.recommended)
        .map(([event]) => event.article_key)
        .sort()
}

test('normalizePayload 规范化字段、统计与标签', () => {
    const data = payload()
    assert.equal(data.total, 2)
    assert.equal(data.new_count, 1)
    assert.deepEqual(data.taxonomy.kinds, ['官方', '学院', '团委'])
    assert.equal(data.groups[0].events[0].url, 'https://mp.weixin.qq.com/s/a')
    assert.equal(data.groups[0].events[0].review_status, 'approved')
    assert.equal(data.groups[0].events[0].review_reason, '时间地点与原文一致')
    const b = data.groups[0].events[1]
    assert.equal(b.manual_edited, true)
    assert.equal(b.confidence, 0.5)
    assert.equal(b.fee, '免费')
    assert.equal(b.review_status, 'needs_review')
    assert.equal(b.review_reason, '地点待人工确认')
    // 旧版 payload 没有 departments / articles 字段时安全回退为空。
    assert.deepEqual(data.groups[0].events[0].departments, [])
    assert.deepEqual(b.departments, [])
    assert.deepEqual(data.articles, [])
})

test('normalizePayload 丢弃坏条目并清理危险 URL', () => {
    const data = normalizePayload({
        generated_at: 'x',
        groups: [{
            title: 'g',
            events: [
                {title: '坏链接', url: 'javascript:alert(1)', registration_url: 'data:text/html,x'},
                {title: ''},
                null,
            ],
        }],
    })
    assert.equal(data.total, 1)
    assert.equal(data.groups[0].events[0].url, '')
    assert.equal(data.groups[0].events[0].registration_url, '')
    assert.equal(safeHttpUrl('https://example.com/path'), 'https://example.com/path')
    assert.equal(safeHttpUrl('http://user:pass@example.com'), null)
    assert.equal(safeHttpUrl('javascript:alert(1)'), null)
})

test('活动院系标签：规范化去重、异常条目丢弃，旧数据为空数组', () => {
    const data = normalizePayload({
        groups: [{
            title: '院系测试',
            events: [
                {
                    article_key: 'dept', title: '带院系标签',
                    departments: [
                        '数学科学学院', '数学科学学院', ' 计算与智能创新学院 ',
                        '', 42, null, true, {name: 'x'}, 'x'.repeat(250),
                    ],
                },
                {article_key: 'old', title: '旧活动'},
                {article_key: 'bad', title: '坏标签', departments: '数学科学学院'},
            ],
        }],
    });
    const [tagged, legacy, bad] = data.groups[0].events;
    assert.deepEqual(tagged.departments, ['数学科学学院', '计算与智能创新学院', 'x'.repeat(200)]);
    assert.deepEqual(legacy.departments, []);
    assert.deepEqual(bad.departments, []);
    // 搜索可命中院系标签；旧数据形状不受影响。
    assert.deepEqual(keys(filterActivities(data, browse({q: '计算与智能'}), new Set(), NOW)), ['dept']);
    assert.equal(legacy.title, '旧活动');
})

test('文章索引规范化：旧数据缺省为空，坏条目丢弃，字段与 URL 安全处理', () => {
    const old = normalizePayload({groups: [{title: '旧', events: [{title: '旧活动'}]}]});
    assert.deepEqual(old.articles, []);
    assert.deepEqual(normalizeArticles('bad'), []);
    assert.equal(normalizeArticle(null), null);
    assert.equal(normalizeArticle({title: '   '}), null);

    const data = normalizePayload({
        generated_at: '2026-12-17T09:00:00+08:00',
        groups: [{title: '活动', events: [{title: '新活动', is_new: true}]}],
        articles: [
            {
                article_key: 'k1', title: ' 数学讲座 ', url: 'https://mp.weixin.qq.com/s/a',
                account: '数学学院号', published_at: '2026-12-15T10:00:00+08:00',
                is_activity: true, ignored: 'x',
            },
            {
                article_key: 'k2', title: '危险链接', url: 'javascript:alert(1)',
                account: '综合通知号', published_at: '2026-12-10', is_activity: 'yes',
            },
            {article_key: 'k3', title: '', account: 'x'},
            {article_key: 'k4', title: 123},
            null,
            undefined,
            {
                article_key: 7, title: '非字符串字段', url: 42, account: false,
                published_at: null, is_activity: 1,
            },
        ],
    });
    assert.equal(data.articles.length, 3);
    assert.deepEqual(data.articles[0], {
        article_key: 'k1', title: '数学讲座', url: 'https://mp.weixin.qq.com/s/a',
        account: '数学学院号', published_at: '2026-12-15T10:00:00+08:00', is_activity: true,
    });
    assert.equal(data.articles[1].url, '');
    assert.equal(data.articles[1].is_activity, false);
    assert.deepEqual(data.articles[2], {
        article_key: '', title: '非字符串字段', url: '', account: '',
        published_at: '', is_activity: false,
    });
    // 顶层统计仍只描述活动，不受文章索引影响。
    assert.equal(data.total, 1);
    assert.equal(data.new_count, 1);
})

test('文章筛选：标题搜索、账号、时间窗口、只看活动与可见计数', () => {
    const articles = articleFixture();
    assert.equal(articles.length, 5);
    assert.equal(filterArticles(articles, emptyArticleFilter(), NOW).length, 5);
    assert.deepEqual(
        articleKeys(filterArticles(articles, {...emptyArticleFilter(), q: '数学'}, NOW)),
        ['math', 'festival'],
    );
    assert.deepEqual(
        articleKeys(filterArticles(articles, {...emptyArticleFilter(), q: '数学 文化'}, NOW)),
        ['festival'],
    );
    assert.deepEqual(
        articleKeys(filterArticles(articles, {...emptyArticleFilter(), account: '数学学院号'}, NOW)),
        ['math', 'undated'],
    );
    assert.deepEqual(
        articleKeys(filterArticles(articles, {...emptyArticleFilter(), timeWindow: '7d'}, NOW)),
        ['math', 'photo'],
    );
    assert.deepEqual(
        articleKeys(filterArticles(articles, {...emptyArticleFilter(), timeWindow: '30d'}, NOW)),
        ['math', 'photo', 'festival'],
    );
    assert.deepEqual(
        articleKeys(filterArticles(articles, {...emptyArticleFilter(), timeWindow: '90d'}, NOW)),
        ['math', 'photo', 'festival'],
    );
    assert.deepEqual(
        articleKeys(filterArticles(articles, {...emptyArticleFilter(), onlyActivity: true}, NOW)),
        ['math', 'festival', 'undated'],
    );
    assert.deepEqual(
        articleKeys(filterArticles(articles, {
            ...emptyArticleFilter(), q: '数学', timeWindow: '30d', onlyActivity: true,
        }, NOW)),
        ['math', 'festival'],
    );
    assert.equal(ARTICLE_TIME_WINDOW_LABELS.all, '全部时间');
    assert.deepEqual(
        listArticleAccounts(articles).slice().sort(),
        ['数学学院号', '哲学学院号', '综合通知号'].sort(),
    );
})

test('三态筛选：同维 OR、维间 AND、屏蔽优先', () => {
    const data = payload()
    const noFavorites = new Set<string>()

    assert.deepEqual(keys(runFilter(data, browse({
        selection: {kinds: {官方: 1}, categories: {}, disciplines: {}, campuses: {}},
    }), noFavorites)), ['a'])
    assert.deepEqual(keys(runFilter(data, browse({
        selection: {kinds: {官方: 1, 学院: 1}, categories: {}, disciplines: {}, campuses: {}},
    }), noFavorites)), ['a', 'b'])
    assert.deepEqual(keys(runFilter(data, browse({
        selection: {kinds: {}, categories: {讲座: 2}, disciplines: {}, campuses: {}},
    }), noFavorites)), ['b'])
    assert.deepEqual(keys(runFilter(data, browse({
        selection: {kinds: {官方: 1}, categories: {比赛: 1}, disciplines: {}, campuses: {}},
    }), noFavorites)), [])
    // 屏蔽优先于同维度的只看
    assert.deepEqual(keys(runFilter(data, browse({
        selection: {kinds: {官方: 1}, categories: {}, disciplines: {理工: 2}, campuses: {}},
    }), noFavorites)), [])
    assert.equal(normalizeTriState(9), 0)
})

test('搜索、来源、只看新/收藏与排序', () => {
    const data = payload()
    assert.deepEqual(keys(runFilter(data, browse({q: '读书 理工'}), new Set())), ['a'])
    assert.deepEqual(keys(runFilter(data, browse({q: '不存在'}), new Set())), [])
    assert.deepEqual(keys(runFilter(data, browse({source: '复旦B'}), new Set())), ['b'])
    assert.deepEqual(keys(runFilter(data, browse({onlyNew: true}), new Set())), ['a'])
    assert.deepEqual(keys(runFilter(data, browse({favoritesOnly: true}), new Set(['b']))), ['b'])

    const events = data.groups[0].events
    assert.deepEqual(sortEvents(events, 'deadline').map(event => event.article_key), ['a', 'b'])
    assert.deepEqual(sortEvents(events, 'start').map(event => event.article_key), ['b', 'a'])
    assert.deepEqual(sortEvents(events, 'title').map(event => event.article_key), ['a', 'b'])
})

test('过期判定：已开始但未截止仍显示，已截止/已结束隐藏', () => {
    const data = payload();
    const base = data.groups[0].events[0];
    assert.equal(isActivityExpired(base, NOW), false)

    const expired = {...base, article_key: 'expired', deadline: '2026-12-10', deadline_text: '已截止'}
    data.groups[0].events.push(expired)
    assert.equal(isActivityExpired(expired, NOW), true)
    assert.equal(activeTotals(data, NOW).total, 2)
    assert.deepEqual(keys(filterActivities(data, emptyBrowse(), new Set(), NOW)), ['a', 'b'])

    const started = {
        ...base, article_key: 'started', deadline: '2026-12-20',
        start_at: '2026-12-01T00:00:00+08:00',
    }
    assert.equal(isActivityExpired(started, NOW), false)

    const oldStarted = {
        ...base, article_key: 'old', deadline: null, deadline_text: '',
        start_at: '2026-12-01T00:00:00+08:00',
    }
    assert.equal(isActivityExpired(oldStarted, NOW), true)

    const ended = {
        ...base, article_key: 'ended', deadline: null, deadline_text: '',
        end_at: '2026-12-16T00:00:00+08:00',
    }
    assert.equal(isActivityExpired(ended, NOW), true)
})

test('宿主 profile：Desktop / Mobile / RhineLabUI 共用页面但可区分', () => {
    assert.equal(resolveHost({protocol: 'fdunav-plugin:', hostname: 'org.fdunav.wechat-activity'}, null), 'desktop')
    assert.equal(resolveHost({protocol: 'http:', hostname: '127.0.0.1'}, null), 'mobile')
    assert.equal(
        resolveHost({protocol: 'fdunav-plugin:', hostname: 'org.fdunav.wechat-activity'}, 'top.cpjinan.rhinelabui'),
        'rhinelab',
    )
    assert.equal(resolveHost({protocol: 'https:', hostname: 'example.com'}, null), 'desktop')
})

test('列表辅助函数', () => {
    const data = payload()
    assert.deepEqual(listSources(data), ['复旦A', '复旦B'])
    assert.equal(activeFilterCount(emptyBrowse()), 0)
    const state = normalizeBrowse({
        q: ' x ',
        selection: {kinds: {官方: 1, 学院: 9, 团委: 2}, categories: 'bad'},
        onlyNew: true,
        favoritesOnly: true,
        sort: 'nope',
    })
    assert.equal(state.q, 'x')
    assert.deepEqual(state.selection.kinds, {官方: 1, 团委: 2})
    assert.equal(state.sort, 'deadline')
    assert.equal(activeFilterCount(state), 5)
    assert.equal(isStale('2020-01-01T00:00:00+08:00'), true)
    assert.equal(isStale(new Date().toISOString()), false)

    assert.equal(SORT_LABELS.recommended, '推荐优先')
    assert.equal(emptyBrowse().sort, 'deadline')
    assert.equal(emptyBrowse().recommendedOnly, false)
    const recommendedState = normalizeBrowse({sort: 'recommended', recommendedOnly: true})
    assert.equal(recommendedState.sort, 'recommended')
    assert.equal(recommendedState.recommendedOnly, true)
    assert.equal(activeFilterCount(recommendedState), 1)
    assert.equal(firstUseSort(false, true), 'recommended')
    assert.equal(firstUseSort(true, true), 'deadline')
    assert.equal(firstUseSort(false, false), 'deadline')
})

test('账号受众：缺失/部分字段回退为空数组，枚举与年级规范化', () => {
    const data = normalizePayload({
        generated_at: '2026-12-17T09:00:00+08:00',
        accounts: [
            {name: '旧号', kind: '官方'},
            {
                name: '部分', kind: '学院',
                audience: {
                    departments: ['数学科学学院', '不存在学院'],
                    educationLevels: ['本科生', 'unknown'],
                    campuses: ['邯郸校区', '火星校区'],
                    majors: ['数学与应用数学', '', 3],
                    grades: [2026, '2025', 2025, 1800, true, 'x'],
                },
            },
            {name: '坏受众', kind: '学院', audience: 'bad'},
            {name: '教育 snake', kind: '学院', audience: {education_levels: ['master']}},
            {name: '', kind: '官方'},
        ],
    })
    assert.equal(data.accounts.length, 4)
    assert.deepEqual(data.accounts[0].audience, emptyAudience())
    assert.equal(isGeneralAudience(data.accounts[0].audience), true)
    assert.deepEqual(data.accounts[1].audience, {
        departments: ['数学科学学院'],
        educationLevels: ['undergraduate'],
        campuses: ['邯郸校区'],
        majors: ['数学与应用数学'],
        grades: [2025, 2026],
    })
    assert.deepEqual(data.accounts[2].audience, emptyAudience())
    assert.deepEqual(data.accounts[3].audience, {...emptyAudience(), educationLevels: ['master']})
    assert.deepEqual(normalizeAudience(undefined), emptyAudience())
    assert.deepEqual(normalizeAudience(null), emptyAudience())
})

test('消息偏好档案规范化：不保留性别，无可用字段时回退', () => {
    const profile = recommendationProfile()
    assert.deepEqual(profile, {
        identity: 'student',
        department: '数学科学学院',
        educationLevel: 'undergraduate',
        grade: 2024,
        major: '数学与应用数学',
        campus: '邯郸校区',
    })
    assert.equal('gender' in profile, false)
    assert.deepEqual(profileSummary(profile), [
        '学生', '数学科学学院', '本科生', '2024级', '数学与应用数学', '邯郸校区',
    ])
    assert.equal(isUsableProfile(profile), true)
    assert.equal(isUsableProfile(emptyProfile()), false)
    // FduNav 未填写偏好时返回“学生 + 默认校区”，不应据此启用推荐。
    assert.equal(isUsableProfile(normalizeProfile({identity: 'student', campus: '邯郸校区'})), false)
    // 教职工不假设学生字段。
    assert.equal(isUsableProfile(normalizeProfile({identity: 'staff', department: '管理学院'})), true)
    assert.equal(isUsableProfile(normalizeProfile({identity: 'staff', campus: '江湾校区'})), true)
    assert.equal(isUsableProfile(normalizeProfile({
        identity: 'staff', educationLevel: 'undergraduate', major: '数学与应用数学', grade: 2024,
    })), false)
    // 未知枚举、未知院系/校区与越界年级被丢弃，超长专业被截断。
    const cleaned = normalizeProfile({
        identity: 'teacher',
        department: '不存在学院',
        educationLevel: 'phd',
        grade: 1800,
        major: 'x'.repeat(120),
        campus: '火星校区',
    })
    assert.equal(cleaned.identity, '')
    assert.equal(cleaned.department, '')
    assert.equal(cleaned.educationLevel, '')
    assert.equal(cleaned.grade, null)
    assert.equal(cleaned.major.length, 100)
    assert.equal(cleaned.campus, '')
    // 兼容宿主中文标签别名。
    assert.equal(normalizeProfile({identity: '学生', educationLevel: '硕士研究生'}).identity, 'student')
    assert.equal(normalizeProfile({educationLevel: '硕士研究生'}).educationLevel, 'master')
})

test('院系映射到学科方向', () => {
    assert.equal(KNOWN_DEPARTMENTS.length, 40)
    assert.equal(KNOWN_CAMPUSES.length, 4)
    assert.equal(disciplineForDepartment('数学科学学院'), '理工')
    assert.equal(disciplineForDepartment('物理学系'), '理工')
    assert.equal(disciplineForDepartment('哲学学院'), '文社')
    assert.equal(disciplineForDepartment('经济学院'), '文社')
    assert.equal(disciplineForDepartment('基础医学院'), '医科')
    assert.equal(disciplineForDepartment('相辉学堂'), '综合')
    assert.equal(disciplineForDepartment('体育教学部'), '综合')
    assert.equal(disciplineForDepartment('不存在学院'), '其他')
    assert.equal(disciplineForDepartment(''), '其他')
    const mapped = new Set(KNOWN_DEPARTMENTS.map(disciplineForDepartment))
    assert.ok(mapped.has('理工') && mapped.has('文社') && mapped.has('医科') && mapped.has('综合'))
    assert.equal(mapped.has('其他'), false, '所有已知院系都应有明确归属')
})

test('推荐只按学院：仅院系标签命中才推荐，校区/学科/专业/学历/受众不再触发', () => {
    const data = recommendationPayload()
    const profile = recommendationProfile() // 数学科学学院
    const map = buildRecommendationMap(data, profile)
    assert.equal(map.size, data.total)
    // 只有带「数学科学学院」院系标签的 math 被推荐。
    assert.deepEqual(recommendedKeys(map), ['math'])

    const events = new Map(data.groups[0].events.map(event => [event.article_key, event]))
    const math = map.get(events.get('math')!)
    assert.equal(math?.recommended, true)
    assert.ok(math?.reasons.includes('活动院系匹配：数学科学学院'))
    assert.equal(math?.score, 40)

    // 同校区但无院系标签：不再推荐（旧逻辑会因「邯郸校区」命中而推荐）。
    const campus = map.get(events.get('general-campus')!)
    assert.equal(campus?.recommended, false)
    assert.equal(campus?.score, 0)
    // 学科/专业/学历命中但无院系标签：不再推荐。
    for (const key of ['general-stem', 'general-major', 'undergrad']) {
        assert.equal(map.get(events.get(key)!)?.recommended, false, key)
    }
    // 其他院系：不推荐、不产生冲突。
    assert.equal(map.get(events.get('philosophy')!)?.recommended, false)
    assert.equal(map.get(events.get('philosophy')!)?.audience, 'general')

    const direct = recommendEvent(events.get('math')!, profile, data.accounts)
    assert.deepEqual(direct, math)
    assert.equal(recommendEvent(events.get('math')!, emptyProfile(), data.accounts).recommended, false)
})

test('推荐评分：活动院系标签精确匹配加分；未匹配不产生冲突', () => {
    const data = normalizePayload({
        generated_at: '2026-12-17T09:00:00+08:00',
        accounts: [{name: '综合通知号', kind: '官方'}],
        taxonomy: {kinds: ['官方'], categories: ['其他'], disciplines: ['其他']},
        groups: [{
            title: '活动院系',
            events: [
                {
                    article_key: 'dept-match', title: '校园开放日', discipline: '其他',
                    category: '其他', sources: ['综合通知号'], departments: ['数学科学学院'],
                    deadline: '2026-12-30',
                },
                {
                    article_key: 'dept-other', title: '校园开放日', discipline: '其他',
                    category: '其他', sources: ['综合通知号'], departments: ['哲学学院'],
                    deadline: '2026-12-30',
                },
                {
                    article_key: 'no-dept', title: '校园开放日', discipline: '其他',
                    category: '其他', sources: ['综合通知号'], deadline: '2026-12-30',
                },
            ],
        }],
    });
    const profile = recommendationProfile();
    const map = buildRecommendationMap(data, profile);
    const events = new Map(data.groups[0].events.map(event => [event.article_key, event]));

    const matched = map.get(events.get('dept-match')!);
    assert.equal(matched?.audience, 'general');
    assert.equal(matched?.recommended, true);
    assert.ok((matched?.score ?? 0) >= RECOMMENDATION_THRESHOLD);
    assert.ok(matched?.reasons.includes('活动院系匹配：数学科学学院'));

    // 未包含档案院系：不制造受众冲突、不推荐，但普通浏览和旧逻辑保持可见。
    const other = map.get(events.get('dept-other')!);
    assert.equal(other?.audience, 'general');
    assert.equal(other?.recommended, false);
    assert.equal(other?.score, 0);
    assert.equal(other?.reasons.some(reason => reason.startsWith('活动院系匹配')), false);
    assert.equal(map.get(events.get('no-dept')!)?.score, 0);

    const all = filterActivities(data, browse(), new Set(), NOW, map);
    assert.deepEqual(keys(all).sort(), ['dept-match', 'dept-other', 'no-dept']);
    const only = filterActivities(data, browse({recommendedOnly: true}), new Set(), NOW, map);
    assert.deepEqual(keys(only), ['dept-match']);
})

test('推荐排序与“只看推荐”：保留普通活动，无档案时回退普通浏览', () => {
    const data = recommendationPayload()
    const profile = recommendationProfile()
    const map = buildRecommendationMap(data, profile)

    const all = filterActivities(data, browse({sort: 'recommended'}), new Set(), NOW, map)
    assert.equal(all.matched, data.total)
    assert.equal(all.recommended, 1) // 只按学院：仅 math 命中
    assert.equal(keys(all)[0], 'math')
    assert.equal(all.groups[0].events.length, data.total, '普通活动不会从推荐排序里消失')
    assert.ok(keys(all).includes('general-garden'))
    assert.ok(keys(all).includes('other1'))

    const only = filterActivities(data, browse({recommendedOnly: true}), new Set(), NOW, map)
    assert.equal(only.matched, 1)
    assert.equal(only.recommended, 1)
    assert.deepEqual(keys(only).sort(), recommendedKeys(map))
    assert.equal(filterActivities(
        data, browse({recommendedOnly: true, onlyNew: true}), new Set(), NOW, map,
    ).matched, 0)

    const noProfile = filterActivities(
        data,
        browse({sort: 'recommended', recommendedOnly: true}),
        new Set(),
        NOW,
        buildRecommendationMap(data, emptyProfile()),
    )
    assert.equal(noProfile.matched, data.total)
    assert.equal(noProfile.recommended, 0)
    assert.deepEqual(keys(noProfile), keys(filterActivities(data, browse(), new Set(), NOW)))
})

test('教职工档案：按院系推荐，不假设学生字段；仅校区不推荐', () => {
    const data = recommendationPayload()
    const events = new Map(data.groups[0].events.map(event => [event.article_key, event]))
    const staff = normalizeProfile({identity: 'staff', department: '数学科学学院'})
    assert.equal(isUsableProfile(staff), true)
    assert.deepEqual(recommendedKeys(buildRecommendationMap(data, staff)), ['math'])

    // 只有校区、没有院系：档案可用，但校区不再是推荐信号。
    const campusStaff = normalizeProfile({identity: 'staff', campus: '江湾校区'})
    assert.equal(isUsableProfile(campusStaff), true)
    const campusMap = buildRecommendationMap(data, campusStaff)
    assert.deepEqual(recommendedKeys(campusMap), [])
    assert.equal(campusMap.get(events.get('jiangwan')!)?.recommended, false)

    const studentFieldsOnly = normalizeProfile({
        identity: 'staff', educationLevel: 'undergraduate', major: '数学与应用数学', grade: 2024,
    })
    assert.equal(isUsableProfile(studentFieldsOnly), false)
    assert.equal(buildRecommendationMap(data, studentFieldsOnly).size, 0)
})

test('学历不再是推荐信号：即使档案填了学历，也无院系标签时不推荐', () => {
    const data = normalizePayload({
        generated_at: '2026-12-17T09:00:00+08:00',
        accounts: [{name: '综合通知号', kind: '官方'}],
        groups: [{
            title: '学历测试',
            events: [
                {
                    article_key: 'doctoral-only', title: '博士研究生学术论坛', discipline: '其他',
                    sources: ['综合通知号'], deadline: '2026-12-30',
                },
                {
                    article_key: 'master-only', title: '硕士研究生就业分享', discipline: '其他',
                    sources: ['综合通知号'], deadline: '2026-12-30',
                },
            ],
        }],
    })
    const master = normalizeProfile({
        identity: 'student', educationLevel: 'master', department: '数学科学学院',
    })
    const doctoral = normalizeProfile({
        identity: 'student', educationLevel: 'doctoral', department: '数学科学学院',
    })
    // 无院系标签 → 学历文本命中也不推荐。
    assert.deepEqual(recommendedKeys(buildRecommendationMap(data, master)), [])
    assert.deepEqual(recommendedKeys(buildRecommendationMap(data, doctoral)), [])
})

test('旧版无院系标签的数据不推荐；空档案完全回退', () => {
    const data = payload()
    assert.equal(data.accounts.every(account => isGeneralAudience(account.audience)), true)
    const profile = recommendationProfile()
    const map = buildRecommendationMap(data, profile)
    assert.equal(map.size, data.total)
    // 旧数据没有 departments 标签，只按学院的算法不推荐任何活动。
    assert.deepEqual(recommendedKeys(map), [])
    assert.equal(filterActivities(data, browse({recommendedOnly: true}), new Set(), NOW, map).matched, 0)
    assert.equal(buildRecommendationMap(data, emptyProfile()).size, 0)
    // 无档案时「只看推荐」不生效，仍显示全部活动。
    assert.equal(filterActivities(data, browse({recommendedOnly: true}), new Set(), NOW).matched, data.total)
})

test('实时数据：jsDelivr 失败时回退 GitHub Pages', async () => {
    const snapshotBody = JSON.parse(readFileSync(resolve(process.cwd(), 'src/snapshot.json'), 'utf8'))
    const calls: string[] = []
    const client: DataClient = {
        storage: {
            get: async () => null,
            set: async () => undefined,
        },
        net: {
            fetch: async (request: {url: string}) => {
                calls.push(request.url)
                if (calls.length === 1) throw new Error('目标网络未获准')
                // 文化校历直连请求：主数据测试里让它失败，确保降级不影响公众号数据。
                if (request.url.includes('whxl.fudan.edu.cn')) return {status: 503, ok: false, body: null}
                return {status: 200, ok: true, body: snapshotBody}
            },
        },
    }
    const outcome = await loadActivities(client)
    assert.equal(outcome.source, 'network')
    assert.equal(calls.length, 3)
    assert.match(calls[0], /^https:\/\/cdn\.jsdelivr\.net\//)
    assert.match(calls[1], /^https:\/\/hajxkdne\.github\.io\//)
    assert.match(calls[2], /whxl\.fudan\.edu\.cn/)
    assert.ok(outcome.payload.total > 0)
})

test('插件清单、数据源与内置快照一致', () => {
    const root = process.cwd()
    const manifest = JSON.parse(readFileSync(resolve(root, 'plugin.json'), 'utf8'))
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    const config = JSON.parse(readFileSync(resolve(root, 'src/config.json'), 'utf8'))
    assert.equal(manifest.apiVersion, 1)
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
    assert.equal(manifest.version, pkg.version)
    assert.ok(config.dataUrl.startsWith('https://cdn.jsdelivr.net/'))
    assert.ok(manifest.hostPermissions.includes(new URL(config.dataUrl).origin))
    assert.ok(Array.isArray(config.dataFallbackUrls) && config.dataFallbackUrls.length > 0)
    for (const fallbackUrl of config.dataFallbackUrls) {
        assert.ok(manifest.hostPermissions.includes(new URL(fallbackUrl).origin))
    }
    assert.ok(manifest.accessPermissions.includes('net'))
    assert.ok(manifest.permissions.includes('plugins'))
    assert.ok(manifest.permissions.includes('messagePreferences'))
    assert.ok(new URL(config.dataUrl).protocol === 'https:')
    assert.ok(manifest.pages.some((page: {id: string}) => page.id === 'activities'))

    const snapshot = normalizePayload(JSON.parse(readFileSync(resolve(root, 'src/snapshot.json'), 'utf8')))
    assert.ok(snapshot.total > 0, '内置快照至少应有一条活动，便于离线首屏')
    assert.ok(snapshot.generated_at)
    // 旧版内置快照即使没有新字段，也应按空数组兼容。
    assert.ok(Array.isArray(snapshot.articles))
    for (const group of snapshot.groups) {
        for (const event of group.events) {
            assert.ok(Array.isArray(event.departments), `快照活动 ${event.article_key} 的 departments 应为数组`)
        }
    }
    for (const account of snapshot.accounts) {
        for (const key of ['departments', 'educationLevels', 'campuses', 'majors', 'grades'] as const) {
            assert.ok(Array.isArray(account.audience[key]), `快照账号 ${account.name} 的 audience.${key} 应为数组`)
        }
    }
})

const whxlSample = {
    code: 0,
    msg: 'OK',
    data: {
        isLastPage: true,
        list: [
            {
                id: 1881,
                activityName: '测试学术讲座',
                activitySubtitle: '主讲人：某某',
                activityType: 2,
                activityFormat: 2,
                registFormat: 4,
                schoolName: '邯郸校区',
                address: '光华楼101',
                activityStart: '2026-12-22 14:30:00',
                activityEnd: '2026-12-22 16:00:00',
                registStart: '2026-12-15 00:00:00',
                registEnd: '2026-12-21 17:00:00',
                orgName: '历史学系',
                activityContent: '<p>讲座<b>正文</b>说明&nbsp;内容</p><p>第二行</p>',
                activityImage: 'https://example.com/a.jpg',
            },
            {
                id: 1882,
                activityName: '',
                activityStart: '2026-12-23 10:00:00',
            },
        ],
    },
}

test('文化校历：单条活动规范化映射时间/地点/类别与纯文本摘要', () => {
    const event = normalizeWhxlEvent(whxlSample.data.list[0])
    assert.ok(event)
    assert.equal(event.title, '测试学术讲座')
    assert.equal(event.article_key, 'whxl:1881')
    assert.equal(event.category, '讲座')
    assert.equal(event.start_at, '2026-12-22T14:30:00+08:00')
    assert.equal(event.end_at, '2026-12-22T16:00:00+08:00')
    assert.equal(event.deadline, '2026-12-21')
    assert.equal(event.start_text, '12月22日 14:30')
    assert.equal(event.location, '邯郸校区 · 光华楼101（线下）')
    assert.equal(event.campus, '邯郸校区')
    assert.equal(event.registration_method, '扫码报名')
    assert.equal(event.summary, '主讲人：某某\n讲座正文说明 内容\n第二行')
    assert.deepEqual(event.sources, ['历史学系·文化校历'])
    assert.deepEqual(event.tags.kinds, ['官方'])
    // 文化校历详情是接口 JSON，无公开 H5，不提供外链。
    assert.equal(event.url, '')
    assert.equal(normalizeWhxlEvent(whxlSample.data.list[1]), null, '无标题的活动应丢弃')
})

test('文化校历：非法响应返回空分组', () => {
    assert.equal(normalizeWhxlGroup({code: 500}), null)
    assert.equal(normalizeWhxlGroup({code: 0, data: {}}), null)
    assert.equal(normalizeWhxlGroup({code: 0, data: {list: [null, {}]}}), null)
})

test('文化校历：分组规范化保留合法活动', () => {
    const group = normalizeWhxlGroup(whxlSample)
    assert.ok(group)
    assert.equal(group.events.length, 1)
    assert.equal(group.events[0].article_key, 'whxl:1881')
})

test('文化校历：合并成单一列表、按报名截止时间排序、不动筛选 taxonomy', () => {
    const base = normalizePayload({
        generated_at: '2026-12-18T00:00:00+08:00',
        groups: [{title: '📅 未来 7 天开始', events: [{
            article_key: 'keep-me',
            title: '已有活动',
            category: '讲座',
            discipline: '理工',
            deadline: '2026-12-25',
        }]}, {title: '🗓 更远或长期', events: [{
            article_key: 'later-me',
            title: '更晚的活动',
            category: '讲座',
            discipline: '理工',
            deadline: '2026-12-30',
        }]}],
        taxonomy: {kinds: ['学院'], categories: ['讲座'], disciplines: ['理工']},
    })
    const taxonomyBefore = JSON.stringify(base.taxonomy)
    const group = normalizeWhxlGroup(whxlSample)!
    const merged = mergeWhxl(base, group)
    // 所有来源并入一个列表，不再单独开文化校历分组。
    assert.equal(merged.groups.length, 1)
    assert.equal(merged.total, 3)
    assert.ok(merged.groups[0].events.some(e => e.article_key === 'whxl:1881'))
    assert.ok(merged.groups[0].events.some(e => e.article_key === 'keep-me'))
    // 按报名截止时间升序：whxl(12-21) → keep-me(12-25) → later-me(12-30)。
    assert.deepEqual(merged.groups[0].events.map(e => e.article_key),
        ['whxl:1881', 'keep-me', 'later-me'])
    // 筛选选项完全沿用主数据源，不注入「官方/综合/沙龙/宣讲会」等新值。
    assert.equal(JSON.stringify(merged.taxonomy), taxonomyBefore)
    // 重复合并不增加活动数。
    const again = mergeWhxl(merged, group)
    assert.equal(again.total, 3)
})

test('文化校历：空分组不改动原 payload', () => {
    const base = normalizePayload({generated_at: 'x', groups: []})
    assert.equal(mergeWhxl(base, null), base)
})

test('文化校历：清单 hostPermissions 与配置均声明了 whxl 域名', () => {
    const root = process.cwd()
    const manifest = JSON.parse(readFileSync(resolve(root, 'plugin.json'), 'utf8'))
    const config = JSON.parse(readFileSync(resolve(root, 'src/config.json'), 'utf8'))
    assert.ok(manifest.hostPermissions.includes('https://whxl.fudan.edu.cn'))
    assert.equal(new URL(config.calendarUrl).origin, 'https://whxl.fudan.edu.cn')
    assert.equal(new URL(config.calendarDetailUrl).origin, 'https://whxl.fudan.edu.cn')
})

// ---------- 日报供数 ----------

function fakeDailyClient(user: string | null, initialKeys: string[] = []) {
    const store = new Map<string, unknown>()
    const deleted: string[] = []
    for (const key of initialKeys) store.set(key, 'old-value')
    const client: DailyReportClient = {
        storage: {
            set: async (key, value) => { store.set(key, value) },
            delete: async key => { deleted.push(key); store.delete(key) },
            keys: async () => [...store.keys()],
        },
        auth: {
            getStatus: async () => ({signedIn: user !== null, account: user}),
        },
    }
    return {client, store, deleted}
}

test('日报文本：精简，只列名称与关键信息作为原文证据', () => {
    const payload = normalizePayload(rawPayload())
    // 固定基准时间，避免真实日期推进后测试样本过期
    const text = renderDailyReportText(payload, undefined, NOW)
    assert.ok(text.includes('复旦校园新活动'))
    assert.ok(text.includes('活动：'))
    // 简介/费用/报名方式不再进入供数资料，避免日报输出冗长。
    assert.ok(!text.includes('简介：'))
    assert.ok(!text.includes('费用：'))
    assert.ok(!text.includes('报名方式：'))
})

test('日报文本：最多 10 条，新活动优先、再按最近截止，且过滤已过期', () => {
    const raw = rawPayload()
    const future = '2099-12-31'
    const past = '2020-01-01'
    raw.groups = [{
        title: '测试',
        events: [
            // 过期活动（截止已过）应被过滤
            {article_key: 'expired', title: '过期活动', deadline: past, is_new: true},
            // 非新活动、截止较近
            {article_key: 'old1', title: '旧活动A', deadline: '2099-01-01', is_new: false},
            {article_key: 'old2', title: '旧活动B', deadline: '2099-02-01', is_new: false},
            // 新活动，截止较远——仍应排在旧活动之前
            {article_key: 'new1', title: '新活动甲', deadline: '2099-06-01', is_new: true},
            {article_key: 'new2', title: '新活动乙', deadline: future, is_new: true},
        ],
    }]
    const picked = pickDailyEvents(normalizePayload(raw))
    // 过期被剔除；新活动(2)在前，旧活动(2)在后。
    assert.equal(picked.length, 4)
    assert.deepEqual(picked.map(event => event.article_key), ['new1', 'new2', 'old1', 'old2'])
    const text = renderDailyReportText(normalizePayload(raw))
    assert.ok(!text.includes('过期活动'))
    assert.ok(text.includes('新活动甲'))
})

test('日报文本：数量上限 10，超出部分不写入', () => {
    const raw = rawPayload()
    raw.groups = [{
        title: '测试',
        events: Array.from({length: 50}, (_, i) => ({
            article_key: 'k' + i,
            title: '活动' + i,
            deadline: '2099-12-31',
        })),
    }]
    const picked = pickDailyEvents(normalizePayload(raw))
    assert.equal(picked.length, 10)
    const text = renderDailyReportText(normalizePayload(raw))
    assert.equal((text.match(/活动：/g) || []).length, 10)
})

test('日报文本：不超过宿主 24000 字上限', () => {
    const raw = rawPayload()
    // 制造大量活动与长标题，验证上限生效。
    raw.groups = [{
        title: '测试',
        events: Array.from({length: 500}, (_, i) => ({
            article_key: 'k' + i,
            title: '活动' + i,
            deadline: '2099-12-31',
            summary: '简介'.repeat(50),
        })),
    }]
    const text = renderDailyReportText(normalizePayload(raw))
    assert.ok(text.length <= 24000)
})

test('日报写入：固定键覆盖写入，并清理账号切换遗留的旧日报键', async () => {
    const {client, store, deleted} = fakeDailyClient('20260001', [
        'daily-report:olduser',
        'prefs:v1',
    ])
    const result = await writeDailyReport(client, normalizePayload(rawPayload()))
    assert.equal(result.written, true)
    assert.equal(result.key, 'daily-report:20260001')
    // 只写一个日报键，且是新的固定键。
    assert.ok(store.has('daily-report:20260001'))
    assert.equal(typeof store.get('daily-report:20260001'), 'string')
    // 旧的日报键被清理，非日报键（prefs:v1）不动。
    assert.deepEqual(deleted, ['daily-report:olduser'])
    assert.ok(store.has('prefs:v1'))
})

test('日报写入：未登录时不写任何键', async () => {
    const {client, store} = fakeDailyClient(null)
    const result = await writeDailyReport(client, normalizePayload(rawPayload()))
    assert.equal(result.written, false)
    assert.ok(result.reason && result.reason.length > 0)
    assert.equal(store.size, 0)
})

test('日报写入：重复刷新仍只有一个日报键（不堆积）', async () => {
    const {client, store} = fakeDailyClient('20260001')
    await writeDailyReport(client, normalizePayload(rawPayload()))
    await writeDailyReport(client, normalizePayload(rawPayload()))
    await writeDailyReport(client, normalizePayload(rawPayload()))
    const reportKeys = [...store.keys()].filter(k => k.startsWith('daily-report:'))
    assert.deepEqual(reportKeys, ['daily-report:20260001'])
})

test('提醒：随公开数据规范化，旧版数据为空', () => {
    const payload = normalizePayload({
        generated_at: '2026-12-19T01:00:00+08:00',
        notices: [
            {id: 'n1', text: '去设置勾选插件来源', mode: 'once', fingerprint: 'fp1'},
            {id: 'n2', text: '每次都弹', mode: 'every', fingerprint: 'fp2'},
            {id: 'n3', text: '', mode: 'once', fingerprint: 'fp3'},
            {id: 'n4', text: '模式非法', mode: 'weird', fingerprint: ''},
        ],
    })
    assert.deepEqual(payload.notices, [
        {id: 'n1', text: '去设置勾选插件来源', mode: 'once', fingerprint: 'fp1'},
        {id: 'n2', text: '每次都弹', mode: 'every', fingerprint: 'fp2'},
    ])
    assert.deepEqual(normalizePayload({}).notices, [])
})

test('校区筛选：邯郸/枫林/江湾/张江四校区三态筛选', () => {
    const data = normalizePayload({
        generated_at: '2026-12-24T09:00:00+08:00',
        groups: [{
            title: '全部活动',
            events: [
                {article_key: 'a', title: '邯郸讲座', campus: '邯郸校区', deadline: '2026-12-30'},
                {article_key: 'b', title: '枫林讲座', campus: '枫林校区', deadline: '2026-12-30'},
                {article_key: 'c', title: '江湾讲座', campus: '江湾校区', deadline: '2026-12-30'},
                {article_key: 'd', title: '张江讲座', campus: '张江校区', deadline: '2026-12-30'},
                {article_key: 'e', title: '线上讲座', campus: '', deadline: '2026-12-30'},
            ],
        }],
    })
    assert.deepEqual(data.taxonomy.campuses.slice(0, 4), ['邯郸校区', '枫林校区', '江湾校区', '张江校区'])
    const noFavorites = new Set<string>()
    assert.deepEqual(keys(runFilter(data, browse({
        selection: {kinds: {}, categories: {}, disciplines: {}, campuses: {'枫林校区': 1}},
    }), noFavorites)), ['b'])
    assert.deepEqual(keys(runFilter(data, browse({
        selection: {kinds: {}, categories: {}, disciplines: {}, campuses: {'邯郸校区': 1, '江湾校区': 1}},
    }), noFavorites)), ['a', 'c'])
    assert.deepEqual(keys(runFilter(data, browse({
        selection: {kinds: {}, categories: {}, disciplines: {}, campuses: {'张江校区': 2}},
    }), noFavorites)).sort(), ['a', 'b', 'c', 'e'])
    assert.deepEqual(keys(runFilter(data, browse({q: '枫林'}), noFavorites)), ['b'])
})

test('上次打开后新增：按 created_at 重算 is_new 与计数', () => {
    const data = normalizePayload({
        generated_at: '2026-12-24T18:00:00+08:00',
        groups: [{
            title: '全部活动',
            events: [
                {article_key: 'old', title: '上次打开前收集', created_at: '2026-12-24T08:00:00+08:00', is_new: true, deadline: '2026-12-30'},
                {article_key: 'fresh', title: '上次打开后收集', created_at: '2026-12-24T15:00:00+08:00', is_new: false, deadline: '2026-12-30'},
                {article_key: 'legacy', title: '旧数据无入库时间', is_new: true, deadline: '2026-12-30'},
            ],
        }],
    })
    const since = '2026-12-24T12:00:00+08:00'
    const recalculated = applyNewSince(data, since)
    const byKey = new Map(recalculated.groups[0].events.map(event => [event.article_key, event.is_new]))
    assert.equal(byKey.get('old'), false)
    assert.equal(byKey.get('fresh'), true)
    assert.equal(byKey.get('legacy'), true)
    assert.equal(recalculated.new_count, 2)
    assert.equal(activeTotals(recalculated, NOW).newCount, 2)
    assert.equal(applyNewSince(data, '无效时间'), data)
})
