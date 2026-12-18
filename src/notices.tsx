import {useCallback, useEffect, useState} from 'react'
import type {DataClient} from './api'
import type {AdminNotice} from './core'

const SEEN_KEY = 'wechat-activity:notices-seen:v1'
const MAX_SEEN = 200

type SeenMap = Record<string, number>

interface Props {
    client: DataClient
    notices: AdminNotice[]
}

/**
 * 管理端与插件显示同一批提醒（随 activities.json 发布）。
 * once：点「知道了」才记指纹；没点则下次打开仍会弹。every：每次打开都弹。
 * 已读记录是单个固定键的覆盖写，超过上限只保留最近的指纹，不会堆积数据垃圾。
 */
export function NoticeBanners({client, notices}: Props) {
    const [seen, setSeen] = useState<SeenMap>({})

    useEffect(() => {
        let alive = true
        void client.storage.get<SeenMap>(SEEN_KEY).then(value => {
            if (alive && value && typeof value === 'object' && !Array.isArray(value)) setSeen(value)
        }).catch(() => {})
        return () => { alive = false }
    }, [client])

    const dismiss = useCallback((fingerprint: string) => {
        setSeen(previous => {
            const next: SeenMap = {...previous, [fingerprint]: Date.now()}
            const keys = Object.keys(next)
            if (keys.length > MAX_SEEN) {
                keys.sort((a, b) => next[a] - next[b])
                for (const key of keys.slice(0, keys.length - MAX_SEEN)) delete next[key]
            }
            void client.storage.set(SEEN_KEY, next).catch(() => {})
            return next
        })
    }, [client])

    const shown = notices.filter(notice =>
        notice.text && notice.fingerprint &&
        (notice.mode === 'every' || !seen[notice.fingerprint])
    )
    if (!shown.length) return null

    return <div className="notice-banners">
        {shown.map(notice => (
            <div className="banner banner-notice" key={notice.id || notice.fingerprint} role="status">
                <span>{notice.text}</span>
                <button type="button" className="text-button" onClick={() => dismiss(notice.fingerprint)}>知道了</button>
            </div>
        ))}
    </div>
}
