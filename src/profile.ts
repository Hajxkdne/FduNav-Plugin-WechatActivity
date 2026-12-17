/**
 * FduNav 消息偏好与公众号受众标签的纯函数模块。
 *
 * 这里只保留推荐所需的字段：身份、院系、学历阶段、入学年级、专业、校区。
 * 性别不进入本模块的数据结构，也不参与任何匹配；用户档案只在插件内存中使用，
 * 不写入 storage，也不会随网络请求发送。
 *
 * 院系/学历/校区枚举直接复用随包携带的 FduNav 共享定义，避免与宿主漂移。
 */
import {
    campusOptions,
    departments,
    educationLevelOptions,
    identityOptions,
} from '../vendor/fdunav/src/shared/message-preferences'

export type IdentityValue = typeof identityOptions[number]['value']
export type Identity = IdentityValue | ''
export type EducationLevelValue = typeof educationLevelOptions[number]['value']
export type EducationLevel = EducationLevelValue | ''
export type Discipline = '理工' | '文社' | '医科' | '综合' | '其他'

export const IDENTITY_LABELS: Record<IdentityValue, string> = {
    student: '学生',
    staff: '教职员工',
}

export const EDUCATION_LEVEL_LABELS: Record<EducationLevelValue, string> = {
    undergraduate: '本科生',
    master: '硕士研究生',
    doctoral: '博士研究生',
}

export const KNOWN_DEPARTMENTS: readonly string[] = departments
export const KNOWN_CAMPUSES: readonly string[] = campusOptions

const DEPARTMENT_SET = new Set<string>(departments)
const CAMPUS_SET = new Set<string>(campusOptions)
const IDENTITY_ALIASES = new Map<string, IdentityValue>(
    identityOptions.flatMap(option => [
        [option.value, option.value] as const,
        [option.label, option.value] as const,
    ]),
)
const EDUCATION_ALIASES = new Map<string, EducationLevelValue>(
    educationLevelOptions.flatMap(option => [
        [option.value, option.value] as const,
        [option.label, option.value] as const,
    ]),
)

/** 用户档案（刻意不包含 gender）。 */
export interface UserProfile {
    identity: Identity
    department: string
    educationLevel: EducationLevel
    grade: number | null
    major: string
    campus: string
}

/**
 * 公众号面向的受众标签。
 * 空数组表示该维度“不限”；维度之间是 AND 关系，同一维度内是 OR 关系。
 */
export interface AccountAudience {
    departments: string[]
    educationLevels: EducationLevelValue[]
    campuses: string[]
    majors: string[]
    grades: number[]
}

export function emptyProfile(): UserProfile {
    return {identity: '', department: '', educationLevel: '', grade: null, major: '', campus: ''}
}

export function emptyAudience(): AccountAudience {
    return {departments: [], educationLevels: [], campuses: [], majors: [], grades: []}
}

export function isGeneralAudience(audience: AccountAudience): boolean {
    return !audience.departments.length
        && !audience.educationLevels.length
        && !audience.campuses.length
        && !audience.majors.length
        && !audience.grades.length
}

function record(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown> : null
}

function trimmed(value: unknown, limit: number): string {
    return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}

function cleanStrings(value: unknown, limit = 64, itemLimit = 200): string[] {
    if (!Array.isArray(value)) return []
    const out: string[] = []
    for (const item of value.slice(0, limit)) {
        const text = trimmed(item, itemLimit)
        if (text && !out.includes(text)) out.push(text)
    }
    return out
}

function cleanAllowed(value: unknown, allowed: ReadonlySet<string>): string[] {
    return cleanStrings(value).filter(item => allowed.has(item))
}

function cleanEducationLevels(value: unknown): EducationLevelValue[] {
    if (!Array.isArray(value)) return []
    const out: EducationLevelValue[] = []
    for (const item of value.slice(0, 64)) {
        const text = trimmed(item, 40)
        const level = EDUCATION_ALIASES.get(text)
        if (level && !out.includes(level)) out.push(level)
    }
    return out
}

function cleanGrade(value: unknown): number | null {
    let year: number
    if (typeof value === 'number') year = value
    else if (typeof value === 'string' && /^\d{4}$/.test(value.trim())) year = Number(value.trim())
    else return null
    if (!Number.isInteger(year) || year < 1900 || year > 2100) return null
    return year
}

function cleanGrades(value: unknown): number[] {
    if (!Array.isArray(value)) return []
    const out: number[] = []
    for (const item of value.slice(0, 64)) {
        if (typeof item === 'boolean') continue
        const year = cleanGrade(item)
        if (year !== null && !out.includes(year)) out.push(year)
    }
    return out.sort((a, b) => a - b)
}

