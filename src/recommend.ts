/**
 * 纯本地推荐算法：只按「学生所在学院 → 活动院系」匹配给出推荐。
 *
 * 约束：
 * - 唯一信号是档案院系与活动 departments 标签的匹配（精确或去后缀别名）；
 *   校区/学科/专业/学历/年级/公众号受众一律不参与，避免“同校区就推荐”这种过泛理由。
 * - 档案为空或不可用时，不产生任何推荐，调用方回退普通浏览。
 * - 结果确定、无随机、无网络、无外部状态。
 * - “只看推荐”是推荐标记的子集；普通推荐排序不会删除任何活动。
 */
import type {ActivityAccount, ActivityEvent, ActivityPayload, RecommendationInfo} from './core'
import {isUsableProfile, type AccountAudience, type EducationLevelValue, type UserProfile} from './profile'

export type AudienceMatchState = 'general' | 'matched' | 'partial' | 'unknown' | 'conflict'

export interface EventRecommendation extends RecommendationInfo {
    /** 账号受众与档案的关系；用于调试、测试和解释。 */
    audience: AudienceMatchState
}

/** 只按学院推荐：活动院系标签精确命中档案院系，或其去后缀别名命中。 */
export const RECOMMENDATION_SCORES = {
    eventDepartmentFull: 40,
    eventDepartmentAlias: 32,
} as const

export const RECOMMENDATION_THRESHOLD = 30

type AccountIndex = ReadonlyMap<string, readonly ActivityAccount[]>

const DEPARTMENT_SUFFIXES = ['学院', '学系', '部', '学堂', '系']
const MAJOR_STOPWORDS = new Set([
    '技术', '科学', '工程', '管理', '应用', '研究', '创新', '专业', '大类', '方向', '基础', '系统',
])

const EDUCATION_KEYWORDS: Record<EducationLevelValue, readonly string[]> = {
    undergraduate: ['本科生', '本科', '大一', '大二', '大三', '大四'],
    master: ['硕士研究生', '硕士', '研一', '研二', '研三'],
    doctoral: ['博士研究生', '博士生', '博士', '直博', '硕博连读'],
}

/** “研究生”是硕士/博士共用的泛称；只有当文本没有明确指向另一学历阶段时才采用。 */
const OTHER_GRADUATE_TERMS: Record<'master' | 'doctoral', readonly string[]> = {
    master: ['博士', '直博', '硕博连读'],
    doctoral: ['硕士', '本科'],
}

function compact(value: string): string {
    return value.toLowerCase().replace(/\s+/g, '')
}

function compactList(values: readonly string[]): string[] {
    return values.map(compact).filter(Boolean)
}

/** 院系全称与去掉“学院/学系/系/部/学堂”后的短名。 */
export function departmentAliases(department: string): string[] {
    const raw = department.trim()
    if (!raw) return []
    const aliases = [raw]
    for (const suffix of DEPARTMENT_SUFFIXES) {
        if (!raw.endsWith(suffix)) continue
        const base = raw.slice(0, -suffix.length)
        if (base.length >= 2) {
            aliases.push(base)
            break
        }
    }
    return [...new Set(aliases)]
}

/** 专业全称、去掉“专业”后缀的名称，以及按“与/和/及/、”等拆出的非泛化词。 */
export function majorAliases(major: string): string[] {
    const raw = major.trim()
    if (!raw) return []
    const withoutSuffix = raw.replace(/专业$/u, '').trim()
    const aliases = [raw]
    if (withoutSuffix && withoutSuffix !== raw) aliases.push(withoutSuffix)
    for (const part of withoutSuffix.split(/[与和及、\/\\,，;；()（）\s]+/u)) {
        const token = part.trim()
        if (token.length < 2 || token === raw || MAJOR_STOPWORDS.has(token)) continue
        aliases.push(token)
    }
    return [...new Set(aliases)]
}

function campusAliases(campus: string): string[] {
    const raw = campus.trim()
    if (!raw) return []
    const aliases = [raw]
    if (raw.endsWith('校区')) {
        const base = raw.slice(0, -2)
        if (base.length >= 2) aliases.push(base)
    }
    return [...new Set(aliases)]
}

function eventHaystack(event: ActivityEvent): string {
    return compact([
        event.title,
        event.summary,
        event.location,
        event.category,
        event.discipline,
        event.registration_method,
        event.fee,
        ...event.sources,
        ...event.tags.kinds,
        ...event.tags.categories,
        ...event.tags.disciplines,
        ...event.departments,
    ].join(' '))
}

function eventDisciplines(event: ActivityEvent): Set<string> {
    return new Set([event.discipline, ...event.tags.disciplines].map(value => value.trim()).filter(Boolean))
}

