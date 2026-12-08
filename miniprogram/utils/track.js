/**
 * 埋点：记下漏斗上的关键一步，攒一小批再发给云函数（集合 events）。
 * 只记行为，不记照片、地点、名字、备注这类内容。事件清单见 docs/analytics.md。
 *
 * 用法：track('card_saved', { nth: 1, fromAlbum: false })
 * - 事件名：小写字母 + 下划线
 * - 属性：最多 8 个，值只收数字 / 布尔 / 不超过 40 字的字符串
 */
const QUEUE_KEY = 'mxh_track_queue_v1'
const BATCH = 20
const MAX_QUEUE = 200
const FLUSH_DELAY_MS = 5000

let queue = null
let timer = null
let flushing = false
let channel = ''
let scene = 0

function loadQueue() {
  if (queue) return queue
  try {
    const stored = wx.getStorageSync(QUEUE_KEY)
    queue = Array.isArray(stored) ? stored : []
  } catch (e) {
    queue = []
  }
  return queue
}

function saveQueue() {
  try {
    wx.setStorageSync(QUEUE_KEY, queue.slice(-MAX_QUEUE))
  } catch (e) {
    /* 存不下就只留在内存里 */
  }
}

function cleanProps(props) {
  const out = {}
  if (!props || typeof props !== 'object') return out
  Object.keys(props).slice(0, 8).forEach((key) => {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/.test(key)) return
    const v = props[key]
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.round(v * 1000) / 1000
    else if (typeof v === 'boolean') out[key] = v
    else if (typeof v === 'string') out[key] = v.slice(0, 40)
  })
  return out
}

function cloudReady() {
  const app = typeof getApp === 'function' ? getApp() : null
  return !!(app && app.globalData && app.globalData.cloudReady && wx.cloud)
}

function schedule() {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    flush()
  }, FLUSH_DELAY_MS)
}

/** 发一批；失败留着下次再发（最多攒 200 条，太旧的丢掉） */
function flush() {
  loadQueue()
  if (flushing || !queue.length || !cloudReady()) return Promise.resolve()
  flushing = true
  const batch = queue.slice(0, BATCH)
  return wx.cloud.callFunction({ name: 'api', data: { action: 'track', events: batch } })
    .then(() => {
      queue.splice(0, batch.length)
      saveQueue()
      if (queue.length) schedule()
    })
    .catch(() => saveQueue())
    .then(() => { flushing = false })
}

function track(name, props) {
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(String(name || ''))) return
  loadQueue()
  const event = { name, props: cleanProps(props), at: Date.now() }
  if (channel) event.ch = channel
  if (scene) event.scene = scene
  queue.push(event)
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE)
  saveQueue()
  if (queue.length >= BATCH) flush()
  else schedule()
}

/**
 * 记下这次是从哪来的：场景值 + 推广渠道。
 * 渠道参数 ch 写在小程序码 / 链接的 query 里，例如 pages/home/home?ch=xhs_0301
 */
function setLaunch(options) {
  const query = (options && options.query) || {}
  scene = Number(options && options.scene) || 0
  let ch = query.ch || ''
  // 小程序码的 scene 参数：形如 ch=xhs_0301
  if (!ch && query.scene) {
    const decoded = decodeURIComponent(String(query.scene))
    const m = /(?:^|&)ch=([^&]+)/.exec(decoded)
    if (m) ch = m[1]
  }
  ch = String(ch).replace(/[^\w-]/g, '').slice(0, 32)
  if (ch) {
    channel = ch
    // 第一次带渠道进来的记住：以后自然打开也算在这个渠道
    try {
      if (!wx.getStorageSync('mxh_first_channel')) wx.setStorageSync('mxh_first_channel', ch)
    } catch (e) { /* ignore */ }
  }
}

function firstChannel() {
  try {
    return wx.getStorageSync('mxh_first_channel') || ''
  } catch (e) {
    return ''
  }
}

module.exports = { track, flush, setLaunch, firstChannel }
