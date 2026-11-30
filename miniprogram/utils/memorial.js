/**
 * 纪念模式与「两种时间」
 * - 记录时间（createdAt / shotAt）：系统自动记，永远不能改
 * - 发生时间（happenedAt / metAt）：默认等于记录时间；只有从相册导入的老照片、纪念的猫才能改
 * 现场拍的猫、再遇见的记忆，发生时间固定等于记录时间，熟面孔的计数因此始终真实。
 */
const DAY_MS = 24 * 60 * 60 * 1000
const EARLIEST = Date.UTC(1990, 0, 1)

/** 合法的「发生时间」：不早于 1990 年，不晚于现在；不合法返回 0 */
function validPastTime(value, now = Date.now()) {
  const t = Number(value)
  if (!Number.isFinite(t) || t < EARLIEST || t > now + 60 * 1000) return 0
  return Math.floor(t)
}

/** 这张卡能不能改「第一次见面」的日期：相册导入的、或已设为纪念的 */
function canEditMetAt(card) {
  return !!(card && (card.fromAlbum || card.memorial))
}

/** 卡片上展示用的「第一次见面」：手动设过就用它，否则用记录时间 */
function metAtOf(card) {
  return (card && (validPastTime(card.metAt) || Number(card.shotAt))) || 0
}

/** 「陪伴了 6 年 8 个月」/「陪伴了 23 天」 */
function companionText(fromMs, toMs = Date.now()) {
  const from = Number(fromMs)
  const to = Number(toMs) || Date.now()
  if (!from || to <= from) return '陪伴了 1 天'
  const a = new Date(from)
  const b = new Date(to)
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth())
  if (b.getDate() < a.getDate()) months -= 1
  if (months >= 12) {
    const y = Math.floor(months / 12)
    const m = months % 12
    return `陪伴了 ${y} 年${m ? ` ${m} 个月` : ''}`
  }
  if (months >= 1) return `陪伴了 ${months} 个月`
  return `陪伴了 ${Math.max(1, Math.floor((to - from) / DAY_MS) + 1)} 天`
}

function pad(n) {
  return n < 10 ? '0' + n : String(n)
}

/** picker mode=date 用的 YYYY-MM-DD */
function toPickerDate(ms) {
  const d = new Date(Number(ms) || Date.now())
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** YYYY-MM-DD → 当天中午（避开时区把日期算到前一天） */
function fromPickerDate(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ''))
  if (!m) return 0
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime()
}

/** 发生时间和记录时间不是同一天：要注明「记录于」 */
function recordedLater(happenedAt, createdAt) {
  const h = Number(happenedAt)
  const c = Number(createdAt)
  return !!(h && c && toPickerDate(h) !== toPickerDate(c))
}

module.exports = {
  validPastTime,
  canEditMetAt,
  metAtOf,
  companionText,
  toPickerDate,
  fromPickerDate,
  recordedLater
}
