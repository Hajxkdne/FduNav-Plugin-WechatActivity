/**
 * 纯本地推荐算法：根据用户档案和公众号公开受众标签给活动打分。
 *
 * 约束：
 * - 只使用院系/学历/专业/年级/校区与账号受众标签；不使用性别。
 * - 档案为空或不可用时，不产生任何推荐，调用方回退普通浏览。
 * - 结果确定、无随机、无网络、无外部状态。
 * - “只看推荐”是推荐标记的子集；普通推荐排序不会删除任何活动。
 */
import type {ActivityAccount, ActivityEvent, ActivityPayload, RecommendationInfo} from './core'
import {
    EDUCATION_LEVEL_LABELS,
    disciplineForDepartment,
    isUsableProfile,
    type AccountAudience,
    type EducationLevelValue,
    type UserProfile,
} from './profile'

export type AudienceMatchState = 'general' | 'matched' | 'partial' | 'unknown' | 'conflict'

export interface EventRecommendation extends RecommendationInfo {
    /** 账号受众与档案的关系；用于调试、测试和解释。 */
    audience: AudienceMatchState
}

/** 各信号的分值；阈值保证任一具体信号（学科/专业/院系/校区/学历/年级/受众）可单独触发推荐。 */
export const RECOMMENDATION_SCORES = {
    audienceMatched: 60,
    audiencePartial: 32,
    discipline: 30,
    majorFull: 45,
    majorToken: 34,
    departmentFull: 34,
    departmentToken: 30,
    /** 活动的 AI 院系标签直接包含档案院系：比标题/摘要里的文本命中更强。 */
    eventDepartment: 40,
    campus: 30,
    educationLevel: 30,
    grade: 30,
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
    index: AccountIndex,
): EventRecommendation {
    if (!isUsableProfile(profile)) {
        return {recommended: false, score: 0, reasons: [], audience: 'general'}
    }

    const audience = eventAudience(event, profile, index)
    if (audience === 'conflict') {
        // 发布账号明确只面向其他受众：不进入“只看推荐”，但在普通排序中仍保留。
        return {recommended: false, score: 0, reasons: [], audience}
    }

    const useStudentFields = profile.identity !== 'staff'
    const haystack = eventHaystack(event)
    const disciplines = eventDisciplines(event)
    let score = 0
    const reasons: string[] = []
    const add = (points: number, reason: string) => {
        score += points
        if (reason && !reasons.includes(reason)) reasons.push(reason)
    }

    if (audience === 'matched') add(RECOMMENDATION_SCORES.audienceMatched, '公众号受众匹配')
    else if (audience === 'partial') add(RECOMMENDATION_SCORES.audiencePartial, '公众号受众部分匹配')

    if (profile.department) {
        const discipline = disciplineForDepartment(profile.department)
        if (discipline !== '其他' && disciplines.has(discipline)) {
            add(RECOMMENDATION_SCORES.discipline, `学科方向匹配：${discipline}`)
        }

        const department = profile.department.trim()
        const tagged = event.departments.some(value => value.trim() === department)
        if (tagged) {
            // 活动的院系标签直接命中档案院系，作为强正向信号；不匹配也不产生冲突。
            add(RECOMMENDATION_SCORES.eventDepartment, `活动院系匹配：${profile.department}`)
        } else {
            // 没有精确标签时退回标题/摘要等文本命中，避免与上面的标签信号重复计分。
            const departmentNeedle = compact(profile.department)
            if (haystack.includes(departmentNeedle)) {
                add(RECOMMENDATION_SCORES.departmentFull, `院系相关：${profile.department}`)
            } else {
                const alias = departmentAliases(profile.department)
                    .slice(1)
                    .find(value => haystack.includes(compact(value)))
                if (alias) add(RECOMMENDATION_SCORES.departmentToken, `院系相关：${profile.department}`)
            }
        }
    }

    if (useStudentFields && profile.major) {
        const majorNeedle = compact(profile.major)
        if (haystack.includes(majorNeedle)) {
            add(RECOMMENDATION_SCORES.majorFull, `专业相关：${profile.major}`)
        } else {
            const alias = majorAliases(profile.major)
                .slice(1)
                .find(value => haystack.includes(compact(value)))
            if (alias) add(RECOMMENDATION_SCORES.majorToken, `专业相关：${profile.major}`)
        }
    }

    if (profile.campus && campusAliases(profile.campus).some(value => haystack.includes(compact(value)))) {
        add(RECOMMENDATION_SCORES.campus, `校区相关：${profile.campus}`)
    }

    if (useStudentFields && profile.educationLevel) {
        const keywords = compactList(EDUCATION_KEYWORDS[profile.educationLevel])
        let matchesLevel = keywords.some(keyword => haystack.includes(keyword))
        if (!matchesLevel && profile.educationLevel !== 'undergraduate') {
            const otherTerms = OTHER_GRADUATE_TERMS[profile.educationLevel]
            matchesLevel = haystack.includes('研究生')
                && !otherTerms.some(term => haystack.includes(term))
        }
        if (matchesLevel) {
            add(RECOMMENDATION_SCORES.educationLevel,
                `学历阶段相关：${EDUCATION_LEVEL_LABELS[profile.educationLevel]}`)
        }
    }

    if (useStudentFields && profile.grade !== null) {
        const grade = String(profile.grade)
        if (haystack.includes(`${grade}级`) || haystack.includes(`${grade}年入学`)) {
            add(RECOMMENDATION_SCORES.grade, `年级相关：${grade}级`)
        }
    }

    return {
        recommended: score >= RECOMMENDATION_THRESHOLD,
        score,
        reasons,
        audience,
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
