/**
 * 撸猫的规则（纯逻辑，不碰界面）：
 * 手指在猫身上划 → 攒「呼噜」；每只猫有一个最喜欢的部位和一个不让碰的部位。
 * 距离单位是「猫图宽度」的倍数，所以不同屏幕手感一样。
 */

const GOAL = 100
const PER_WIDTH = 15 // 划过一个图宽涨多少：从头顺到屁股约 0.85 个图宽，八九下摸满
const FAVORITE_BONUS = 1.7
const FAST_SPEED = 4 // 每秒超过 4 个图宽算乱搓
const FAST_FACTOR = 0.35
const MAX_STEP = 0.6 // 单次移动最多算这么多，防止手指跳一下就涨一大截
const GRUMP_COST = 6
const GRUMP_COOLDOWN = 1500

const ZONE_LABEL = { head: '头', back: '背', rump: '屁股', tail: '尾巴', paws: '爪爪' }
const FAVORITE_LINES = {
  head: '挠挠头最舒服～',
  back: '顺着背摸，呼噜呼噜～',
  rump: '拍拍屁股，尾巴都翘起来了'
}
const GRUMP_LINES = {
  tail: '尾巴不可以！',
  paws: '爪爪不给摸',
  rump: '屁股不许碰！'
}
const FAST_LINE = '慢一点，顺着毛摸'

function hashStr(s) {
  let h = 2166136261
  const str = String(s || 'cat')
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 同一只猫每次都一样：最喜欢哪里、哪里不让碰 */
function preferencesOf(seed) {
  const h = hashStr(seed)
  const favorite = ['head', 'back', 'rump'][h % 3]
  const picky = ['tail', 'paws', 'rump'].filter((z) => z !== favorite)
  return { favorite, sensitive: picky[(h >>> 4) % picky.length] }
}

function createSession(seed) {
  return { ...preferencesOf(seed), progress: 0, done: false, foundFavorite: false, lastGrumpAt: 0, grumps: 0 }
}

/**
 * 手指挪了一下。
 * @param zone 手指落在哪个部位（'' = 摸空了）
 * @param dist 这一下挪了多少个图宽
 * @param dt   距上一下多少毫秒
 * @returns {{ progress:number, reaction:''|'purr'|'favorite'|'grump'|'fast'|'done', line:string }}
 */
function stroke(session, { zone, dist, dt, now }) {
  const out = { progress: session.progress, reaction: '', line: '' }
  if (session.done || !zone) return out
  const t = now || Date.now()
  if (zone === session.sensitive) {
    if (t - session.lastGrumpAt >= GRUMP_COOLDOWN) {
      session.lastGrumpAt = t
      session.grumps += 1
      session.progress = Math.max(0, session.progress - GRUMP_COST)
      out.progress = session.progress
      out.reaction = 'grump'
      out.line = GRUMP_LINES[zone] || '这里不行！'
    }
    return out
  }
  const d = Math.min(Math.max(0, Number(dist) || 0), MAX_STEP)
  if (!d) return out
  const speed = dt > 0 ? d / (dt / 1000) : 0
  const fast = speed > FAST_SPEED
  const favorite = zone === session.favorite
  session.progress = Math.min(GOAL, session.progress + d * PER_WIDTH * (favorite ? FAVORITE_BONUS : 1) * (fast ? FAST_FACTOR : 1))
  out.progress = session.progress
  if (session.progress >= GOAL) {
    session.done = true
    out.reaction = 'done'
  } else if (fast) {
    out.reaction = 'fast'
    out.line = FAST_LINE
  } else if (favorite && !session.foundFavorite) {
    session.foundFavorite = true
    out.reaction = 'favorite'
    out.line = FAVORITE_LINES[zone] || ''
  } else {
    out.reaction = 'purr'
  }
  return out
}

module.exports = { GOAL, ZONE_LABEL, preferencesOf, createSession, stroke }
