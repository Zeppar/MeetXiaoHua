/**
 * 埋点：小程序攒一批事件发过来（action: track），存进集合 events。
 * 管理员用 action: funnelStats 看漏斗、渠道和留存（需在 ADMIN_OPENIDS 里）。
 * 事件清单见 docs/analytics.md。
 */
const DAY_MS = 24 * 60 * 60 * 1000
const CN_OFFSET_MS = 8 * 60 * 60 * 1000
const MAX_BATCH = 30

/** 漏斗：从打开到分享，每一步有多少人走到 */
const FUNNEL = [
  ['app_open', '打开小程序'],
  ['camera_shot', '拍照 / 选图'],
  ['matting_ok', '抠图成功'],
  ['card_saved', '保存第一只猫'],
  ['room_unlocked', '第二只猫（解锁小屋）'],
  ['postcard_open', '看到第一张明信片'],
  ['share', '分享出去']
]

/** 按北京时间算第几天，留存要按自然日 */
function dayNo(at) {
  return Math.floor((at + CN_OFFSET_MS) / DAY_MS)
}

function cleanProps(props) {
  const out = {}
  if (!props || typeof props !== 'object') return out
  Object.keys(props).slice(0, 8).forEach((key) => {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/.test(key)) return
    const v = props[key]
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = v
    else if (typeof v === 'boolean') out[key] = v
    else if (typeof v === 'string') out[key] = v.slice(0, 40)
  })
  return out
}

function cleanChannel(ch) {
  return String(ch || '').replace(/[^\w-]/g, '').slice(0, 32)
}

async function track(db, openid, { events } = {}) {
  if (!openid || !Array.isArray(events) || !events.length) return { ok: true, saved: 0 }
  const now = Date.now()
  const rows = events.slice(0, MAX_BATCH)
    .filter((e) => e && /^[a-z][a-z0-9_]{1,39}$/.test(String(e.name || '')))
    .map((e) => {
      // 手机时间不可信：太离谱的用服务器时间
      const t = Number(e.at)
      const at = Number.isFinite(t) && t <= now + 60 * 1000 && t >= now - 30 * DAY_MS ? Math.floor(t) : now
      return {
        _openid: openid,
        name: e.name,
        props: cleanProps(e.props),
        ch: cleanChannel(e.ch || (e.props && e.props.firstCh)),
        scene: Number(e.scene) || 0,
        at,
        dayNo: dayNo(at),
        receivedAt: now
      }
    })
  if (!rows.length) return { ok: true, saved: 0 }
  await Promise.all(rows.map((data) => db.collection('events').add({ data })))
  return { ok: true, saved: rows.length }
}

function pct(n, d) {
  return d ? Math.round((n / d) * 1000) / 10 : 0
}

/**
 * 最近 N 天的漏斗、渠道和留存。
 * 新用户 = 窗口内第一次出现 first_open 的人；渠道 = 这个人第一次带进来的 ch。
 */
async function funnelStats(db, { days = 7 } = {}) {
  const span = Math.max(1, Math.min(60, Math.floor(Number(days) || 7)))
  const since = Date.now() - span * DAY_MS
  const $ = db.command.aggregate
  const { list = [] } = await db.collection('events').aggregate()
    .match({ at: db.command.gte(since) })
    .group({
      _id: '$_openid',
      names: $.addToSet('$name'),
      days: $.addToSet('$dayNo'),
      chs: $.addToSet('$ch'),
      first: $.min('$at')
    })
    .limit(20000)
    .end()

  const channelOf = (u) => (u.chs || []).find(Boolean) || '自然流量'
  const reached = (u, name) => (u.names || []).indexOf(name) >= 0

  const funnel = FUNNEL.map(([name, label]) => ({ name, label, users: list.filter((u) => reached(u, name)).length }))
  funnel.forEach((step, i) => {
    step.ofFirst = pct(step.users, funnel[0].users)
    step.ofPrev = i ? pct(step.users, funnel[i - 1].users) : 100
  })

  const byChannel = {}
  list.forEach((u) => {
    const ch = channelOf(u)
    const row = byChannel[ch] || (byChannel[ch] = { channel: ch, users: 0, saved: 0, unlocked: 0, shared: 0 })
    row.users++
    if (reached(u, 'card_saved')) row.saved++
    if (reached(u, 'room_unlocked')) row.unlocked++
    if (reached(u, 'share')) row.shared++
  })
  const channels = Object.values(byChannel)
    .map((r) => ({ ...r, savedRate: pct(r.saved, r.users) }))
    .sort((a, b) => b.users - a.users)

  // 留存：只算已经过了 1 / 7 天的新用户，不然刚来的人会把比例拉低
  const today = dayNo(Date.now())
  const fresh = list.filter((u) => reached(u, 'first_open'))
  const cohort = (k) => fresh.filter((u) => dayNo(u.first) + k <= today)
  const back = (k) => cohort(k).filter((u) => (u.days || []).indexOf(dayNo(u.first) + k) >= 0).length
  const retention = {
    newUsers: fresh.length,
    d1: { cohort: cohort(1).length, back: back(1), rate: pct(back(1), cohort(1).length) },
    d7: { cohort: cohort(7).length, back: back(7), rate: pct(back(7), cohort(7).length) }
  }

  return { days: span, activeUsers: list.length, funnel, channels, retention }
}

module.exports = { track, funnelStats, FUNNEL }