/** 判断单个公众号的受众标签与档案的关系（维度间 AND，同维度 OR，空数组不限）。 */
export function matchAudience(audience: AccountAudience, profile: UserProfile): AudienceMatchState {
    const useStudentFields = profile.identity !== 'staff'
    let restricted = false
    let matched = 0
    let unknown = 0
    let conflict = false

    function check(
        targets: readonly (string | number)[],
        profileValue: string | number | null,
        equals: (a: string, b: string) => boolean = (a, b) => a === b,
    ) {
        if (!targets.length) return
        restricted = true
        if (profileValue === '' || profileValue === null) {
            unknown++
            return
        }
        const value = String(profileValue)
        if (targets.some(target => equals(String(target), value))) matched++
        else conflict = true
    }

    check(audience.departments, profile.department)
    check(audience.educationLevels, useStudentFields ? profile.educationLevel : '')
    check(audience.campuses, profile.campus)
    check(audience.majors, useStudentFields ? profile.major : '', (a, b) => compact(a) === compact(b))
    check(audience.grades, useStudentFields ? profile.grade : null)

    if (conflict) return 'conflict'
    if (!restricted) return 'general'
    if (matched > 0) return unknown > 0 ? 'partial' : 'matched'
    return 'unknown'
}

function aggregateAudience(states: readonly AudienceMatchState[]): AudienceMatchState {
    if (!states.length) return 'unknown'
    if (states.includes('matched')) return 'matched'
    if (states.includes('partial')) return 'partial'
    if (states.includes('general')) return 'general'
    if (states.includes('unknown')) return 'unknown'
    return 'conflict'
}

function eventAudience(
    event: ActivityEvent,
    profile: UserProfile,
    index: AccountIndex,
): AudienceMatchState {
    const states: AudienceMatchState[] = []
    for (const source of event.sources) {
        const accounts = index.get(source)
        if (!accounts || !accounts.length) {
            states.push('unknown')
            continue
        }
        for (const account of accounts) states.push(matchAudience(account.audience, profile))
    }
    return aggregateAudience(states)
}

export function createAccountIndex(accounts: readonly ActivityAccount[]): AccountIndex {
    const index = new Map<string, ActivityAccount[]>()
    for (const account of accounts) {
        if (!account.name) continue
        const existing = index.get(account.name)
        if (existing) existing.push(account)
        else index.set(account.name, [account])
    }
    return index
}

function recommendWithIndex(
    event: ActivityEvent,
    profile: UserProfile,
    _index: AccountIndex,
): EventRecommendation {
    // 只按学院推荐：档案不可用时回退普通浏览。
    if (!isUsableProfile(profile) || !profile.department) {
        return {recommended: false, score: 0, reasons: [], audience: 'general'}
    }

    const department = compact(profile.department)
    const aliases = departmentAliases(profile.department).map(compact)
    let score = 0
    let reason = ''

    for (const raw of event.departments) {
        const tag = compact(raw)
        if (!tag) continue
        if (tag === department) {
            score = RECOMMENDATION_SCORES.eventDepartmentFull
            reason = `活动院系匹配：${profile.department}`
            break
        }
        if (aliases.some(alias => alias === tag)) {
            // 去后缀别名命中（如「数学科学学院」↔「数学科学」），弱于全名。
            if (score < RECOMMENDATION_SCORES.eventDepartmentAlias) {
                score = RECOMMENDATION_SCORES.eventDepartmentAlias
                reason = `活动院系相关：${profile.department}`
            }
        }
    }

    return {
        recommended: score >= RECOMMENDATION_THRESHOLD,
        score,
        reasons: reason ? [reason] : [],
        audience: 'general',
    }
}

/** 单个活动的推荐结果；便于测试和解释。 */
export function recommendEvent(
    event: ActivityEvent,
    profile: UserProfile,
    accounts: readonly ActivityAccount[] = [],
): EventRecommendation {
    return recommendWithIndex(event, profile, createAccountIndex(accounts))
}

/**
 * 为整个 payload 计算推荐表（键为规范化后的事件对象本身）。
 * 档案不可用时返回空表，调用方据此回退普通浏览。
 */
export function buildRecommendationMap(
    payload: ActivityPayload,
    profile: UserProfile | null | undefined,
): Map<ActivityEvent, EventRecommendation> {
    const result = new Map<ActivityEvent, EventRecommendation>()
    if (!profile || !isUsableProfile(profile)) return result
    const index = createAccountIndex(payload.accounts)
    for (const group of payload.groups) {
        for (const event of group.events) {
            result.set(event, recommendWithIndex(event, profile, index))
        }
    }
    return result
}