/** 规范化宿主返回的 messagePreferences；缺失/损坏字段回退为空，未知枚举被丢弃。 */
export function normalizeProfile(raw: unknown): UserProfile {
    const input = record(raw) ?? {}
    const identity = IDENTITY_ALIASES.get(trimmed(input.identity, 40)) ?? ''
    const departmentText = trimmed(input.department, 200)
    const educationLevel = EDUCATION_ALIASES.get(trimmed(input.educationLevel, 40)) ?? ''
    const campusText = trimmed(input.campus, 40)
    return {
        identity,
        department: DEPARTMENT_SET.has(departmentText) ? departmentText : '',
        educationLevel,
        grade: cleanGrade(input.grade),
        major: trimmed(input.major, 100),
        campus: CAMPUS_SET.has(campusText) ? campusText : '',
    }
}

/**
 * 规范化公众号受众标签；兼容缺失/部分字段和 snake_case 的 education_levels。
 * 与采集端的公开契约保持一致：未知院系/校区/学历被忽略，年级按入学年份排序去重。
 */
export function normalizeAudience(raw: unknown): AccountAudience {
    const input = record(raw) ?? {}
    return {
        departments: cleanAllowed(input.departments, DEPARTMENT_SET),
        educationLevels: cleanEducationLevels(input.educationLevels ?? input.education_levels),
        campuses: cleanAllowed(input.campuses, CAMPUS_SET),
        majors: cleanStrings(input.majors),
        grades: cleanGrades(input.grades),
    }
}

/**
 * 是否有可用于推荐的档案。
 * - 学生（或身份未知）：至少要有院系/学历/专业/年级之一；只有默认校区不视为可用，
 *   因为 FduNav 未填写偏好时会返回“学生 + 邯郸校区”的默认值。
 * - 教职员工：不假设学生字段，院系或校区任一可用即可；否则回退普通浏览。
 */
export function isUsableProfile(profile: UserProfile): boolean {
    if (profile.identity === 'staff') return Boolean(profile.department || profile.campus)
    return Boolean(profile.department || profile.educationLevel || profile.major || profile.grade !== null)
}

/** 只输出当前存在的档案字段；不包含性别。 */
export function profileSummary(profile: UserProfile): string[] {
    const labels: string[] = []
    if (profile.identity) labels.push(IDENTITY_LABELS[profile.identity])
    if (profile.department) labels.push(profile.department)
    if (profile.educationLevel) labels.push(EDUCATION_LEVEL_LABELS[profile.educationLevel])
    if (profile.grade !== null) labels.push(`${profile.grade}级`)
    if (profile.major) labels.push(profile.major)
    if (profile.campus) labels.push(profile.campus)
    return labels
}

/**
 * 院系 → 活动学科（与采集端 taxonomy.disciplines 对齐）。
 * 医科院系归“医科”，文社/经管/法学归“文社”，跨学科/公共教学单位归“综合”，
 * 未知院系归“其他”。
 */
export const DEPARTMENT_DISCIPLINE_MAP: Record<string, Discipline> = {
    '马克思主义学院': '文社',
    '中国语言文学系': '文社',
    '外国语言文学学院': '文社',
    '新闻学院': '文社',
    '历史学系': '文社',
    '哲学学院': '文社',
    '国际关系与公共事务学院': '文社',
    '数学科学学院': '理工',
    '物理学系': '理工',
    '化学系': '理工',
    '法学院': '文社',
    '核科学与技术系': '理工',
    '高分子科学系': '理工',
    '旅游学系': '文社',
    '文物与博物馆学系': '文社',
    '国际金融学院': '文社',
    '经济学院': '文社',
    '管理学院': '文社',
    '生命科学学院': '理工',
    '社会发展与公共政策学院': '文社',
    '环境科学与工程系': '理工',
    '体育教学部': '综合',
    '国际文化交流学院': '文社',
    '大数据学院': '理工',
    '相辉学堂': '综合',
    '基础医学院': '医科',
    '公共卫生学院': '医科',
    '药学院': '医科',
    '护理学院': '医科',
    '口腔医学院': '医科',
    '法医学与法庭科学学院': '医科',
    '临床医学院': '医科',
    '生物技术学院': '医科',
    '大气与海洋科学系': '理工',
    '集成电路与微纳电子创新学院': '理工',
    '计算与智能创新学院': '理工',
    '生物医学工程与技术创新学院': '医科',
    '智能机器人与先进制造创新学院': '理工',
    '智能材料与未来能源创新学院': '理工',
    '未来信息创新学院': '理工',
}

export function disciplineForDepartment(department: string): Discipline {
    return DEPARTMENT_DISCIPLINE_MAP[department.trim()] ?? '其他'
}
