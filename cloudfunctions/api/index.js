/**
 * 统一云函数：action 路由
 * 集合：users / cards / memories / duels（duels 仅预留）
 */
const cloud = require('wx-server-sdk')
const { normalizePhotoIdentity, appendIdentity } = require('./photo-identity')
const security = require('./security')
const { catSnapshot, pickStoryFriend, encounter, metFriend, publicRelation, pickOutcome } = require('./cat-friends')
const { createHash } = require('crypto')
const analytics = require('./analytics')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

const WHITELIST = [
  '中华田园猫', '橘猫', '狸花猫', '英国短毛猫', '美国短毛猫', '布偶猫', '暹罗猫', '加菲猫',
  '中华田园犬', '金毛', '泰迪', '柯基', '哈士奇', '拉布拉多',
  '麻雀', '鸽子', '喜鹊', '兔子', '松鼠', '鸭子', '鹅'
]
const UNKNOWN_LABEL = '未知小动物'
const CONFIDENCE_THRESHOLD = 70

/** 发生时间：不早于 1990 年、不晚于现在；不合法返回 0（与 miniprogram/utils/memorial.js 一致） */
function validPastTime(value, now = Date.now()) {
  const t = Number(value)
  if (!Number.isFinite(t) || t < Date.UTC(1990, 0, 1) || t > now + 60 * 1000) return 0
  return Math.floor(t)
}

/** 小屋分身的毛色：三种颜色 + 花纹，只收合法的十六进制色 */
function normalizeCoat(raw) {
  if (!raw || typeof raw !== 'object') return null
  const ok = (v) => /^#[0-9a-f]{6}$/.test(String(v || '').toLowerCase())
  if (!ok(raw.body) || !ok(raw.belly) || !ok(raw.stripe)) return null
  const pattern = clampText(String(raw.pattern || 'solid'), 20)
  const coat = { body: raw.body.toLowerCase(), belly: raw.belly.toLowerCase(), stripe: raw.stripe.toLowerCase(), pattern }
  // 卡通分身的部件（与 miniprogram/utils/cat-avatar.js 一致）；不认识的值丢掉，小程序会按颜色补一套
  if (ok(raw.patch)) coat.patch = String(raw.patch).toLowerCase()
  const parts = { head: COAT_HEADS, pose: COAT_POSES, tail: COAT_TAILS, eyes: COAT_EYES }
  Object.keys(parts).forEach((k) => { if (parts[k].indexOf(raw[k]) >= 0) coat[k] = raw[k] })
  if (Number(raw.v) > 0 && Number(raw.v) < 100) coat.v = Math.floor(Number(raw.v))
  if (raw.custom) coat.custom = 1
  return coat
}
/** 品种变了：把毛色标成旧版（v=1），小屋会按照片重算部件；用户手选过的部件（custom）会保留 */
/** 用户在拍照页说过「不是它」的那些猫卡 id（最多记 12 个）：以后认熟面孔时不再把这一对混着问 */
function normalizeNotSame(list) {
  if (!Array.isArray(list)) return []
  const out = []
  list.forEach((id) => {
    const s = String(id || '').trim()
    if (s && s.length <= 64 && out.indexOf(s) < 0) out.push(s)
  })
  return out.slice(0, 12)
}

function staleCoat(coat) {
  const c = normalizeCoat(coat)
  return c ? { ...c, v: 1 } : null
}
const COAT_HEADS = ['round', 'chubby', 'slim', 'fluffy', 'fold']
const COAT_POSES = ['sit', 'loaf', 'lie']
const COAT_TAILS = ['curl', 'up', 'wrap']
const COAT_EYES = ['smile', 'open']

function clampText(text, max) {
  const s = String(text || '').trim()
  return s.length <= max ? s : s.slice(0, max)
}

function normalizeGeo(geo) {
  if (!geo || typeof geo !== 'object') return null
  const lat = Number(geo.lat != null ? geo.lat : geo.latitude)
  const lng = Number(geo.lng != null ? geo.lng : geo.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}

function defaultSettings() {
  return { allowMyCatOut: true, allowVisitors: true, showDistance: true }
}

function defaultOuting() {
  return {
    status: 'idle',
    cardId: '',
    homeSince: 0,
    homeDuration: 0,
    leftAt: 0,
    travelDuration: 0,
    visitArriveAt: 0,
    visitDuration: 0,
    visitId: '',
    hostKey: '',
    distanceKm: 0,
    behaviorIndex: -1,
    behaviorText: '',
    lastBehaviorIndex: -1,
    pet: false,
    fed: false,
    unreadReport: null,
    lastAutoReportDay: ''
  }
}

const BEHAVIORS = [
  '它在你门口打了个滚。',
  '它盯着你的猫看了很久。',
  '它在你家窗台上睡了一觉。',
  '它绕着你的猫窝转了三圈。',
  '它在你家门口坐了一会儿，好像在等谁。',
  '它把你的猫粮碗闻了闻，又走开了。',
  '它在你家地板上踩了几个梅花印。',
  '它对着你的猫眨了眨眼。'
]

const HOUR_MS = 60 * 60 * 1000
/** 真实再遇见一次，亲密度涨这么多 */
const ENCOUNTER_INTIMACY = 15

function randBetweenHours(minH, maxH) {
  const min = minH * HOUR_MS
  const max = maxH * HOUR_MS
  return Math.floor(min + Math.random() * (max - min + 1))
}

function formatDistanceLabel(km, showDistance) {
  if (!showDistance) return '远方的小屋'
  return `${(Number(km) || 0.1).toFixed(1)} 千米外的小屋`
}

function pickBehavior(lastIndex) {
  let index = Math.floor(Math.random() * BEHAVIORS.length)
  if (index === lastIndex) index = (index + 1) % BEHAVIORS.length
  return { index, text: BEHAVIORS[index] }
}

function isAway(outing) {
  return outing && (outing.status === 'out' || outing.status === 'visiting')
}

/**
 * 兜底：行程时间缺失或比现在还晚（旧数据、手机时间调过），按默认 4 小时算，免得猫一直回不来。
 * 开始时间多往前推 1 分钟，保证这次就能往下走。
 */
function repairAwayTimes(outing) {
  if (!isAway(outing)) return
  const [start, duration] = outing.status === 'out'
    ? ['leftAt', 'travelDuration']
    : ['visitArriveAt', 'visitDuration']
  const now = Date.now()
  if (!(outing[duration] > 0)) outing[duration] = 4 * 60 * 60 * 1000
  if (!(outing[start] > 0) || outing[start] > now + 60 * 1000) outing[start] = now - outing[duration] - 60 * 1000
}

function normalizeUser(user) {
  user.settings = { ...defaultSettings(), ...user.settings }
  if (!user.outing) user.outing = defaultOuting()
  repairAwayTimes(user.outing)
  if (!user.fedDate) user.fedDate = ''
  return user
}

async function ensureUser(openid) {
  const col = db.collection('users')
  const found = await col.where({ _openid: openid }).limit(1).get()
  if (found.data && found.data.length) {
    const user = found.data[0]
    const defaults = defaultSettings()
    const missing = {}
    if (!user.settings || typeof user.settings !== 'object') {
      missing.settings = defaults
    } else {
      for (const key of Object.keys(defaults)) {
        if (!Object.prototype.hasOwnProperty.call(user.settings, key)) {
          missing['settings.' + key] = defaults[key]
        }
      }
    }
    if (Object.keys(missing).length) await col.doc(user._id).update({ data: missing })
    return normalizeUser(user)
  }
  // 云函数写入不会自动带用户 openid，必须显式写入
  const doc = {
    _openid: openid,
    nickName: '猫友',
    avatarUrl: '',
    displayCardId: '',
    roomMateIds: [],
    roomBackgroundId: 'default',
    stats: { cardCount: 0, breedCount: 0, memoryCount: 0 },
    privacyAgreedAt: 0,
    settings: defaultSettings(),
    outing: defaultOuting(),
    fedDate: '',
    createdAt: Date.now()
  }
  const addRes = await col.add({ data: doc })
  return { _id: addRes._id, _openid: openid, ...doc }
}

async function recomputeStats(openid) {
  const cards = await queryOwnedCards(openid)
  let memTotal = 0
  try {
    const memRes = await db
      .collection('memories')
      .where(_.or([{ _openid: openid }, { ownerOpenId: openid }]))
      .count()
    memTotal = memRes.total || 0
  } catch (e) {
    const memRes = await db.collection('memories').where({ _openid: openid }).count()
    memTotal = memRes.total || 0
  }
  const breeds = new Set(cards.map((c) => c.breed))
  const stats = {
    cardCount: cards.length,
    breedCount: breeds.size,
    memoryCount: memTotal
  }
  const users = await db.collection('users').where({ _openid: openid }).limit(1).get()
  if (users.data && users.data[0]) {
    await db.collection('users').doc(users.data[0]._id).update({ data: { stats } })
  }
  return stats
}

async function login(openid) {
  const user = await ensureUser(openid)
  const stats = await recomputeStats(openid)
  return { openid, user: { ...user, stats } }
}

async function getProfile(openid) {
  const user = await ensureUser(openid)
  const stats = await recomputeStats(openid)
  return { user: { ...user, stats } }
}

/** 家具摆放只收 id、位置（百分比）和是否摆出来；数量和取值都卡住，免得写进脏数据 */
function normalizeFurniture(list) {
  if (!Array.isArray(list)) return []
  const seen = {}
  const out = []
  for (const f of list) {
    const id = f && typeof f.id === 'string' ? f.id.slice(0, 32) : ''
    const x = Number(f && f.x)
    const y = Number(f && f.y)
    if (!id || seen[id] || !Number.isFinite(x) || !Number.isFinite(y)) continue
    seen[id] = true
    out.push({
      id,
      x: Math.round(Math.max(0, Math.min(100, x)) * 10) / 10,
      y: Math.round(Math.max(0, Math.min(100, y)) * 10) / 10,
      placed: f.placed !== false
    })
    if (out.length >= 40) break
  }
  return out
}

async function updateProfile(openid, payload = {}) {
  if (payload.nickName !== undefined) {
    const { pass } = await security.checkText(openid, clampText(payload.nickName, 20))
    if (!pass) return { error: '昵称里有不合适的内容，换一个吧', code: 'CONTENT_RISKY' }
  }
  const user = await ensureUser(openid)
  const data = {}
  // 小屋显示模式：cartoon 卡通分身 / photo 真猫贴纸
  if (payload.roomStyle !== undefined) data.roomStyle = payload.roomStyle === 'photo' ? 'photo' : 'cartoon'
  ;['nickName', 'avatarUrl', 'displayCardId', 'roomBackgroundId', 'privacyAgreedAt', 'fuzzyGeo'].forEach((k) => {
    if (payload[k] !== undefined) data[k] = payload[k]
  })
  if (payload.roomMateIds !== undefined) {
    const main = payload.displayCardId !== undefined ? payload.displayCardId : user.displayCardId
    const list = Array.isArray(payload.roomMateIds) ? payload.roomMateIds : []
    const seen = {}
    data.roomMateIds = list
      .map((id) => String(id || ''))
      .filter((id) => {
        if (!id || id === main || seen[id]) return false
        seen[id] = true
        return true
      })
      .slice(0, 2)
  }
  if (payload.settings) {
    for (const key of Object.keys(defaultSettings())) {
      if (typeof payload.settings[key] === 'boolean') data['settings.' + key] = payload.settings[key]
    }
  }
  // 小屋家具摆放：换手机、重装后还在
  if (payload.roomFurniture !== undefined) {
    data.roomFurniture = _.set(normalizeFurniture(payload.roomFurniture))
    data.roomFurnitureAt = Date.now()
  }
  if (Object.keys(data).length) {
    await db.collection('users').doc(user._id).update({ data })
  }
  return getProfile(openid)
}

async function recognize(event = {}) {
  // 腾讯云 DetectPet + DetectLabel；抠图白边仍在小程序端完成
  const started = Date.now()
  console.log('[api.recognize timing] enter')
  const { recognizePet } = require('./pet-recognize')
  let imageBase64 = event.imageBase64 || ''
  const imageUrl = event.imageUrl || ''
  const fileID = event.fileID || ''
  const imageWidth = event.imageWidth || 0
  const imageHeight = event.imageHeight || 0

  if (!imageBase64 && fileID) {
    const dlStart = Date.now()
    const dl = await cloud.downloadFile({ fileID })
    const buf = dl.fileContent
    imageBase64 = Buffer.from(buf).toString('base64')
    console.log('[api.recognize timing] downloadFile:', `${Date.now() - dlStart}ms`)
  }

  const result = await recognizePet({ imageBase64, imageUrl, imageWidth, imageHeight })
  console.log('[api.recognize timing] total:', `${Date.now() - started}ms`, {
    ok: result && result.ok,
    code: result && result.code,
    breed: result && result.breed
  })
  return result
}

/** 每人每天抠图上限：防止被刷爆 GPU 费用；可用环境变量 MATTING_DAILY_LIMIT 调整，0 表示不限 */
function mattingDailyLimit() {
  const local = require('./recognize-config').loadLocalSecrets()
  const n = Number(process.env.MATTING_DAILY_LIMIT || local.MATTING_DAILY_LIMIT || 60)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 60
}

/** rembg 扛不住时换哪家：MATTING_OVERFLOW_PROVIDER=baidu|tencent|none；默认配了百度密钥就用百度 */
const OVERFLOW_CODES = ['BUSY', 'TIMEOUT', 'REMBG_ERROR', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'MATTING_ERROR']
function mattingOverflowProvider() {
  const config = require('./recognize-config').getRecognizeConfig()
  const raw = String(process.env.MATTING_OVERFLOW_PROVIDER || config.local.MATTING_OVERFLOW_PROVIDER || '').trim().toLowerCase()
  if (raw === 'none') return ''
  if (raw === 'baidu' || raw === 'tencent') return raw
  const b = config.baidu
  return (b.mattingApiKey && b.mattingSecretKey) || (b.apiKey && b.secretKey) ? 'baidu' : ''
}

/**
 * 计一次当天用量，超过上限返回 false。
 * 数据库出问题时放行（不能因为计数失败挡住正常用户）。
 */
async function takeDailyQuota(openid, key, limit) {
  if (!openid || !limit) return true
  const day = todayKey()
  const id = `${key}_${day}_${openid}`.replace(/[^\w-]/g, '_').slice(0, 120)
  const ref = db.collection('usage_daily').doc(id)
  try {
    let current = await readDocument(ref).catch(() => null)
    if (!current) {
      try {
        await ref.set({ data: { _openid: openid, key, day, count: 1, updatedAt: Date.now() } })
        return true
      } catch (e) {
        await db.createCollection('usage_daily').catch(() => {})
        await ref.set({ data: { _openid: openid, key, day, count: 1, updatedAt: Date.now() } })
        return true
      }
    }
    if ((current.count || 0) >= limit) return false
    await ref.update({ data: { count: _.inc(1), updatedAt: Date.now() } })
    return true
  } catch (e) {
    console.warn('[quota] fail, allow', key, e && e.message)
    return true
  }
}

async function runMatting(event = {}, openid = '') {
  const started = Date.now()
  console.log('[api.matting timing] enter')
  const limit = mattingDailyLimit()
  const stage = event.stage === 'quick' || event.stage === 'refine' ? event.stage : ''
  // 精修单独计数：同一张照片粗抠 + 精修只算一次「抠了一张」，但精修也不能被无限刷
  const quotaKey = stage === 'refine' ? 'matting_refine' : 'matting'
  if (!(await takeDailyQuota(openid, quotaKey, limit))) {
    if (stage === 'refine') return { ok: false, code: 'DAILY_LIMIT', message: '今天精修次数用完了', provider: event.provider || '' }
    return { ok: false, code: 'DAILY_LIMIT', message: `今天已经抠了 ${limit} 张，明天再来吧`, provider: event.provider || '' }
  }
  const { matting } = require('./matting')
  let imageBase64 = event.imageBase64 || ''
  const imageUrl = event.imageUrl || ''
  const fileID = event.fileID || ''

  if (!imageBase64 && fileID) {
    const dlStart = Date.now()
    const dl = await cloud.downloadFile({ fileID })
    imageBase64 = Buffer.from(dl.fileContent).toString('base64')
    console.log('[api.matting timing] downloadFile:', `${Date.now() - dlStart}ms`)
  }

  let result = await matting({
    imageBase64,
    imageUrl,
    provider: event.provider || '',
    stage
  })
  // 自建 rembg 忙 / 超时 / 连不上：粗抠改走兜底厂商，用户照样拿到贴纸（精修失败无所谓，用户已经有图了）
  const overflow = mattingOverflowProvider()
  if (stage !== 'refine' && overflow && result && !result.ok && result.provider === 'rembg' &&
      OVERFLOW_CODES.indexOf(result.code) >= 0) {
    console.warn('[api.matting] rembg', result.code, '→ overflow', overflow)
    const fallback = await matting({ imageBase64, imageUrl, provider: overflow })
    if (fallback && fallback.ok) {
      result = { ...fallback, overflowFrom: 'rembg', timing: [...(result.timing || []), ...(fallback.timing || [])] }
    }
  }
  if (!result || !result.ok || !result.imageBase64) {
    console.log('[api.matting timing] total:', `${Date.now() - started}ms`, {
      ok: result && result.ok,
      code: result && result.code,
      provider: result && result.provider
    })
    return result
  }

  // 云函数返回体上限约 1MB，透明 PNG base64 很容易超限 → 改传云存储 fileID
  const upStart = Date.now()
  const buf = Buffer.from(String(result.imageBase64).replace(/^data:image\/\w+;base64,/, ''), 'base64')
  const safeOpenId = String(openid || 'anon').replace(/[^\w-]/g, '').slice(0, 48) || 'anon'
  const cloudPath = `matting/${safeOpenId}/${Date.now()}.png`
  const uploaded = await cloud.uploadFile({
    cloudPath,
    fileContent: buf
  })
  console.log('[api.matting timing] uploadFile:', `${Date.now() - upStart}ms`, {
    bytes: buf.length,
    fileID: uploaded.fileID
  })

  const out = {
    ok: true,
    provider: result.provider,
    mime: result.mime || 'image/png',
    fileID: uploaded.fileID,
    bordered: !!result.bordered,
    uncertain: !!result.uncertain,
    refineModel: result.refineModel || '',
    timing: [...(result.timing || []), `上传云存储: ${Date.now() - upStart}ms`]
  }
  console.log('[api.matting timing] total:', `${Date.now() - started}ms`, {
    ok: true,
    provider: out.provider,
    fileID: out.fileID
  })
  return out
}

async function embedCatPhoto(openid, imageBase64) {
  const { rembg } = require('./recognize-config').getRecognizeConfig()
  if (!openid || !rembg.url || !rembg.reidEnabled) return { code: 'DISABLED' }
  if (typeof imageBase64 !== 'string' || !imageBase64 || imageBase64.length > 350000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) return { code: 'BAD_IMAGE' }
  const url = new URL(rembg.url.trim())
  const path = url.pathname.split('/').filter(Boolean)
  if (path[path.length - 1] === 'remove' && path[path.length - 2] === 'api') path.splice(-2)
  url.pathname = '/' + [...path, 'api', 'embed'].join('/')
  url.search = ''
  const { request } = require('./http-util')
  try {
    const result = await request(url.toString(), {
      method: 'POST',
      body: Buffer.from(imageBase64, 'base64'),
      headers: {
        'Content-Type': 'image/jpeg',
        ...(rembg.token ? { 'X-Rembg-Token': rembg.token } : {})
      },
      timeoutMs: 3200
    })
    // 503 + busy 是服务在排队，不是没开识猫：这次跳过，下次照常再试
    if (result.statusCode === 503 && result.json && result.json.busy) return { code: 'UNAVAILABLE' }
    if (result.statusCode === 404 || result.statusCode === 503) return { code: 'DISABLED' }
    const identity = normalizePhotoIdentity(result.json)
    return { embedding: identity ? identity.embedding : '' }
  } catch (e) {
    return { code: 'UNAVAILABLE' }
  }
}

function cardBelongsTo(card, openid) {
  if (!card || !openid) return false
  if (card._openid === openid) return true
  if (card.ownerOpenId === openid) return true
  return false
}

/**
 * 认领历史孤儿卡：云函数早期建卡未写 _openid，导致 listCards 永远空。
 * _openid 创建后通常不可改，故复制为新文档再删旧文档。
 */
async function repairOrphanCards(openid) {
  if (!openid) return { repaired: [], count: 0, scanned: 0 }
  let scanned = 0
  const repaired = []
  try {
    const res = await db.collection('cards').orderBy('createdAt', 'desc').limit(100).get()
    const all = res.data || []
    scanned = all.length
    // 只认领真正无归属的历史卡；有 _openid / ownerOpenId 的卡一律不动（防止抢别人的卡）
    for (const card of all) {
      if (cardBelongsTo(card, openid)) continue
      const orphan = !card._openid && !card.ownerOpenId
      if (!orphan) continue
      const oldId = card._id
      const { _id, ...rest } = card
      const doc = {
        ...rest,
        _openid: openid,
        ownerOpenId: openid,
        repairedFrom: oldId,
        repairedAt: Date.now()
      }
      const addRes = await db.collection('cards').add({ data: doc })
      try {
        await db.collection('cards').doc(oldId).remove()
      } catch (e) {
        console.warn('repair remove old card fail', oldId, e)
      }
      repaired.push({ oldId, newId: addRes._id, breed: card.breed || '' })
    }
  } catch (e) {
    console.warn('repairOrphanCards fail', e)
  }
  if (repaired.length) {
    try {
      await recomputeStats(openid)
    } catch (e) {
      /* ignore */
    }
  }
  return { repaired, count: repaired.length, scanned }
}

async function queryOwnedCards(openid, { limit = Infinity, breed } = {}) {
  const condition = breed && breed !== '全部' ? { breed } : {}
  const cards = new Map()
  const pageSize = 100
  for (const field of ['_openid', 'ownerOpenId']) {
    const query = db.collection('cards').where({ ...condition, [field]: openid })
      .orderBy('shotAt', 'desc')
    for (let offset = 0; offset < limit; offset += pageSize) {
      const size = Math.min(pageSize, limit - offset)
      const { data = [] } = await query.skip(offset).limit(size).get()
      data.forEach((card) => cards.set(card._id, card))
      if (data.length < size) break
    }
  }
  return Array.from(cards.values()).sort((a, b) =>
    (b.shotAt || 0) - (a.shotAt || 0) || a._id.localeCompare(b._id)
  ).slice(0, limit)
}

/**
 * 一页最多 100 张；offset 往后翻。hasMore 告诉小程序后面还有没有：
 * 小程序据此把整本图鉴取全（超过 100 只猫的用户换设备也不丢），也据此判断「云端确实没有这张卡了」。
 */
async function listCards(openid, { limit = 100, offset = 0, breed } = {}) {
  const size = Math.min(100, Math.max(1, Math.floor(Number(limit) || 100)))
  const skip = Math.min(5000, Math.max(0, Math.floor(Number(offset) || 0)))
  const all = await queryOwnedCards(openid, { limit: skip + size + 1, breed })
  return { cards: all.slice(skip, skip + size), hasMore: all.length > skip + size }
}

async function getCard(openid, cardId) {
  if (!cardId) return { card: null }
  try {
    // gone：确实没有这张卡了（删了、送走了、不是你的）。查库出错时不带 gone，小程序不会据此清本机数据
    const card = await readDocument(db.collection('cards').doc(cardId))
    if (!card) return { card: null, gone: true }
    if (!cardBelongsTo(card, openid) && (card._openid || card.ownerOpenId)) {
      return { card: null, gone: true }
    }
    // 无归属的历史卡：允许当前用户读取并顺带打上 ownerOpenId（_openid 可能改不了）
    if (!cardBelongsTo(card, openid)) {
      try {
        await db.collection('cards').doc(cardId).update({ data: { ownerOpenId: openid } })
        card.ownerOpenId = openid
      } catch (e) {
        /* ignore */
      }
    }
    return { card }
  } catch (e) {
    // 文档不存在时不抛到顶层，方便客户端回退本地镜像
    return { card: null }
  }
}

function normalizeRecognizedBreedCloud(breed) {
  const b = String(breed || '').trim()
  if (!b || b === '待识别' || b === '识别中…' || b === UNKNOWN_LABEL) return ''
  return b
}

async function createCard(openid, payload = {}) {
  await ensureUser(openid)
  // 定位可选：没有坐标也能保存，之后再补
  const geo = normalizeGeo(payload.geo)
  const doc = buildCard(openid, payload, geo)
  if (doc.clientId) {
    try {
      const dup = await db.collection('cards').where({ _openid: openid, clientId: doc.clientId }).limit(1).get()
      if (dup.data && dup.data[0]) return { card: dup.data[0], deduped: true }
    } catch (e) {
      /* ignore */
    }
  }
  // 名字、地点会给别人看：没过内容安全就清空，不挡住保存
  const blockedText = await security.checkTexts(openid, { name: doc.name, placeText: doc.placeText })
  blockedText.forEach((k) => { doc[k] = '' })
  if (blockedText.length) doc.textBlocked = true
  doc.mediaTraceId = await security.submitImageCheck(openid, doc.cutoutFileId || doc.originalFileId)
  doc.mediaRisky = false
  const addRes = await db.collection('cards').add({ data: doc })
  if (doc.pendingBreed) {
    const rev = await db.collection('breed_reviews').add({
      data: {
        _openid: openid,
        cardId: addRes._id,
        fromBreed: doc.breed,
        toBreed: doc.pendingBreed,
        recognizedBreed: doc.recognizedBreed,
        status: 'pending',
        createdAt: Date.now()
      }
    })
    await db.collection('cards').doc(addRes._id).update({ data: { breedReviewId: rev._id } })
    doc.breedReviewId = rev._id
  }
  await recomputeStats(openid)
  return { card: { _id: addRes._id, ...doc } }
}

function buildCard(openid, payload, geo) {
  const recognizedBreed = normalizeRecognizedBreedCloud(
    payload.recognizedBreed !== undefined ? payload.recognizedBreed : payload.breed
  )
  // 品种不再审核：手动选的品种直接生效，识别结果保留在 recognizedBreed
  const breed = clampText(payload.breed || '', 20) || UNKNOWN_LABEL
  const pendingBreed = ''
  const breedReviewStatus = ''
  return {
    _openid: openid,
    ownerOpenId: openid,
    clientId: clampText(payload.clientId || '', 64),
    cutoutFileId: payload.cutoutFileId || '',
    originalFileId: payload.originalFileId || '',
    cutoutPath: payload.cutoutPath || '',
    originalPath: payload.originalPath || '',
    photoIdentities: appendIdentity([], normalizePhotoIdentity(payload.photoIdentity)),
    notSameAs: normalizeNotSame(payload.notSameAs),
    coat: normalizeCoat(payload.coat),
    breed,
    recognizedBreed,
    pendingBreed,
    breedReviewStatus,
    breedReviewId: '',
    name: clampText(payload.name || '', 12),
    confidence: payload.confidence || 0,
    shotAt: payload.shotAt || Date.now(),
    note: clampText(payload.note, 100),
    placeText: clampText(payload.placeText, 30),
    geo,
    mattingFailed: !!payload.mattingFailed,
    // 从相册导入的老照片：之后可以补「第一次见面」的日期；现场拍的不能改
    fromAlbum: !!payload.fromAlbum,
    memorial: false,
    memorialAt: 0,
    metAt: 0,
    memoryCount: 0,
    intimacy: Math.max(0, Math.min(100, Math.round(Number(payload.intimacy != null ? payload.intimacy : 8) || 0))),
    intimacyDay: '',
    intimacyGainedToday: 0,
    recordStats: { duelWins: 0, duelLosses: 0, lastDuelAt: 0 },
    createdAt: Date.now()
  }
}

async function updateCard(openid, cardId, patch = {}) {
  // getCard 已做归属校验（别人的卡返回 null），不能再绕过去读原始文档
  const { card } = await getCard(openid, cardId)
  if (!card || !cardBelongsTo(card, openid)) return { error: 'card not found', code: 'NOT_FOUND' }
  const data = {}
  if (!card.ownerOpenId) data.ownerOpenId = openid
  const blockedText = await security.checkTexts(openid, {
    name: patch.name !== undefined ? clampText(patch.name, 12) : '',
    placeText: patch.placeText !== undefined ? clampText(patch.placeText, 30) : ''
  })
  if (blockedText.length) {
    return { error: blockedText.indexOf('name') >= 0 ? '名字里有不合适的内容，换一个吧' : '地点里有不合适的内容，换一个吧', code: 'CONTENT_RISKY' }
  }
  if (patch.name !== undefined) data.name = clampText(patch.name, 12)
  // 品种仅允许审核通过后写入
  if (patch.breed !== undefined && patch._breedReviewApply) {
    data.breed = clampText(patch.breed, 20) || UNKNOWN_LABEL
    if (patch.confidence !== undefined) data.confidence = Number(patch.confidence) || 0
    else if (data.breed && data.breed !== UNKNOWN_LABEL) data.confidence = 100
  }
  if (patch.confidence !== undefined && patch.breed === undefined) {
    data.confidence = Number(patch.confidence) || 0
  }
  if (patch.note !== undefined) data.note = clampText(patch.note, 100)
  if (patch.placeText !== undefined) data.placeText = clampText(patch.placeText, 30)
  if (patch.geo !== undefined) {
    const geo = normalizeGeo(patch.geo)
    if (patch.geo !== null && !geo) return { error: 'invalid geo', code: 'BAD_REQUEST' }
    data.geo = _.set(geo)
  }
  if (patch.intimacy !== undefined) {
    data.intimacy = Math.max(0, Math.min(100, Math.round(Number(patch.intimacy) || 0)))
  }
  if (patch.intimacyDay !== undefined) data.intimacyDay = String(patch.intimacyDay || '')
  if (patch.intimacyGainedToday !== undefined) {
    data.intimacyGainedToday = Math.max(0, Number(patch.intimacyGainedToday) || 0)
  }
  if (patch.memoryCount !== undefined) data.memoryCount = patch.memoryCount
  if (patch.cutoutPath !== undefined) data.cutoutPath = patch.cutoutPath || ''
  if (patch.originalPath !== undefined) data.originalPath = patch.originalPath || ''
  if (patch.cutoutFileId !== undefined) data.cutoutFileId = patch.cutoutFileId || ''
  if (patch.originalFileId !== undefined) data.originalFileId = patch.originalFileId || ''
  // 换了图：重新做图片内容安全检测
  const newImage = (patch.cutoutFileId !== undefined && patch.cutoutFileId !== card.cutoutFileId && patch.cutoutFileId) ||
    (patch.originalFileId !== undefined && patch.originalFileId !== card.originalFileId && !card.cutoutFileId && patch.originalFileId)
  if (newImage) {
    data.mediaTraceId = await security.submitImageCheck(openid, newImage)
    data.mediaRisky = false
  }
  if (patch.mattingFailed !== undefined) data.mattingFailed = !!patch.mattingFailed
  if (patch.notSameAs !== undefined) data.notSameAs = _.set(normalizeNotSame(patch.notSameAs))
  if (patch.coat !== undefined) data.coat = _.set(normalizeCoat(patch.coat))
  else if (data.breed !== undefined && data.breed !== card.breed && card.coat) data.coat = _.set(staleCoat(card.coat))
  // 纪念模式：设为纪念后不再出门、不能送去流浪、不参与熟面孔匹配
  if (patch.memorial !== undefined) {
    data.memorial = !!patch.memorial
    data.memorialAt = patch.memorial ? card.memorialAt || Date.now() : 0
  }
  // 「第一次见面」只有相册导入的、或纪念的猫能改；现场拍的相遇时间永远等于拍照时间
  if (patch.metAt !== undefined) {
    const willBeMemorial = patch.memorial !== undefined ? !!patch.memorial : !!card.memorial
    if (!card.fromAlbum && !willBeMemorial) {
      return { error: '现场拍下的猫，相遇时间不能修改', code: 'BAD_REQUEST' }
    }
    if (patch.metAt && !validPastTime(patch.metAt)) return { error: '日期不对，请重新选', code: 'BAD_REQUEST' }
    data.metAt = validPastTime(patch.metAt)
  }
  if (patch.pendingBreed !== undefined) data.pendingBreed = patch.pendingBreed || ''
  if (patch.breedReviewStatus !== undefined) data.breedReviewStatus = patch.breedReviewStatus || ''
  if (patch.breedReviewId !== undefined) data.breedReviewId = patch.breedReviewId || ''
  if (patch.recognizedBreed !== undefined) {
    data.recognizedBreed = normalizeRecognizedBreedCloud(patch.recognizedBreed)
  }
  if (Object.keys(data).length) {
    await db.collection('cards').doc(cardId).update({ data })
  }
  return getCard(openid, cardId)
}

async function requestBreedChange(openid, { cardId, breed }) {
  const target = clampText(breed || '', 20)
  if (!target) return { error: '请选择品种', code: 'BAD_REQUEST' }
  const { card } = await getCard(openid, cardId)
  if (!card) return { error: 'card not found', code: 'NOT_FOUND' }
  let recognizedBreed = normalizeRecognizedBreedCloud(card.recognizedBreed)
  if (card.recognizedBreed === undefined) {
    recognizedBreed = normalizeRecognizedBreedCloud(card.breed)
    await db.collection('cards').doc(cardId).update({ data: { recognizedBreed } })
  }
  const hadPending = card.breedReviewStatus === 'pending' || !!card.pendingBreed
  if (card.breed === target && !hadPending) {
    return { card, mode: 'noop', toast: '已经是这个品种了' }
  }
  // 不再审核：用户选的品种直接生效，识别结果留在 recognizedBreed 备查
  if (card.breedReviewId) {
    await db.collection('breed_reviews').doc(card.breedReviewId)
      .update({ data: { status: 'superseded', reviewedAt: Date.now() } })
      .catch(() => {})
  }
  await db.collection('cards').doc(cardId).update({
    data: {
      breed: target,
      confidence: 100,
      pendingBreed: '',
      breedReviewStatus: '',
      breedReviewId: '',
      recognizedBreed,
      // 头型跟品种走（英短圆脸、暹罗尖脸…）：标旧，让小屋重算
      ...(card.coat && card.breed !== target ? { coat: _.set(staleCoat(card.coat)) } : {})
    }
  })
  await recomputeStats(openid).catch((e) => console.warn('breed change stats fail', e))
  const again = await getCard(openid, cardId)
  return { card: again.card, mode: 'applied', toast: '已换成「' + target + '」' }
}

/**
 * 审核员名单：环境变量 / secrets.local.js 里的 ADMIN_OPENIDS（逗号分隔）
 * 未配置时为开发模式：只允许卡主审核自己的卡（上线前务必配置）
 */
function getAdminOpenIds() {
  const local = require('./recognize-config').loadLocalSecrets()
  const raw = process.env.ADMIN_OPENIDS || local.ADMIN_OPENIDS || ''
  const list = Array.isArray(raw) ? raw : String(raw).split(',')
  return list.map((s) => String(s).trim()).filter(Boolean)
}

async function loadCardForReview(openid, cardId) {
  if (!cardId) return null
  const admins = getAdminOpenIds()
  if (admins.length) {
    if (admins.indexOf(openid) < 0) return null
    try {
      const raw = await db.collection('cards').doc(cardId).get()
      return raw.data || null
    } catch (e) {
      return null
    }
  }
  const { card } = await getCard(openid, cardId)
  return card && cardBelongsTo(card, openid) ? card : null
}

async function reviewBreedChange(openid, event = {}) {
  // 不信任客户端传来的 approveBreed：目标品种只取审核单 / 卡上的 pendingBreed
  const { reviewId, approve } = event
  let { cardId } = event
  const admins = getAdminOpenIds()
  if (admins.length && admins.indexOf(openid) < 0) {
    return { error: '没有审核权限', code: 'FORBIDDEN' }
  }
  if (!admins.length) console.warn('[reviewBreedChange] ADMIN_OPENIDS 未配置，按开发模式仅允许卡主审核')
  let review = null
  if (reviewId) {
    try {
      const r = await db.collection('breed_reviews').doc(reviewId).get()
      review = r.data
      if (review) review._id = reviewId
    } catch (e) {
      /* ignore */
    }
  }
  if (!review && cardId) {
    try {
      const res = await db
        .collection('breed_reviews')
        .where({ cardId, status: 'pending' })
        .limit(1)
        .get()
      review = (res.data && res.data[0]) || null
    } catch (e) {
      /* ignore */
    }
  }

  // 审核表缺失时，只按卡上的 pendingBreed 落品种
  if (!review || review.status !== 'pending') {
    if (!cardId) return { error: '没有待审申请', code: 'GONE' }
    const card = await loadCardForReview(openid, cardId)
    if (!card) return { error: 'card not found', code: 'NOT_FOUND' }
    if (card.breedReviewStatus !== 'pending') return { error: '没有待审申请', code: 'GONE' }
    const toBreed = clampText(card.pendingBreed || '', 20)
    if (approve) {
      if (!toBreed) return { error: '缺少目标品种，无法通过', code: 'BAD_REQUEST' }
      await db.collection('cards').doc(cardId).update({
        data: {
          breed: toBreed,
          confidence: 100,
          pendingBreed: '',
          breedReviewStatus: 'approved',
          breedReviewId: '',
          ...(card.coat && card.breed !== toBreed ? { coat: _.set(staleCoat(card.coat)) } : {})
        }
      })
      return { card: await loadCardForReview(openid, cardId), toast: '审核已通过，品种已更新' }
    }
    await db.collection('cards').doc(cardId).update({
      data: { pendingBreed: '', breedReviewStatus: 'rejected', breedReviewId: '' }
    })
    return { card: await loadCardForReview(openid, cardId), toast: '审核未通过，仍保持原品种' }
  }

  const cid = review.cardId
  // 审核单对应的卡必须是自己的（开发模式）或调用者是审核员
  const reviewCard = await loadCardForReview(openid, cid)
  if (!reviewCard) return { error: 'card not found', code: 'NOT_FOUND' }
  if (!admins.length && review._openid && review._openid !== openid) {
    return { error: '没有审核权限', code: 'FORBIDDEN' }
  }
  const toBreed = clampText(review.toBreed || '', 20)
  if (approve) {
    if (!toBreed) return { error: '缺少目标品种，无法通过', code: 'BAD_REQUEST' }
    try {
      await db.collection('breed_reviews').doc(review._id).update({
        data: { status: 'approved', reviewedAt: Date.now(), reviewedBy: openid, toBreed }
      })
    } catch (e) {
      /* ignore */
    }
    await db.collection('cards').doc(cid).update({
      data: {
        breed: toBreed,
        confidence: 100,
        pendingBreed: '',
        breedReviewStatus: 'approved',
        breedReviewId: '',
        ...(reviewCard.coat && reviewCard.breed !== toBreed ? { coat: _.set(staleCoat(reviewCard.coat)) } : {})
      }
    })
    return { card: await loadCardForReview(openid, cid), toast: '审核已通过，品种已更新' }
  }
  try {
    await db.collection('breed_reviews').doc(review._id).update({
      data: { status: 'rejected', reviewedAt: Date.now(), reviewedBy: openid }
    })
  } catch (e) {
    /* ignore */
  }
  await db.collection('cards').doc(cid).update({
    data: { pendingBreed: '', breedReviewStatus: 'rejected', breedReviewId: '' }
  })
  return { card: await loadCardForReview(openid, cid), toast: '审核未通过，仍保持原品种' }
}

async function listBreedReviews(openid, { status } = {}) {
  const where = { _openid: openid }
  if (status) where.status = status
  let list = []
  try {
    const res = await db
      .collection('breed_reviews')
      .where(where)
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get()
    list = res.data || []
  } catch (e) {
    try {
      // 无索引 / 集合刚建时降级
      const res = await db.collection('breed_reviews').where({ _openid: openid }).limit(50).get()
      list = res.data || []
      if (status) list = list.filter((r) => r && r.status === status)
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    } catch (e2) {
      console.warn('listBreedReviews fail', e2)
      list = []
    }
  }

  // 再从图鉴 pending 卡补一轮，避免只有卡字段、审核表漏写
  try {
    const cardsRes = await listCards(openid, { limit: 100 })
    const pendingCards = (cardsRes.cards || []).filter(
      (c) => c && (c.breedReviewStatus === 'pending' || c.pendingBreed)
    )
    const have = {}
    list.forEach((r) => {
      if (r && r.cardId) have[r.cardId] = true
    })
    pendingCards.forEach((c) => {
      if (have[c._id]) return
      if (status && status !== 'pending') return
      list.push({
        _id: c.breedReviewId || `card_${c._id}`,
        _openid: openid,
        cardId: c._id,
        fromBreed: c.breed || '',
        toBreed: c.pendingBreed || '',
        recognizedBreed: c.recognizedBreed || '',
        status: 'pending',
        createdAt: c.createdAt || Date.now()
      })
    })
  } catch (e) {
    /* ignore */
  }

  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  return { list }
}

async function listMemories(openid, cardId) {
  // 云数据库一次最多给 100 条：常见面的老朋友记忆会超过，翻页取全（上限 1000 条）
  const memories = []
  const query = db.collection('memories').where({ _openid: openid, cardId }).orderBy('createdAt', 'asc')
  for (let offset = 0; offset < 1000; offset += 100) {
    const { data = [] } = await query.skip(offset).limit(100).get()
    memories.push(...data)
    if (data.length < 100) break
  }
  return { memories }
}

async function createMemory(openid, payload = {}) {
  const { card } = await getCard(openid, payload.cardId)
  if (!card) return { error: 'card not found', code: 'NOT_FOUND' }
  const identity = normalizePhotoIdentity(payload.photoIdentity)
  // 断网时先存在手机里、之后补传的记忆：clientId 防止重试时存两条，clientCreatedAt 保住当时的时间
  const clientId = clampText(payload.clientId || '', 64)
  if (clientId) {
    try {
      const dup = await db.collection('memories').where({ _openid: openid, clientId }).limit(1).get()
      if (dup.data && dup.data[0]) return { memory: dup.data[0], deduped: true }
    } catch (e) {
      /* 查不到就照常新建 */
    }
  }
  const doc = {
    _openid: openid,
    ownerOpenId: openid,
    cardId: payload.cardId,
    clientId,
    text: clampText(payload.text, 200),
    imageFileId: payload.imageFileId || '',
    imagePath: payload.imagePath || '',
    encounter: !!payload.encounter,
    // 发生时间：再遇见固定等于记录时间；相册老照片可以选过去的日期
    happenedAt: payload.encounter ? 0 : validPastTime(payload.happenedAt),
    createdAt: validPastTime(payload.clientCreatedAt) || Date.now()
  }
  if (!doc.happenedAt) doc.happenedAt = doc.createdAt
  const memory = await db.runTransaction(async (tx) => {
    const ref = tx.collection('cards').doc(payload.cardId)
    const current = await readDocument(ref)
    if (!cardBelongsTo(current, openid)) return null
    const result = await tx.collection('memories').add({ data: doc })
    const data = { memoryCount: _.inc(1) }
    if (identity) data.photoIdentities = appendIdentity(current.photoIdentities, identity)
    // 真实再遇见：遇见次数 +1，小屋亲密度大涨（与 miniprogram/utils/encounters.js 一致）
    if (doc.encounter) {
      const count = Number(current.encounterCount)
      data.encounterCount = (Number.isFinite(count) && count >= 1 ? Math.floor(count) : 1) + 1
      data.lastSeenAt = Math.max(Number(current.lastSeenAt) || 0, doc.createdAt)
      data.intimacy = Math.min(100, (Number(current.intimacy) || 0) + ENCOUNTER_INTIMACY)
    }
    await ref.update({ data })
    return { _id: result._id, ...doc }
  })
  if (!memory) return { error: 'card not found', code: 'NOT_FOUND' }
  await recomputeStats(openid).catch((e) => console.warn('create memory stats fail', e))
  return { memory }
}

async function deleteMemory(openid, memoryId) {
  // 已经不在了（另一台手机删过、补传重试）：当作删成功，免得小程序一直重试
  const memory = await readDocument(db.collection('memories').doc(String(memoryId || '')))
  if (!memory) return { ok: true, gone: true, cardId: '' }
  if (memory._openid !== openid) return { error: 'not found', code: 'NOT_FOUND' }
  await db.collection('memories').doc(memoryId).remove()
  const countRes = await db.collection('memories').where({ cardId: memory.cardId }).count()
  await db.collection('cards').doc(memory.cardId).update({ data: { memoryCount: countRes.total } })
  await recomputeStats(openid)
  return { ok: true, cardId: memory.cardId }
}

async function breedFilters(openid) {
  const cards = await queryOwnedCards(openid)
  const counts = Object.create(null)
  cards.forEach((c) => {
    counts[c.breed] = (counts[c.breed] || 0) + 1
  })
  const filters = Object.keys(counts)
    .map((breed) => ({ breed, count: counts[breed] }))
    .sort((a, b) => b.count - a.count)
  return { filters }
}

/** 预留：异步切磋胜负回写 */
async function reportDuelResult(openid, payload = {}) {
  const { card } = await getCard(openid, payload.myCardId)
  if (!card) return { error: 'card not found', code: 'NOT_FOUND' }
  const stats = card.recordStats || { duelWins: 0, duelLosses: 0, lastDuelAt: 0 }
  if (payload.outcome === 'win') stats.duelWins += 1
  else if (payload.outcome === 'lose') stats.duelLosses += 1
  stats.lastDuelAt = Date.now()
  await db.collection('cards').doc(payload.myCardId).update({ data: { recordStats: stats } })
  await db.collection('duels').add({
    data: {
      myCardId: payload.myCardId,
      peerCardId: payload.peerCardId || '',
      outcome: payload.outcome,
      createdAt: Date.now()
    }
  })
  return getCard(openid, payload.myCardId)
}

function todayKey(now = Date.now()) {
  const d = new Date(now)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

function relationId(openid, myCardId, friendOwnerOpenId, friendCardId) {
  return createHash('sha256').update(JSON.stringify([openid, myCardId, friendOwnerOpenId, friendCardId])).digest('hex')
}

// 明信片只带猫的立绘，和串门访客展示的信息范围一致。任何一方移除过对方，就不再安排它们相遇。
async function pickOutingFriend(tx, host, preferredId, openid, myCardId) {
  const roomIds = [host.displayCardId, ...(host.roomMateIds || [])]
  const ids = [...new Set([preferredId, ...roomIds].filter(Boolean))]
  for (const id of ids) {
    if (!roomIds.includes(id) || (isAway(host.outing) && host.outing.cardId === id)) continue
    const resident = await readDocument(tx.collection('cards').doc(id))
    if (!cardBelongsTo(resident, host._openid) || resident.memorial || resident.mediaRisky) continue
    const friends = tx.collection('cat_friends')
    const mine = await readDocument(friends.doc(relationId(openid, myCardId, host._openid, id)))
    const theirs = await readDocument(friends.doc(relationId(host._openid, id, openid, myCardId)))
    if ((mine && mine.hidden) || (theirs && theirs.hidden)) continue
    return catSnapshot(resident)
  }
  return null
}

async function recordCatFriend(tx, { openid, myCardId, friendOwnerOpenId, friend, visitId, now, moment }) {
  const id = relationId(openid, myCardId, friendOwnerOpenId, friend.cardId)
  const ref = tx.collection('cat_friends').doc(id)
  const previous = await readDocument(ref)
  if (previous && previous.hidden) return { ...previous, _id: id }
  const row = encounter(previous, { openid, myCardId, friendOwnerOpenId, friend, visitId, now, moment })
  if (row !== previous) await ref.set({ data: row })
  return { ...row, _id: id }
}

function buildReport(outing, card, showDistance, log) {
  const distLabel = formatDistanceLabel(outing.distanceKm, showDistance)
  const breed = card.breed
  let interactLine = '它在那里待了一会儿。'
  if (outing.pet) interactLine = '有人摸了摸它。'
  if (outing.fed) interactLine = outing.pet ? '有人摸了摸它。有人给了它一颗猫粮。' : '有人给了它一颗猫粮。'
  return {
    title: log.outcome === 'friend' ? '它带回了朋友的消息' : log.outcome === 'stroll' ? '它溜达回来啦' : '它带回了明信片',
    outcome: log.outcome,
    distanceLine: `${card.name || '你的' + ((['待识别', '识别中…', '未知小动物'].indexOf(breed) >= 0 ? '' : breed) || '小猫')}去了一趟「${distLabel}」`,
    behaviorLine: outing.behaviorText || '',
    interactLine,
    cardId: card._id || '',
    // 它的地盘：相遇地点文字（已模糊），明信片上提示用户出门找它
    territory: String(card.placeText || '').trim() === '已记录当前位置' ? '' : clampText(card.placeText || '', 30),
    catImage: log.catImage,
    behaviorIndex: log.behaviorIndex,
    friend: log.friend,
    pet: log.pet,
    fed: log.fed,
    simulated: log.simulated,
    createdAt: log.returnedAt
  }
}

/** 这只猫离开图鉴（送去流浪 / 删除）后，小屋该是什么样：同住的顶上来，没有就空着 */
function roomWithoutCard(current, cardId, remaining, now) {
  const roomMateIds = Array.isArray(current.roomMateIds)
    ? current.roomMateIds.filter((id) => id && id !== cardId)
    : []
  let displayCardId = current.displayCardId || ''
  if (displayCardId === cardId) {
    const next = remaining.find((item) => item._id !== cardId)
    displayCardId = roomMateIds.shift() || (next && next._id) || ''
  }
  const room = { displayCardId, roomMateIds }
  if (!isAway(current.outing) && current.outing.cardId === cardId) {
    room.outing = Object.assign({}, current.outing, {
      status: displayCardId ? 'home' : 'idle',
      cardId: displayCardId,
      homeSince: displayCardId ? now : 0,
      homeDuration: displayCardId ? randBetweenHours(6, 12) : 0
    })
  }
  return room
}

/**
 * 删除猫卡：只删自己这一份，不进流浪池（拍错了、拍重了、不想留了）。
 * 它的记忆、出门记录、云端照片一起删；别人猫友 / 来访记录里留着的它的照片也清掉。
 * 纪念的猫也可以删：这是用户自己的数据。
 */
async function deleteCard(openid, cardId) {
  const { card } = await getCard(openid, cardId)
  // 已经不在了（重复点、另一台设备删过）：当成功，让本机也清掉
  if (!card) return { ok: true, gone: true }

  const user = await ensureUser(openid)
  const { cards: remaining } = await listCards(openid, { limit: 2 })
  const now = Date.now()
  const active = await db.collection('visits').where({
    ownerOpenId: openid, guestCardId: cardId, status: 'active', leaveAt: _.gt(now)
  }).limit(100).get()
  if (active.data.some((v) => !v.fromReleased)) {
    const atFriend = active.data.some((v) => v.fromInvite)
    return {
      error: atFriend ? '它正在好友家串门，回来后才能删除' : '这只猫还在外面，回来后才能删除',
      code: 'CAT_AWAY'
    }
  }

  const result = await db.runTransaction(async (tx) => {
    const userRef = tx.collection('users').doc(user._id)
    const cardRef = tx.collection('cards').doc(cardId)
    const current = normalizeUser((await userRef.get()).data)
    const cat = await readDocument(cardRef)
    if (!cardBelongsTo(cat, openid)) return { ok: true, gone: true }
    if (isAway(current.outing) && current.outing.cardId === cardId) {
      return { error: '这只猫还在外面，回来后才能删除', code: 'CAT_AWAY' }
    }
    const room = roomWithoutCard(current, cardId, remaining, now)
    await cardRef.remove()
    await userRef.update({ data: room })
    return { ok: true, room }
  })
  if (!result.ok || result.gone) return result

  // 下面都是清理：卡已经删了，哪一步失败都不影响结果，只记日志
  const quiet = (label, job) => Promise.resolve().then(job).catch((e) => console.warn('[deleteCard]', label, e && (e.message || e.errMsg)))
  const files = [card.cutoutFileId, card.originalFileId, card.cutoutPath, card.originalPath].map(cloudFileOf)
  await quiet('memories', async () => {
    while (true) {
      const { data = [] } = await db.collection('memories').where({ _openid: openid, cardId }).limit(100).get()
      if (!data.length) break
      data.forEach((m) => files.push(cloudFileOf(m.imageFileId), cloudFileOf(m.imagePath)))
      await db.collection('memories').where({ _id: _.in(data.map((m) => m._id)) }).remove()
    }
  })
  await Promise.all([
    quiet('stats', () => recomputeStats(openid)),
    quiet('outingLogs', () => db.collection('outingLogs').where({ _openid: openid, cardId }).remove()),
    quiet('friends', () => db.collection('cat_friends').where({ _openid: openid, myCardId: cardId }).remove()),
    quiet('snapshots', () => clearRiskySnapshots(cardId))
  ])
  const fileList = files.filter((f, i) => f && files.indexOf(f) === i).slice(0, 50)
  if (fileList.length) {
    await quiet('files', async () => {
      // 收下的流浪卡片和原主人的「流浪的卡片」共用同一张图：还有人在用的不删
      const pool = db.collection('released_cats')
      const [byCutout, byOriginal] = await Promise.all([
        pool.where({ cutoutFileId: _.in(fileList) }).limit(100).get(),
        pool.where({ originalFileId: _.in(fileList) }).limit(100).get()
      ])
      const shared = {}
      ;[...(byCutout.data || []), ...(byOriginal.data || [])].forEach((r) => {
        shared[r.cutoutFileId] = true
        shared[r.originalFileId] = true
      })
      const own = fileList.filter((f) => !shared[f])
      if (own.length) await cloud.deleteFile({ fileList: own })
    })
  }
  return result
}

/**
 * 删除我的全部数据（注销）：猫卡、记忆、照片、出门和来访记录、猫友、流浪的卡片、提醒、用户资料。
 * 别人记录里我的猫：照片清掉，猫友关系解除。别人已经收下的流浪卡片归别人了，不动。
 * 举报记录留着（处理违规要用）。可以重复调用：中途超时再点一次会接着删。
 */
async function deleteAccount(openid, { confirm } = {}) {
  if (confirm !== 'DELETE') return { error: '需要再确认一次', code: 'BAD_REQUEST' }
  const failed = []
  const step = (label, job) => Promise.resolve().then(job).catch((e) => {
    // 这个环境里压根没建过的集合：没有东西可删，不算失败
    if (isMissingCollection(e)) return
    failed.push(label)
    console.warn('[deleteAccount]', label, e && (e.message || e.errMsg))
  })
  const files = []
  const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_x, i) => list.slice(i * size, (i + 1) * size))
  // 分批删：先取一批、记下要删的图，再按 id 删掉，直到取不到
  const purge = (name, where, collect) => step(name, async () => {
    while (true) {
      const { data = [] } = await db.collection(name).where(where).limit(100).get()
      if (!data.length) break
      if (collect) data.forEach(collect)
      await db.collection(name).where({ _id: _.in(data.map((d) => d._id)) }).remove()
    }
  })

  const cards = await queryOwnedCards(openid)
  const cardIds = cards.map((c) => c._id)
  cards.forEach((c) => files.push(c.cutoutFileId, c.originalFileId, c.cutoutPath, c.originalPath))

  // 别人记录里我的猫：照片清掉；我的猫在别人家的串门、别人猫友里的我，都撤掉
  for (const ids of chunks(cardIds, 50)) {
    await step('snapshots', () => clearRiskySnapshots(_.in(ids)))
    await step('duels', () => db.collection('duels').where({ myCardId: _.in(ids) }).remove())
  }
  await Promise.all([
    purge('memories', { _openid: openid }, (m) => files.push(m.imageFileId, m.imagePath)),
    purge('released_cats', { releasedBy: openid }, (r) => {
      files.push(r.cutoutFileId, r.originalFileId)
      if (r.card) files.push(r.card.cutoutFileId, r.card.originalFileId)
    }),
    step('friends', () => db.collection('cat_friends').where(_.or([{ _openid: openid }, { friendOwnerOpenId: openid }])).remove()),
    step('visits', () => db.collection('visits').where(_.or([{ hostOpenId: openid }, { ownerOpenId: openid }])).remove()),
    // usage_daily（当天抠图次数）不删：只有次数，留着防止靠反复注销刷额度
    ...['outingLogs', 'visitLogs', 'visit_invites', 'card_shares', 'breed_reviews', 'reminders', 'events']
      .map((name) => step(name, () => db.collection(name).where({ _openid: openid }).remove()))
  ])
  for (const ids of chunks(cardIds, 50)) {
    await step('cards', () => db.collection('cards').where({ _id: _.in(ids) }).remove())
  }

  // 照片：还有别人的卡在用的（收下的流浪卡片和原图共用）不删
  const own = files.map(cloudFileOf).filter((f, i, all) => f && all.indexOf(f) === i)
  for (const batch of chunks(own, 50)) {
    await step('files', async () => {
      const [byCutout, byOriginal, poolCutout, poolOriginal] = await Promise.all([
        db.collection('cards').where({ cutoutFileId: _.in(batch) }).limit(100).get(),
        db.collection('cards').where({ originalFileId: _.in(batch) }).limit(100).get(),
        db.collection('released_cats').where({ cutoutFileId: _.in(batch) }).limit(100).get(),
        db.collection('released_cats').where({ originalFileId: _.in(batch) }).limit(100).get()
      ])
      const inUse = {}
      ;[byCutout, byOriginal, poolCutout, poolOriginal].forEach((res) => (res.data || []).forEach((d) => {
        inUse[d.cutoutFileId] = true
        inUse[d.originalFileId] = true
      }))
      const free = batch.filter((f) => !inUse[f])
      if (free.length) await cloud.deleteFile({ fileList: free })
    })
  }

  // 有哪一步没删干净：用户记录先留着，让小程序提示再试一次
  if (failed.length) return { error: '还有一部分没删完，请再试一次', code: 'PARTIAL', failed }
  await db.collection('users').where({ _openid: openid }).remove()
  return { ok: true, cards: cardIds.length }
}

/** 送去流浪后的反悔期 */
const RELEASE_RECALL_MS = 24 * HOUR_MS
const RELEASE_TOAST = '它在门口准备出发，24 小时内还能叫回来。'

function cardSnapshot(card) {
  const copy = { ...card }
  delete copy._id
  return copy
}

/** 留着备召回的整卡只在云端用，不发给小程序 */
function withoutSnapshot(released) {
  if (!released || released.card === undefined) return released
  const copy = { ...released }
  delete copy.card
  return copy
}

/** 还在反悔期里：别人遇不到它 */
function isLeaving(released, now) {
  return !!released && released.status === 'leaving' && released.goAt > now
}

async function releaseCard(openid, cardId) {
  const { card } = await getCard(openid, cardId)
  if (!card) {
    const { data } = await db.collection('released_cats').where({ releasedBy: openid, cardId }).limit(1).get()
    return data && data[0]
      ? { ok: true, released: withoutSnapshot(data[0]), toast: RELEASE_TOAST }
      : { error: 'card not found', code: 'NOT_FOUND' }
  }

  const user = await ensureUser(openid)
  const { cards: remaining } = await listCards(openid, { limit: 2 })
  // 兼容旧版在切换展示猫时丢失行程引用，但访问还未结束的记录。
  const now = Date.now()
  const active = await db.collection('visits').where({
    ownerOpenId: openid, guestCardId: cardId, status: 'active', leaveAt: _.gt(now)
  }).limit(100).get()
  if (active.data.some((v) => !v.fromReleased)) {
    // 好友邀请的串门不改主人小屋里的状态：主人看到它还在家，提示要说清楚是在好友家
    const atFriend = active.data.some((v) => v.fromInvite)
    return {
      error: atFriend ? '它正在好友家串门，回来后才能送去流浪' : '这只猫还在外面，回来后才能送去流浪',
      code: 'CAT_AWAY'
    }
  }

  const result = await db.runTransaction(async (tx) => {
    const userRef = tx.collection('users').doc(user._id)
    const cardRef = tx.collection('cards').doc(cardId)
    const current = normalizeUser((await userRef.get()).data)
    const cat = await readDocument(cardRef)
    if (!cardBelongsTo(cat, openid)) return { error: 'card not found', code: 'NOT_FOUND' }
    if (isAway(current.outing) && current.outing.cardId === cardId) {
      return { error: '这只猫还在外面，回来后才能送去流浪', code: 'CAT_AWAY' }
    }
    if (cat.memorial) return { error: '纪念的猫会一直留在你的手帐里', code: 'MEMORIAL' }

    const room = roomWithoutCard(current, cardId, remaining, now)

    const released = {
      _openid: openid,
      ownerOpenId: openid,
      cardId,
      breed: cat.breed || '待识别',
      name: cat.name || '',
      // 流浪卡片会出现在别人小屋：图片没过内容安全就不带图
      cutoutPath: cat.mediaRisky ? '' : cat.cutoutPath || '',
      originalPath: cat.mediaRisky ? '' : cat.originalPath || '',
      cutoutFileId: cat.mediaRisky ? '' : cat.cutoutFileId || '',
      originalFileId: cat.mediaRisky ? '' : cat.originalFileId || '',
      coat: cat.coat || null,
      releasedBy: openid,
      releasedAt: now,
      visitCount: 0,
      lastVisitAt: 0,
      // 先在门口等 24 小时：这段时间别人遇不到它，主人可以叫回来；到点才真正去流浪
      status: 'leaving',
      goAt: now + RELEASE_RECALL_MS,
      // 整张卡留一份，召回时原样放回图鉴；出发后删掉，不带着地点、备注去流浪
      card: cardSnapshot(cat),
      adoptedBy: '',
      adoptedAt: 0,
      adoptedCardId: ''
    }
    const added = await tx.collection('released_cats').add({ data: released })
    await cardRef.remove()
    await userRef.update({ data: room })
    return { ok: true, room, released: withoutSnapshot({ _id: added._id, ...released }), toast: RELEASE_TOAST }
  })
  if (result.ok) {
    await recomputeStats(openid).catch((e) => console.warn('release stats fail', e))
  }
  return result
}

/** 到点了：真正去流浪。删掉留着备召回的整卡，猫友关系这时才解除 */
async function departReleased(released) {
  await db.collection('released_cats').doc(released._id).update({
    data: { status: 'wandering', card: _.remove() }
  })
  await db.collection('cat_friends').where({ _openid: released.releasedBy, myCardId: released.cardId }).remove()
    .catch((e) => console.warn('release friends fail', e && (e.message || e.errMsg)))
}

/** 24 小时内把准备去流浪的卡叫回来：原样放回图鉴（记忆、猫友都还在），不自动放回小屋 */
async function recallReleased(openid, { releasedId, cardId } = {}) {
  let id = String(releasedId || '')
  if (!id && cardId) {
    const { data = [] } = await db.collection('released_cats').where({ releasedBy: openid, cardId }).limit(1).get()
    id = data[0] ? data[0]._id : ''
  }
  if (!id) return { error: '找不到这张卡片', code: 'NOT_FOUND' }
  const now = Date.now()
  const result = await db.runTransaction(async (tx) => {
    const releasedRef = tx.collection('released_cats').doc(id)
    const released = await readDocument(releasedRef)
    if (!released || released.releasedBy !== openid) return { error: '找不到这张卡片', code: 'NOT_FOUND' }
    if (released.status !== 'leaving' || !(released.goAt > now) || !released.card) {
      return { error: '它已经出发了，叫不回来了', code: 'TOO_LATE' }
    }
    const cardRef = tx.collection('cards').doc(released.cardId)
    let card = await readDocument(cardRef)
    if (!card) {
      card = { ...released.card, _openid: openid, ownerOpenId: openid }
      delete card._id
      await cardRef.set({ data: card })
    }
    await releasedRef.remove()
    return { ok: true, card: { ...card, _id: released.cardId } }
  })
  if (result.ok) await recomputeStats(openid).catch((e) => console.warn('recall stats fail', e))
  return result
}

/** 把放生池里的猫随机送到当前小屋串门 */
async function maybeSpawnReleasedVisitor(openid, now) {
  const user = await ensureUser(openid)
  if (!(user.settings || defaultSettings()).allowVisitors) return null
  const active = await db.collection('visits').where({ hostOpenId: openid, status: 'active' }).count()
  if ((active.total || 0) > 0) return null

  const last = user._lastReleasedVisitorAt || 0
  if (now - last < 2 * 60 * 60 * 1000) return null
  if (Math.random() > 0.35) return null

  let pool = []
  try {
    const res = await db
      .collection('released_cats')
      .where({ status: 'wandering' })
      .orderBy('releasedAt', 'desc')
      .limit(40)
      .get()
    pool = res.data || []
    // 反悔期满了、还没人碰过的：这时才算进流浪的队伍
    const due = await db.collection('released_cats').where({ status: 'leaving', goAt: _.lte(now) }).limit(20).get()
    pool = pool.concat(due.data || [])
  } catch (e) {
    try {
      const res = await db.collection('released_cats').limit(40).get()
      pool = (res.data || []).filter((r) => r.status === 'wandering' || (r.status === 'leaving' && r.goAt <= now))
    } catch (e2) {
      return null
    }
  }
  if (!pool.length) return null

  const others = pool.filter((r) => r.releasedBy !== openid)
  const pick = (others.length ? others : pool)[Math.floor(Math.random() * (others.length ? others.length : pool.length))]
  if (!pick) return null

  const behaviorText =
    pick.releasedBy === openid
      ? '它在门口停了一会儿，好像认出了这里。'
      : pick.name
        ? `流浪的「${pick.name}」来串门了。`
        : '一张流浪的猫卡路过你家，停了下来。'

  let departed = null
  return db.runTransaction(async (tx) => {
    const userRef = tx.collection('users').doc(user._id)
    const releasedRef = tx.collection('released_cats').doc(pick._id)
    const current = normalizeUser((await userRef.get()).data)
    const released = await readDocument(releasedRef)
    if (!current.settings.allowVisitors || now - (current._lastReleasedVisitorAt || 0) < 2 * HOUR_MS) return null
    if (!released || isLeaving(released, now)) return null
    if (released.status !== 'wandering' && released.status !== 'leaving') return null
    departed = released.status === 'leaving' ? released : null

    const added = await tx.collection('visits').add({
      data: {
        hostOpenId: openid,
        ownerOpenId: released.releasedBy || 'released',
        guestCardId: released.cardId || '',
        releasedId: released._id,
        breed: released.breed || '待识别',
        name: released.name || '',
        coat: released.coat || null,
        cutoutPath: released.cutoutFileId || released.cutoutPath || '',
        behaviorText,
        distanceKm: Math.round((0.5 + Math.random() * 7.5) * 10) / 10,
        arriveAt: now,
        leaveAt: now + randBetweenHours(1, 4),
        status: 'active',
        petByHost: false,
        fedByHost: false,
        seenLeft: false,
        fromReleased: true,
        canAdopt: true
      }
    })
    await releasedRef.update({
      data: {
        status: 'visiting', visitCount: (released.visitCount || 0) + 1, lastVisitAt: now,
        ...(departed ? { card: _.remove() } : {})
      }
    })
    await userRef.update({ data: { _lastReleasedVisitorAt: now } })
    return added._id
  }).then(async (visitId) => {
    if (visitId && departed) {
      await db.collection('cat_friends').where({ _openid: departed.releasedBy, myCardId: departed.cardId }).remove()
        .catch((e) => console.warn('release friends fail', e && (e.message || e.errMsg)))
    }
    return visitId
  })
}

async function readDocument(ref) {
  try {
    return (await ref.get()).data || null
  } catch (e) {
    if (e.errCode === -502001 && /not exist|not found|不存在/i.test(e.message || e.errMsg || '')) return null
    throw e
  }
}

async function writeVisitLog(store, openid, entry) {
  await store.collection('visitLogs').add({
    data: { _openid: openid, createdAt: Date.now(), ...entry }
  })
}

async function finishVisit(tx, visit, now, { adopted = false, released } = {}) {
  if (visit.loggedInbound) return
  const visitRef = tx.collection('visits').doc(visit._id)
  if (visit.releasedId && !adopted && visit.status === 'active') {
    const releasedRef = tx.collection('released_cats').doc(visit.releasedId)
    const current = await readDocument(releasedRef)
    if (current && current.status === 'visiting') {
      await releasedRef.update({ data: { status: 'wandering' } })
    }
  }
  if (visit.hostOpenId && !visit.hostOpenId.startsWith('mock_')) {
    const leaveAt = adopted ? now : visit.leaveAt || now
    await writeVisitLog(tx, visit.hostOpenId, {
      direction: 'inbound',
      visitId: visit._id,
      breed: visit.breed || '小猫',
      name: (released && released.name) || visit.name || '',
      cutoutPath: visit.cutoutPath || '',
      behaviorText: visit.behaviorText || '',
      ...(Number.isInteger(visit.behaviorIndex) ? { behaviorIndex: visit.behaviorIndex } : {}),
      ...(visit.friend ? { friend: visit.friend } : {}),
      distanceKm: visit.distanceKm || 0,
      fromReleased: !!visit.fromReleased,
      pet: !!visit.petByHost,
      fed: !!visit.fedByHost,
      adopted: adopted || !!visit.adoptedByHost,
      arriveAt: visit.arriveAt || 0,
      leaveAt,
      at: leaveAt
    })
  }
  const data = { status: 'left', loggedInbound: true }
  if (adopted) Object.assign(data, { seenLeft: true, adoptedByHost: true, canAdopt: false })
  await visitRef.update({ data })
}

async function expireHostVisits(openid, now) {
  const visits = db.collection('visits')
  const { data = [] } = await visits.where({ hostOpenId: openid, status: 'active' }).limit(100).get()
  for (const candidate of data) {
    if (now < candidate.leaveAt) continue
    await db.runTransaction(async (tx) => {
      const visit = await readDocument(tx.collection('visits').doc(candidate._id))
      if (visit && visit.status === 'active' && now >= visit.leaveAt) {
        await finishVisit(tx, visit, now)
      }
    })
  }
}

async function backfillInboundVisitLogs(openid) {
  const { data = [] } = await db.collection('visits')
    .where({ hostOpenId: openid, status: 'left' })
    .orderBy('leaveAt', 'desc').limit(100).get()
  for (const candidate of data) {
    if (candidate.loggedInbound) continue
    await db.runTransaction(async (tx) => {
      const visit = await readDocument(tx.collection('visits').doc(candidate._id))
      if (visit && visit.status === 'left') await finishVisit(tx, visit, Date.now())
    })
  }
}

function releasedStatusView(raw, visitingMap, now = Date.now()) {
  if (!raw) return raw
  const item = withoutSnapshot(raw)
  if (isLeaving(item, now)) {
    return { ...item, status: 'leaving', statusLabel: '准备出发', statusTone: 'leaving', canRecall: true, recallUntil: item.goAt }
  }
  if (item.status === 'adopted') {
    return { ...item, status: 'adopted', statusLabel: '卡片已被收下', statusTone: 'adopted' }
  }
  if (item.status === 'visiting' || (visitingMap && visitingMap[item._id])) {
    return { ...item, status: 'visiting', statusLabel: '正在别人家串门', statusTone: 'visiting' }
  }
  return { ...item, status: 'wandering', statusLabel: '流浪中', statusTone: 'wandering' }
}

async function listMyReleased(openid) {
  let list = []
  try {
    const res = await db
      .collection('released_cats')
      .where({ releasedBy: openid })
      .orderBy('releasedAt', 'desc')
      .limit(50)
      .get()
    list = res.data || []
  } catch (e) {
    const res = await db.collection('released_cats').where({ releasedBy: openid }).limit(50).get()
    list = (res.data || []).sort((a, b) => (b.releasedAt || 0) - (a.releasedAt || 0))
  }

  const visitingMap = {}
  try {
    const active = await db.collection('visits').where({ status: 'active', fromReleased: true }).limit(50).get()
    ;(active.data || []).forEach((v) => {
      if (v.releasedId) visitingMap[v.releasedId] = true
    })
  } catch (e) {
    /* ignore */
  }

  // 反悔期满的顺手送出门（没人来访时也不会一直挂着「准备出发」）
  const now = Date.now()
  for (const item of list) {
    if (item.status !== 'leaving' || item.goAt > now) continue
    await departReleased(item).catch((e) => console.warn('depart released fail', e && (e.message || e.errMsg)))
    item.status = 'wandering'
  }

  return { list: list.map((item) => releasedStatusView(item, visitingMap, now)) }
}

async function adoptVisitor(openid, { visitId, geo, placeText } = {}) {
  if (!visitId) return { error: 'bad visit', code: 'BAD_REQUEST' }
  // 定位可选：没有坐标也能收下，之后在足迹页补
  const nextGeo = normalizeGeo(geo)
  await ensureUser(openid)
  const result = await db.runTransaction(async (tx) => {
    const now = Date.now()
    const visit = await readDocument(tx.collection('visits').doc(visitId))
    if (!visit || visit.hostOpenId !== openid) {
      return { error: '小猫已经走了', code: 'GONE' }
    }
    if (!visit.fromReleased || !visit.releasedId) {
      return { error: '这只不是流浪的卡片', code: 'BAD_REQUEST' }
    }
    const releasedRef = tx.collection('released_cats').doc(visit.releasedId)
    const released = await readDocument(releasedRef)
    if (visit.adoptedByHost && released && released.adoptedBy === openid && released.adoptedCardId) {
      const card = await readDocument(tx.collection('cards').doc(released.adoptedCardId))
      if (cardBelongsTo(card, openid)) return { card, toast: '你收下了它的卡片' }
    }
    if (visit.status !== 'active' || now >= visit.leaveAt) {
      return { error: '小猫已经走了', code: 'GONE' }
    }
    if (!released || released.status === 'adopted') {
      return { error: '它的卡片已经被别人收下了', code: 'GONE' }
    }

    const doc = buildCard(openid, {
      cutoutPath: released.cutoutFileId || released.cutoutPath || visit.cutoutPath || '',
      originalPath: released.originalFileId || released.originalPath || '',
      cutoutFileId: released.cutoutFileId || '',
      originalFileId: released.originalFileId || '',
      breed: released.breed || visit.breed || '待识别',
      name: released.name || '',
      confidence: 100,
      note: '在门口收下的流浪卡片',
      placeText: placeText || '我家门口',
      intimacy: 18,
      mattingFailed: !(released.cutoutFileId || released.cutoutPath)
    }, nextGeo)
    doc.adoptedFromReleasedId = released._id
    const added = await tx.collection('cards').add({ data: doc })
    await releasedRef.update({
      data: { status: 'adopted', adoptedBy: openid, adoptedAt: now, adoptedCardId: added._id }
    })
    await finishVisit(tx, visit, now, { adopted: true, released })
    return { card: { _id: added._id, ...doc }, toast: '你收下了它的卡片' }
  })
  if (result.card) await recomputeStats(openid).catch((e) => console.warn('adoption stats fail', e))
  return result
}

/** 集合不存在时自动建（visit_invites 是新加的集合） */
async function addWithCollection(name, data) {
  try {
    return await db.collection(name).add({ data })
  } catch (e) {
    try {
      await db.createCollection(name)
    } catch (err) {
      /* 已存在或无权限：交给下面重试报错 */
    }
    return db.collection(name).add({ data })
  }
}

const INVITE_TTL_MS = 3 * 24 * HOUR_MS
const INVITE_MAX_GUESTS = 20

/** 邀请好友接待我的猫：只生成一个邀请 id，分享链接里不带 openid */
async function createVisitInvite(openid, { cardId } = {}) {
  const { card } = await getCard(openid, cardId)
  if (!card) return { error: '找不到这只猫', code: 'NOT_FOUND' }
  if (card.memorial) return { error: '它在喵星，不去串门啦', code: 'MEMORIAL' }
  const now = Date.now()
  const added = await addWithCollection('visit_invites', {
    _openid: openid,
    cardId: card._id,
    createdAt: now,
    expiresAt: now + INVITE_TTL_MS,
    acceptedBy: []
  })
  return { inviteId: added._id, expiresAt: now + INVITE_TTL_MS }
}

/** 好友打开邀请：邀请人的猫来好友小屋串门 1~4 小时 */
async function acceptVisitInvite(openid, { inviteId } = {}) {
  if (!inviteId) return { error: '邀请无效', code: 'BAD_REQUEST' }
  const host = await ensureUser(openid)
  if (!host.settings.allowVisitors) {
    return { error: '你关掉了来访，先在设置里打开「允许来访」', code: 'VISITORS_OFF' }
  }
  const now = Date.now()
  return db.runTransaction(async (tx) => {
    const ref = tx.collection('visit_invites').doc(inviteId)
    const invite = await readDocument(ref)
    if (!invite) return { error: '邀请已失效', code: 'GONE' }
    if (invite._openid === openid) return { error: '这是你自己的猫，发给好友试试', code: 'SELF' }
    if (now > invite.expiresAt) return { error: '邀请过期了', code: 'GONE' }
    const accepted = Array.isArray(invite.acceptedBy) ? invite.acceptedBy : []
    if (accepted.indexOf(openid) >= 0) return { ok: true, already: true, toast: '它已经来过你家啦' }
    if (accepted.length >= INVITE_MAX_GUESTS) return { error: '这只猫今天串门太多次了', code: 'GONE' }
    const card = await readDocument(tx.collection('cards').doc(invite.cardId))
    if (!cardBelongsTo(card, invite._openid)) return { error: '这只猫已经不在了', code: 'GONE' }

    const picked = pickBehavior(-1)
    const leaveAt = now + randBetweenHours(1, 4)
    const visit = {
      hostOpenId: openid,
      ownerOpenId: invite._openid,
      guestCardId: card._id,
      breed: card.breed || '小猫',
      name: card.name || '',
      cutoutPath: card.mediaRisky ? '' : card.cutoutFileId || card.cutoutPath || card.originalFileId || card.originalPath || '',
      behaviorText: picked.text,
      behaviorIndex: picked.index,
      friend: null,
      coat: card.coat || null,
      distanceKm: Math.round((0.5 + Math.random() * 7.5) * 10) / 10,
      arriveAt: now,
      leaveAt,
      status: 'active',
      petByHost: false,
      fedByHost: false,
      seenLeft: false,
      fromInvite: true
    }
    const added = await tx.collection('visits').add({ data: visit })
    await ref.update({ data: { acceptedBy: accepted.concat(openid) } })
    // 邀请人那边记一笔：我的猫去好友家串门了
    await writeVisitLog(tx, invite._openid, {
      direction: 'outbound',
      fromInvite: true,
      visitId: added._id,
      cardId: card._id,
      breed: visit.breed,
      name: visit.name,
      cutoutPath: visit.cutoutPath,
      behaviorText: visit.behaviorText,
      behaviorIndex: visit.behaviorIndex,
      distanceKm: visit.distanceKm,
      leftAt: now,
      leaveAt,
      at: now
    })
    return { ok: true, visitId: added._id, toast: '好友的猫来串门了' }
  })
}

// ================= 分享：好友点开能看到这只猫（只读，不含地点和备注） =================

function cloudFileOf(path) {
  return /^cloud:\/\//.test(path || '') ? path : ''
}

async function tempUrlOf(fileId) {
  if (!fileId) return ''
  try {
    const res = await cloud.getTempFileURL({ fileList: [fileId] })
    const file = res && res.fileList && res.fileList[0]
    return (file && file.tempFileURL) || ''
  } catch (e) {
    return ''
  }
}

/** 创建分享：猫卡（同一只猫复用同一个分享）或明信片（存一份快照） */
async function createShare(openid, { kind, cardId, postcard } = {}) {
  const { card } = await getCard(openid, cardId)
  if (!card) return { error: '找不到这只猫', code: 'NOT_FOUND' }
  const isPostcard = kind === 'postcard'
  if (!isPostcard) {
    try {
      const found = await db.collection('card_shares')
        .where({ _openid: openid, kind: 'card', cardId: card._id }).limit(1).get()
      if (found.data && found.data[0]) return { shareId: found.data[0]._id }
    } catch (e) {
      /* 集合还没建：下面 add 时会自动建 */
    }
  }
  const doc = { _openid: openid, kind: isPostcard ? 'postcard' : 'card', cardId: card._id, createdAt: Date.now() }
  if (isPostcard) {
    const p = postcard || {}
    doc.postcard = {
      title: clampText(p.title || '', 30),
      line: clampText(p.line || '', 60),
      story: clampText(p.story || '', 200)
    }
    // 明信片里有猫名、地点等用户文字：没过内容安全的段落不放进分享
    const blocked = await security.checkTexts(openid, doc.postcard, security.SCENE.SOCIAL_LOG)
    blocked.forEach((k) => { doc.postcard[k] = '' })
  }
  const added = await addWithCollection('card_shares', doc)
  return { shareId: added._id }
}

/** 任何人凭分享 id 只读查看：名字、品种、贴纸、遇见次数；不给地点、备注、openid */
async function getSharedCard(openid, { shareId } = {}) {
  if (!shareId) return { error: '分享链接不完整', code: 'BAD_REQUEST' }
  let share = null
  try {
    share = (await db.collection('card_shares').doc(shareId).get()).data
  } catch (e) {
    share = null
  }
  if (!share) return { error: '这张分享已经失效了', code: 'GONE' }
  let card = null
  try {
    card = (await db.collection('cards').doc(share.cardId).get()).data
  } catch (e) {
    card = null
  }
  if (!card || !cardBelongsTo(card, share._openid)) {
    return { error: '这只猫已经不在手帐里了', code: 'GONE' }
  }
  let owner = null
  try {
    const res = await db.collection('users').where({ _openid: share._openid }).limit(1).get()
    owner = res.data && res.data[0]
  } catch (e) {
    owner = null
  }
  const image = card.mediaRisky ? '' : await tempUrlOf(
    cloudFileOf(card.cutoutFileId) || cloudFileOf(card.cutoutPath) || cloudFileOf(card.originalFileId)
  )
  const count = Number(card.encounterCount)
  const shotAt = Number(card.shotAt) || 0
  return {
    share: {
      kind: share.kind || 'card',
      isOwner: share._openid === openid,
      cardId: share._openid === openid ? card._id : '',
      ownerName: clampText((owner && owner.nickName) || '猫友', 12),
      name: clampText(card.name || '', 12),
      breed: card.breed || '',
      image,
      encounterCount: Number.isFinite(count) && count >= 1 ? Math.floor(count) : 1,
      memorial: !!card.memorial,
      metAt: validPastTime(card.metAt) || shotAt,
      memorialAt: Number(card.memorialAt) || 0,
      knownDays: shotAt ? Math.max(1, Math.floor((Date.now() - shotAt) / (24 * HOUR_MS)) + 1) : 1,
      shotAt,
      postcard: share.postcard || null
    }
  }
}

/** 海报上的小程序码：扫码直达分享查看页（scene 只放分享 id） */
async function getShareQrCode(openid, { shareId, envVersion } = {}) {
  if (!shareId || String(shareId).length > 32) return { error: '分享 id 不合法', code: 'BAD_REQUEST' }
  let share = null
  try {
    share = (await db.collection('card_shares').doc(shareId).get()).data
  } catch (e) {
    share = null
  }
  if (!share || share._openid !== openid) return { error: '找不到这张分享', code: 'NOT_FOUND' }
  const env = ['develop', 'trial', 'release'].indexOf(envVersion) >= 0 ? envVersion : 'release'
  const res = await cloud.openapi.wxacode.getUnlimited({
    scene: String(shareId),
    page: 'pages/share-card/share-card',
    checkPath: false,
    envVersion: env,
    width: 280
  })
  return { image: Buffer.from(res.buffer).toString('base64'), contentType: res.contentType || 'image/png' }
}

const HOST_SAMPLE = 30

/** 随机抽一批愿意接待的用户；不支持抽样的环境退回普通查询 */
async function sampleHosts(excludeOpenId) {
  try {
    const { list = [] } = await db.collection('users').aggregate()
      .match({ 'settings.allowVisitors': true, _openid: _.neq(excludeOpenId) })
      .sample({ size: HOST_SAMPLE })
      .end()
    return list
  } catch (e) {
    console.warn('sample hosts fail, use plain query', e && (e.message || e.errMsg))
    const { data = [] } = await db.collection('users').where({ 'settings.allowVisitors': true }).limit(100).get()
    return data.filter((u) => u._openid !== excludeOpenId).sort(() => Math.random() - 0.5).slice(0, HOST_SAMPLE)
  }
}

/** 这趟去哪：优先老朋友家，再随机一家；没人能接待时由故事猫作伴 */
async function planVisit(openid, guestCardId, now) {
  const { data: relations = [] } = await db.collection('cat_friends')
    .where({ _openid: openid, myCardId: guestCardId }).orderBy('lastMetAt', 'desc').limit(100).get()
  const storyRows = relations.filter((r) => r.friend && r.friend.simulated)
  const storyFriend = pickStoryFriend(
    storyRows.filter((r) => !r.hidden).map((r) => r.friendCardId),
    storyRows.filter((r) => r.hidden).map((r) => r.friendCardId)
  )

  // 老朋友不受随机抽样范围限制
  const friends = relations.filter((r) => !r.hidden && !(r.friend && r.friend.simulated))
    .sort((a, b) => Number(b.isClose) - Number(a.isClose)).slice(0, 10)
  const preferred = []
  if (friends.length && Math.random() < 0.65) {
    const { data: owners = [] } = await db.collection('users')
      .where({ _openid: _.in([...new Set(friends.map((r) => r.friendOwnerOpenId))]) }).limit(20).get()
    for (const relation of friends) {
      const host = owners.find((u) => u._openid === relation.friendOwnerOpenId)
      if (!host || host._openid === openid || !host.settings || !host.settings.allowVisitors) continue
      if (![host.displayCardId, ...(host.roomMateIds || [])].includes(relation.friendCardId)) continue
      if (isAway(host.outing) && host.outing.cardId === relation.friendCardId) continue
      preferred.push({ ...host, preferredFriendId: relation.friendCardId })
    }
  }
  const candidates = [...preferred, ...await sampleHosts(openid)].filter((h) => !((h.outingVisitUntil || 0) > now))
  if (!candidates.length) return { host: null, storyFriend }
  // 一次查出哪些小屋已有访客
  const { data: active = [] } = await db.collection('visits')
    .where({ hostOpenId: _.in([...new Set(candidates.map((h) => h._openid))]), status: 'active' }).limit(100).get()
  const busy = new Set(active.map((v) => v.hostOpenId))
  return { host: candidates.find((h) => !busy.has(h._openid)) || null, storyFriend }
}

/** 当前阶段本该在什么时候结束 */
function outingDueAt(outing) {
  if (outing.status === 'out') return outing.leftAt + outing.travelDuration
  if (outing.status === 'visiting') return outing.visitArriveAt + outing.visitDuration
  return outing.homeSince + outing.homeDuration
}

function needsOutingTick(user, now) {
  const outing = user.outing
  if (outing.status === 'out') return now - outing.leftAt >= outing.travelDuration
  if (outing.status === 'visiting') return now - outing.visitArriveAt >= outing.visitDuration
  const cardId = user.displayCardId || ''
  if (!cardId) return outing.status !== 'idle'
  if (!user.settings.allowMyCatOut) return false
  return outing.status !== 'home' || outing.cardId !== cardId ||
    now - outing.homeSince >= outing.homeDuration
}

/**
 * 把没打开小程序期间错过的阶段一次补完，最多补到回家为止（到家后从现在重新计时）。
 * 去真实用户家做客从现在开始算，好让对方有机会摸摸它。
 */
async function advanceOuting(openid, user, now) {
  let current = user
  for (let i = 0; i < 4 && needsOutingTick(current, now); i++) {
    const before = current.outing.status
    current = await advanceOutingSafely(openid, current, now)
    if (current.outing.status === before || before === 'visiting') break
  }
  return current
}

/** 兜底：找人家、记猫友出错时，这趟就当自己溜达，照常走完回家，不把猫卡在外面 */
async function advanceOutingSafely(openid, user, now) {
  try {
    return await advanceOutingStep(openid, user, now)
  } catch (e) {
    if (user.outing.status !== 'out') throw e
    console.warn('plan visit fail, go for a plain stroll', e && (e.message || e.errMsg))
    if (isMissingCollection(e)) await ensureCollections()
    return advanceOutingStep(openid, user, now, { plain: true })
  }
}

async function advanceOutingStep(openid, user, now, { plain = false } = {}) {
  if (!needsOutingTick(user, now)) return user
  const { host, storyFriend } = user.outing.status === 'out' && !plain
    ? await planVisit(openid, user.outing.cardId, now)
    : { host: null, storyFriend: null }
  const meetsFriend = user.outing.status === 'out' && Math.random() < 0.4
  return db.runTransaction(async (tx) => {
    const userRef = tx.collection('users').doc(user._id)
    const current = normalizeUser((await userRef.get()).data)
    if (!needsOutingTick(current, now)) return current
    const outing = current.outing
    const dueAt = Math.min(now, outingDueAt(outing) || now)
    const cardId = isAway(outing) ? outing.cardId : current.displayCardId
    const card = cardId ? await readDocument(tx.collection('cards').doc(cardId)) : null
    const owned = cardBelongsTo(card, openid)
    if (!owned && !isAway(outing) && cardId) return current
    if (!owned) {
      Object.assign(outing, { status: 'idle', cardId: '', visitId: '', hostKey: '' })
    } else if (!isAway(outing) && (outing.status !== 'home' || outing.cardId !== cardId)) {
      Object.assign(outing, {
        status: 'home', cardId, homeSince: now, homeDuration: randBetweenHours(6, 12)
      })
    } else if (outing.status === 'home' && card.memorial) {
      // 纪念的猫不出门：安静待在小屋里，很久才再检查一次
      Object.assign(outing, { homeSince: now, homeDuration: 30 * 24 * HOUR_MS })
    } else if (outing.status === 'home') {
      Object.assign(outing, {
        status: 'out', leftAt: dueAt, travelDuration: randBetweenHours(2, 6),
        pet: false, fed: false, visitId: '', hostKey: ''
      })
    } else if (outing.status === 'out') {
      const picked = pickBehavior(outing.lastBehaviorIndex)
      const distanceKm = Math.round((0.5 + Math.random() * 7.5) * 10) / 10
      const visitDuration = randBetweenHours(2, 6)
      const currentHost = host ? await readDocument(tx.collection('users').doc(host._id)) : null
      const visitingHost = currentHost && currentHost.settings && currentHost.settings.allowVisitors && !(currentHost.outingVisitUntil > now) ? currentHost : null
      const hostOpenId = visitingHost ? visitingHost._openid : 'mock_' + openid
      const arriveAt = visitingHost ? now : dueAt
      let friend = visitingHost ? null : storyFriend
      if (visitingHost && (meetsFriend || host.preferredFriendId)) {
        friend = await pickOutingFriend(tx, visitingHost, host.preferredFriendId, openid, cardId)
      }
      const outcome = pickOutcome(friend)
      const added = await tx.collection('visits').add({
        data: {
          hostOpenId, ownerOpenId: openid, guestCardId: cardId,
          breed: card.breed || '小猫',
          name: card.name || '',
          cutoutPath: card.mediaRisky ? '' : card.cutoutFileId || card.cutoutPath || card.originalFileId || card.originalPath || '',
          behaviorText: picked.text, behaviorIndex: picked.index, friend, outcome, coat: card.coat || null,
          distanceKm, arriveAt, leaveAt: arriveAt + visitDuration,
          status: 'active', petByHost: false, fedByHost: false, seenLeft: false
        }
      })
      if (visitingHost) {
        // 对主人文档的事务写入避免两个出门行程同时占用同一个小屋。
        await tx.collection('users').doc(visitingHost._id).update({ data: { outingVisitUntil: now + visitDuration } })
      }
      if (friend) {
        const base = { visitId: added._id, now: arriveAt }
        const relation = await recordCatFriend(tx, {
          ...base, openid, myCardId: cardId, friendOwnerOpenId: hostOpenId, friend,
          moment: { index: picked.index, side: 'guest' }
        })
        if (visitingHost) {
          await recordCatFriend(tx, {
            ...base, openid: hostOpenId, myCardId: friend.cardId, friendOwnerOpenId: openid, friend: catSnapshot(card),
            moment: { index: picked.index, side: 'host' }
          })
        }
        friend = metFriend(friend, relation)
        await tx.collection('visits').doc(added._id).update({ data: { friend } })
      }
      Object.assign(outing, {
        status: 'visiting', behaviorIndex: picked.index, behaviorText: picked.text,
        lastBehaviorIndex: picked.index, distanceKm, visitArriveAt: arriveAt, visitDuration,
        visitId: added._id, hostKey: hostOpenId
      })
    } else if (outing.status === 'visiting') {
      const visit = outing.visitId
        ? await readDocument(tx.collection('visits').doc(outing.visitId))
        : null
      const ownVisit = visit && visit.ownerOpenId === openid && visit.guestCardId === cardId ? visit : null
      if (ownVisit) {
        outing.pet = outing.pet || !!ownVisit.petByHost
        outing.fed = outing.fed || !!ownVisit.fedByHost
        await finishVisit(tx, ownVisit, now)
      }
      const log = {
        cardId, visitId: outing.visitId || '', distanceKm: outing.distanceKm || 0, behaviorText: outing.behaviorText || '',
        behaviorIndex: Number.isInteger(outing.behaviorIndex) ? outing.behaviorIndex : -1,
        catImage: card.cutoutFileId || card.cutoutPath || card.originalFileId || card.originalPath || '',
        friend: (ownVisit && ownVisit.friend) || null,
        outcome: (ownVisit && ownVisit.outcome) || pickOutcome(ownVisit && ownVisit.friend),
        simulated: !!(ownVisit && ownVisit.hostOpenId === 'mock_' + openid),
        pet: !!outing.pet, fed: !!outing.fed, leftAt: outing.leftAt, returnedAt: dueAt
      }
      await tx.collection('outingLogs').add({ data: { _openid: openid, ...log } })
      await writeVisitLog(tx, openid, {
        ...log, direction: 'outbound',
        breed: card.breed || '小猫', name: card.name || '',
        cutoutPath: card.cutoutFileId || card.cutoutPath || '',
        leaveAt: dueAt, at: dueAt
      })
      const nextCardId = current.displayCardId || ''
      Object.assign(outing, {
        unreadReport: buildReport(outing, card, current.settings.showDistance, log),
        status: nextCardId ? 'home' : 'idle', cardId: nextCardId, homeSince: now,
        homeDuration: randBetweenHours(6, 12), visitId: '', hostKey: ''
      })
    }
    await userRef.update({ data: { outing: _.set(outing) } })
    return current
  })
}

/** 测试模式：只有开发者工具里，或给云函数配了 OUTING_TEST_MODE=1 才能用 */
function outingTestAllowed() {
  return process.env.OUTING_TEST_MODE === '1' ||
    String(cloud.getWXContext().SOURCE || '').split(',').indexOf('wx_devtools') >= 0
}

/** 测试用：让出门的猫立刻走完剩下的行程回家，规则和正常回家完全一样 */
async function debugReturnHome(openid) {
  if (!outingTestAllowed()) {
    return { error: '云函数没开测试模式：给 api 加环境变量 OUTING_TEST_MODE=1', code: 'TEST_OFF' }
  }
  let user = await ensureUser(openid)
  if (!isAway(user.outing)) return { error: '现在没有猫在外面', code: 'NOT_AWAY' }
  for (let i = 0; i < 3 && isAway(user.outing); i++) {
    const now = Date.now()
    const outing = user.outing
    const data = { 'outing.lastAutoReportDay': '' }
    if (outing.status === 'out') {
      data['outing.leftAt'] = now - outing.travelDuration
    } else {
      data['outing.visitArriveAt'] = now - outing.visitDuration
      const visit = outing.visitId ? await readDocument(db.collection('visits').doc(outing.visitId)) : null
      if (visit && visit.ownerOpenId === openid && visit.status === 'active') {
        await db.collection('visits').doc(outing.visitId).update({ data: { leaveAt: now } })
        // 提前离开：把对方小屋的占用一起放开
        if (!String(visit.hostOpenId || '').startsWith('mock_')) {
          await db.collection('users').where({ _openid: visit.hostOpenId }).update({ data: { outingVisitUntil: now } })
        }
      }
    }
    await db.collection('users').doc(user._id).update({ data })
    user = await advanceOutingSafely(openid, await ensureUser(openid), now)
  }
  return isAway(user.outing) ? { error: '还没走完，再点一次', code: 'RETRY' } : { ok: true }
}

async function tickAndGetRoomState(openid) {
  const now = Date.now()
  const current = await ensureUser(openid)
  await expireHostVisits(openid, now)
  const user = await advanceOuting(openid, current, now)
  const { card: displayCard } = await getCard(openid, user.displayCardId)

  // 放生池小猫有机会来串门
  try {
    await maybeSpawnReleasedVisitor(openid, now)
  } catch (e) {
    console.warn('spawn released visitor fail', e)
  }

  const showDistance = (user.settings || defaultSettings()).showDistance !== false
  const curOuting = user.outing || {}
  const outingActive = curOuting.status === 'out' || curOuting.status === 'visiting'
  const outingCardId = outingActive ? curOuting.cardId || user.displayCardId || '' : ''
  let outingCatName = ''
  if (outingCardId) {
    try {
      const outCardRes = await db.collection('cards').doc(outingCardId).get()
      const outCard = outCardRes && outCardRes.data
      if (outCard) outingCatName = (outCard.name || '').trim() || outCard.breed || '小猫'
    } catch (e) {
      outingCatName = '小猫'
    }
  }
  const myCatStatus = !displayCard && !outingCardId
    ? 'none'
    : outingActive
      ? 'away'
      : displayCard
        ? 'home'
        : 'none'
  const outingPhase =
    outingActive
      ? curOuting.status === 'visiting'
        ? 'visiting'
        : 'out'
      : myCatStatus === 'home'
        ? 'home'
        : 'none'

  const activeRes = await db.collection('visits').where({ hostOpenId: openid, status: 'active' }).limit(1).get()
  const activeVisitor = (activeRes.data && activeRes.data[0]) || null
  let leftTrace = null
  if (!activeVisitor) {
    const leftRes = await db
      .collection('visits')
      .where({ hostOpenId: openid, status: 'left', seenLeft: false })
      .orderBy('leaveAt', 'desc')
      .limit(1)
      .get()
    leftTrace = (leftRes.data && leftRes.data[0]) || null
  }

  const unreadReport = user.outing.unreadReport || null
  const day = todayKey(now)
  const autoShowReport = !!(unreadReport && user.outing.lastAutoReportDay !== day)

  return {
    user,
    displayCard,
    myCatStatus,
    outingPhase,
    outingCardId,
    outingCatName,
    unreadBadge: unreadReport ? 1 : 0,
    unreadReport,
    autoShowReport,
    visitor: activeVisitor
      ? {
          id: activeVisitor._id,
          source: 'cloud',
          breed: activeVisitor.breed,
          cutoutPath: activeVisitor.cutoutPath,
          coat: activeVisitor.coat || null,
          behaviorText: activeVisitor.behaviorText,
          distanceLabel: formatDistanceLabel(activeVisitor.distanceKm, showDistance),
          petByHost: !!activeVisitor.petByHost,
          fedByHost: !!activeVisitor.fedByHost,
          fromReleased: !!activeVisitor.fromReleased,
          releasedId: activeVisitor.releasedId || '',
          canAdopt: !!(activeVisitor.fromReleased && activeVisitor.releasedId && !activeVisitor.adoptedByHost)
        }
      : null,
    leftTrace: leftTrace
      ? {
          id: leftTrace._id,
          breed: leftTrace.breed,
          behaviorText: leftTrace.behaviorText,
          distanceLabel: formatDistanceLabel(leftTrace.distanceKm, showDistance)
        }
      : null
  }
}

async function interactVisitor(openid, { visitId, interaction }) {
  if (!visitId || (interaction !== 'pet' && interaction !== 'feed')) {
    return { error: '无效的访客操作', code: 'BAD_REQUEST' }
  }
  const user = await ensureUser(openid)
  return db.runTransaction(async (tx) => {
    const visitRef = tx.collection('visits').doc(visitId)
    const visit = await readDocument(visitRef)
    if (!visit || visit.hostOpenId !== openid || visit.status !== 'active' || Date.now() >= visit.leaveAt) {
      return { error: '小猫已经走了', code: 'GONE' }
    }
    if (interaction === 'pet') {
      if (visit.petByHost) return { toast: '' }
      await visitRef.update({ data: { petByHost: true } })
      return { toast: '你摸了摸它' }
    }
    if (visit.fedByHost) return { toast: '' }
    const userRef = tx.collection('users').doc(user._id)
    const { data: current } = await userRef.get()
    const day = todayKey()
    if (current.fedDate === day) return { error: '今日已送过猫粮', code: 'FED_LIMIT' }
    await visitRef.update({ data: { fedByHost: true } })
    await userRef.update({ data: { fedDate: day } })
    return { toast: '你给了它一颗猫粮' }
  })
}

async function dismissReport(openid, { auto }) {
  const user = await ensureUser(openid)
  const data = { 'outing.unreadReport': null }
  if (auto) data['outing.lastAutoReportDay'] = todayKey()
  await db.collection('users').doc(user._id).update({ data })
  return { ok: true }
}

async function dismissLeftTrace(openid, { visitId }) {
  if (!visitId) return { error: '缺少 visitId', code: 'BAD_REQUEST' }
  // 只能关闭自己小屋（host）的来访痕迹
  return db.runTransaction(async (tx) => {
    const ref = tx.collection('visits').doc(visitId)
    const visit = await readDocument(ref)
    if (!visit || visit.hostOpenId !== openid || visit.status !== 'left') {
      return { error: 'visit not found', code: 'NOT_FOUND' }
    }
    await finishVisit(tx, visit, Date.now())
    await ref.update({ data: { seenLeft: true } })
    return { ok: true }
  })
}

async function listOutingLogs(openid, { cardId }) {
  const user = await ensureUser(openid)
  const showDistance = (user.settings || defaultSettings()).showDistance !== false
  const res = await db
    .collection('outingLogs')
    .where({ _openid: openid, cardId })
    .orderBy('returnedAt', 'desc')
    .get()
  const logs = (res.data || []).map((l) => {
    let interactLine = ''
    if (l.pet) interactLine = '有人摸了摸它。'
    if (l.fed) interactLine += '有人给了它一颗猫粮。'
    return {
      ...l,
      distanceLabel: formatDistanceLabel(l.distanceKm, showDistance),
      interactLine
    }
  })
  return { logs }
}

async function findByIds(name, field, ids) {
  const rows = []
  for (let i = 0; i < ids.length; i += 50) {
    const { data = [] } = await db.collection(name).where({ [field]: _.in(ids.slice(i, i + 50)) }).limit(100).get()
    rows.push(...data)
  }
  return rows
}

/** 对方的猫可能改名、违规、送走：展示时以最新猫卡为准，而不是相遇当时的快照 */
async function refreshFriends(rows) {
  const real = rows.filter((r) => !(r.friend && r.friend.simulated))
  if (!real.length) return rows
  const [cardRows, ownerRows] = await Promise.all([
    findByIds('cards', '_id', [...new Set(real.map((r) => r.friendCardId))]),
    findByIds('users', '_openid', [...new Set(real.map((r) => r.friendOwnerOpenId))])
  ])
  const cards = new Map(cardRows.map((c) => [c._id, c]))
  const owners = new Map(ownerRows.map((u) => [u._openid, u]))
  return rows.map((row) => {
    if (row.friend && row.friend.simulated) return row
    const card = cards.get(row.friendCardId)
    if (!card || !cardBelongsTo(card, row.friendOwnerOpenId)) {
      return { ...row, state: 'gone', friend: { ...row.friend, image: '' } }
    }
    const owner = owners.get(row.friendOwnerOpenId)
    const paused = !owner || !!(owner.settings && owner.settings.allowVisitors === false)
    const friend = catSnapshot(card)
    // 主人关掉来访：别人这里只留卡通形象，不再展示照片
    if (paused) friend.image = ''
    return { ...row, friend, state: card.memorial ? 'resting' : paused ? 'paused' : '' }
  })
}

async function listCatFriends(openid, { cardId } = {}) {
  if (cardId) {
    const card = await readDocument(db.collection('cards').doc(cardId))
    if (!cardBelongsTo(card, openid)) return { friends: [] }
  }
  const condition = { _openid: openid, ...(cardId ? { myCardId: cardId } : {}) }
  const rows = []
  // 分页取完，避免只显示云数据库默认的前 100 条。
  while (true) {
    const { data = [] } = await db.collection('cat_friends').where(condition).orderBy('_id', 'asc').skip(rows.length).limit(100).get()
    rows.push(...data)
    if (data.length < 100) break
  }
  // 正在门口等着去流浪的猫已经不在图鉴里：它的猫友先不显示（叫回来就又有了）
  let leavingIds = []
  if (!cardId && rows.length) {
    try {
      const { data = [] } = await db.collection('released_cats').where({ releasedBy: openid, status: 'leaving' }).limit(100).get()
      leavingIds = data.map((r) => r.cardId)
    } catch (e) {
      /* 查不到就照常显示 */
    }
  }
  const shown = rows.filter((r) => !r.hidden && leavingIds.indexOf(r.myCardId) < 0)
  return { friends: (await refreshFriends(shown)).map(publicRelation) }
}

const REPORT_REASONS = ['图片不合适', '名字不合适', '其他问题']

/** 移除猫友：不再展示、不再安排相遇，保留记录用于拦截；带 report 时同时提交举报 */
async function removeCatFriend(openid, { myCardId, friendCardId, report } = {}) {
  if (!myCardId || !friendCardId) return { error: '缺少猫友信息', code: 'BAD_REQUEST' }
  const reason = REPORT_REASONS.indexOf(report) >= 0 ? report : ''
  const { data = [] } = await db.collection('cat_friends').where({ _openid: openid, myCardId, friendCardId }).limit(10).get()
  for (const row of data) {
    if (reason && !row.reported) {
      await addWithCollection('reports', {
        _openid: openid, kind: 'cat_friend', reason, status: 'pending',
        targetCardId: row.friendCardId, targetOwnerOpenId: row.friendOwnerOpenId,
        snapshot: row.friend || null, createdAt: Date.now()
      })
    }
    await db.collection('cat_friends').doc(row._id).update({
      data: { hidden: true, ...(reason ? { reported: true } : {}) }
    })
  }
  return { ok: true }
}

async function listVisitLogs(openid, { direction } = {}) {
  if (direction !== 'outbound') {
    await expireHostVisits(openid, Date.now())
    await backfillInboundVisitLogs(openid).catch((e) => console.warn('backfill inbound visit logs fail', e))
  }
  const user = await ensureUser(openid)
  const showDistance = (user.settings || defaultSettings()).showDistance !== false
  let list = []
  try {
    const res = await db
      .collection('visitLogs')
      .where({ _openid: openid })
      .orderBy('at', 'desc')
      .limit(100)
      .get()
    list = res.data || []
  } catch (e) {
    const res = await db.collection('visitLogs').where({ _openid: openid }).limit(100).get()
    list = (res.data || []).sort((a, b) => (b.at || 0) - (a.at || 0))
  }
  if (direction === 'inbound' || direction === 'outbound') {
    list = list.filter((l) => l.direction === direction)
  }
  const logs = list.map((l) => {
    const distanceLabel = formatDistanceLabel(l.distanceKm, showDistance)
    let interactLine = ''
    if (l.pet) interactLine += '有人摸了摸它。'
    if (l.fed) interactLine += '有人给了它一颗猫粮。'
    if (l.adopted) interactLine += '它的卡片被人收下了。'
    const title =
      l.direction === 'outbound'
        ? `你的${l.name || (['待识别', '识别中…', '未知小动物'].indexOf(l.breed) >= 0 ? '' : l.breed) || '小猫'}去串门了`
        : `${l.fromReleased ? '流浪的' : ''}${l.name || l.breed || '小猫'}来过`
    const summary =
      l.direction === 'outbound' ? `去了「${distanceLabel}」` : `来自「${distanceLabel}」`
    return {
      ...l,
      distanceLabel,
      interactLine,
      title,
      summary,
      directionLabel: l.direction === 'outbound' ? '去串门' : '来串门'
    }
  })
  return { logs }
}

// ========== 「还有 N 个人也认识它」 ==========
/**
 * 附近（约 1 千米内）别人的猫卡里，照片特征和这只猫很像的有几位主人。
 * 只返回人数，不返回是谁、哪张卡；两边都要有地点和特征才比。
 * 跨用户没有人工确认，门槛比自己图鉴里查重（0.74~0.86）更高。
 */
const ACQ_THRESHOLD = 0.84
const ACQ_RADIUS_DEG = 0.01
const ACQ_SCAN = 300

function embeddingsOf(card) {
  return (Array.isArray(card.photoIdentities) ? card.photoIdentities : [])
    .map((ref) => (ref && /^[A-Za-z0-9+/]{512}$/.test(ref.embedding || '') ? new Int8Array(Buffer.from(ref.embedding, 'base64')) : null))
    .filter((v) => v && v.length === 384)
}

function cosineInt8(a, b) {
  let dot = 0, n1 = 0, n2 = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    n1 += a[i] * a[i]
    n2 += b[i] * b[i]
  }
  return n1 && n2 ? dot / Math.sqrt(n1 * n2) : 0
}

async function countAcquaintances(openid, { cardId } = {}) {
  const { card } = await getCard(openid, cardId)
  if (!card || !cardBelongsTo(card, openid)) return { count: 0, reason: 'NOT_FOUND' }
  const geo = normalizeGeo(card.geo)
  const mine = embeddingsOf(card)
  if (card.memorial || !geo || !mine.length) return { count: 0, reason: !geo ? 'NO_GEO' : 'NO_FEATURE' }
  const dLng = ACQ_RADIUS_DEG / Math.max(0.2, Math.cos(geo.lat * Math.PI / 180))
  const { data = [] } = await db.collection('cards').where({
    'geo.lat': _.gte(geo.lat - ACQ_RADIUS_DEG).and(_.lte(geo.lat + ACQ_RADIUS_DEG)),
    'geo.lng': _.gte(geo.lng - dLng).and(_.lte(geo.lng + dLng)),
    _openid: _.neq(openid),
    memorial: _.neq(true),
    mediaRisky: _.neq(true)
  }).field({ _openid: true, ownerOpenId: true, photoIdentities: true }).limit(ACQ_SCAN).get()
  const owners = new Set()
  for (const other of data) {
    const owner = other.ownerOpenId || other._openid
    if (!owner || owner === openid || owners.has(owner)) continue
    const theirs = embeddingsOf(other)
    if (theirs.some((b) => mine.some((a) => cosineInt8(a, b) >= ACQ_THRESHOLD))) owners.add(owner)
  }
  return { count: owners.size }
}

// ========== 订阅提醒：猫回家 / 有猫来串门 ==========
const subscribeConfig = require('./subscribe-config')
const REMINDER_TTL_MS = 30 * 24 * HOUR_MS
const REMINDER_PER_KIND = 5

/** 用户点了「提醒我」并同意了：每同意一次，存一条待发提醒（一次性订阅只能发一条） */
async function subscribeReminder(openid, { kinds } = {}) {
  const list = (Array.isArray(kinds) ? kinds : []).filter((k) => subscribeConfig.KINDS[k] && subscribeConfig.KINDS[k].templateId())
  const now = Date.now()
  let saved = 0
  for (const kind of [...new Set(list)]) {
    const { total } = await db.collection('reminders').where({ _openid: openid, kind, status: 'pending' }).count()
    if (total >= REMINDER_PER_KIND) continue
    await db.collection('reminders').add({ data: { _openid: openid, kind, status: 'pending', createdAt: now } })
    saved++
  }
  return { ok: true, saved }
}

async function sendReminder(reminder, payload, eventKey) {
  const kind = subscribeConfig.KINDS[reminder.kind]
  const templateId = kind && kind.templateId()
  const ref = db.collection('reminders').doc(reminder._id)
  if (!templateId) return
  try {
    await cloud.openapi.subscribeMessage.send({
      touser: reminder._openid,
      templateId,
      page: kind.page,
      data: kind.fields(payload),
      miniprogramState: subscribeConfig.miniprogramState()
    })
    await ref.update({ data: { status: 'sent', sentAt: Date.now(), eventKey } })
  } catch (e) {
    const code = e && (e.errCode || e.errcode)
    console.warn('[reminder] send fail', reminder.kind, code, e && (e.errMsg || e.message))
    // 43101：用户没授权或这次授权已用掉；47003：模板字段不对——都不再重试
    await ref.update({ data: { status: 'failed', failedAt: Date.now(), errCode: code || 0 } })
  }
}

/** 同一件事只提醒一次（用户可能连着同意了好几次） */
async function alreadySent(openid, kind, eventKey) {
  const { total } = await db.collection('reminders').where({ _openid: openid, kind, status: 'sent', eventKey }).count()
  return total > 0
}

async function checkCatHome(reminder, now) {
  let user = await ensureUser(reminder._openid)
  // 没人打开小程序，猫的行程不会自己往下走：这里替用户补走一下
  if (isAway(user.outing) && needsOutingTick(user, now)) user = await advanceOuting(reminder._openid, user, now)
  const report = user.outing && user.outing.unreadReport
  if (isAway(user.outing) || !report || !(report.createdAt >= reminder.createdAt)) return
  const eventKey = 'home_' + report.createdAt
  if (await alreadySent(reminder._openid, 'cat_home', eventKey)) return
  const name = String(report.distanceLine || '').split('去了一趟')[0] || '你的猫'
  await sendReminder(reminder, {
    catName: name,
    line: report.outcome === 'friend' ? '它回来了，还带回了朋友的消息' : '它回来了，带回一张明信片',
    at: report.createdAt
  }, eventKey)
}

async function checkVisitor(reminder, now) {
  const { data = [] } = await db.collection('visits')
    .where({ hostOpenId: reminder._openid, status: 'active', arriveAt: _.gte(reminder.createdAt), leaveAt: _.gt(now) })
    .orderBy('arriveAt', 'desc').limit(1).get()
  const visit = data[0]
  if (!visit) return
  const eventKey = 'visit_' + visit._id
  if (await alreadySent(reminder._openid, 'visitor', eventKey)) return
  await sendReminder(reminder, {
    catName: visit.name || visit.breed || '一只小猫',
    line: '有猫来你的小屋串门了，去摸摸它',
    at: visit.arriveAt
  }, eventKey)
}

/** 定时触发（config.json 里的 reminderTick）：每 10 分钟看一遍谁的提醒该发了 */
async function reminderTick() {
  const started = Date.now()
  const now = started
  await db.collection('reminders').where({ status: 'pending', createdAt: _.lt(now - REMINDER_TTL_MS) })
    .update({ data: { status: 'expired' } }).catch(() => {})
  const { data = [] } = await db.collection('reminders').where({ status: 'pending' }).orderBy('createdAt', 'asc').limit(200).get()
  // 同一个人同一种提醒只看最早那条：发出去一条就够了，剩下的留给下一次
  const seen = new Set()
  let checked = 0
  for (const reminder of data) {
    const key = reminder._openid + '|' + reminder.kind
    if (seen.has(key)) continue
    seen.add(key)
    if (Date.now() - started > 45000) break
    try {
      if (reminder.kind === 'cat_home') await checkCatHome(reminder, now)
      else if (reminder.kind === 'visitor') await checkVisitor(reminder, now)
      checked++
    } catch (e) {
      console.warn('[reminder] check fail', reminder.kind, e && (e.message || e.errMsg))
    }
  }
  return { ok: true, checked }
}

/** 图片违规：相遇、串门时存给别人看的快照也要一起清掉 */
async function clearRiskySnapshots(cardId) {
  const wipe = (name, where, data) => db.collection(name).where(where).update({ data })
    .catch((e) => console.warn('[security] wipe snapshot fail', name, e && (e.message || e.errMsg)))
  await Promise.all([
    wipe('cat_friends', { friendCardId: cardId }, { 'friend.image': '' }),
    wipe('visits', { 'friend.cardId': cardId }, { 'friend.image': '' }),
    wipe('visitLogs', { 'friend.cardId': cardId }, { 'friend.image': '' }),
    wipe('outingLogs', { 'friend.cardId': cardId }, { 'friend.image': '' }),
    wipe('users', { 'outing.unreadReport.friend.cardId': cardId }, { 'outing.unreadReport.friend.image': '' }),
    wipe('released_cats', { cardId }, { cutoutPath: '', originalPath: '', cutoutFileId: '', originalFileId: '' })
  ])
  // 来访记录里没有猫卡 id，要顺着串门记录找
  while (true) {
    const { data = [] } = await db.collection('visits').where({ guestCardId: cardId, cutoutPath: _.neq('') }).limit(50).get()
    if (!data.length) break
    const ids = data.map((v) => v._id)
    await db.collection('visitLogs').where({ visitId: _.in(ids), direction: 'inbound' }).update({ data: { cutoutPath: '' } })
    await db.collection('visits').where({ _id: _.in(ids) }).update({ data: { cutoutPath: '' } })
  }
}

/** 图片内容安全回调：风险图标记后，不再出现在分享页、别人小屋和猫友页里 */
async function onMediaCheckResult(evt) {
  if (!evt.risky) return { ok: true }
  try {
    const cards = db.collection('cards').where({ mediaTraceId: evt.traceId })
    await cards.update({ data: { mediaRisky: true } })
    const { data = [] } = await cards.limit(10).get()
    for (const card of data) await clearRiskySnapshots(card._id)
    // 正在门口等出发的卡不在 cards 里：把留着备召回的那份也标上，叫回来后不会又带着风险图
    await db.collection('released_cats').where({ status: 'leaving', 'card.mediaTraceId': evt.traceId })
      .update({ data: { 'card.mediaRisky': true, cutoutPath: '', originalPath: '', cutoutFileId: '', originalFileId: '' } })
  } catch (e) {
    console.warn('[security] mark risky fail', evt.traceId, e && e.message)
  }
  return { ok: true }
}

/** 用到的所有集合：新环境里缺哪个，第一次报「集合不存在」时一次性建好 */
const ALL_COLLECTIONS = [
  'users', 'cards', 'memories', 'visits', 'visitLogs', 'outingLogs', 'released_cats',
  'visit_invites', 'card_shares', 'usage_daily', 'breed_reviews', 'duels', 'cat_friends', 'reports',
  'events', 'reminders'
]

function isMissingCollection(e) {
  const msg = String((e && (e.message || e.errMsg)) || '')
  return (e && e.errCode === -502005) || /-502005|collection not exist|Table not exist/i.test(msg)
}

async function ensureCollections() {
  await Promise.all(ALL_COLLECTIONS.map((name) => db.createCollection(name).catch(() => {})))
}

exports.main = async (event) => {
  const mediaEvt = security.parseMediaCheckEvent(event)
  if (mediaEvt) return onMediaCheckResult(mediaEvt)
  // 定时触发器没有 openid
  if (event && event.Type === 'Timer') {
    try {
      return await reminderTick()
    } catch (e) {
      if (isMissingCollection(e)) await ensureCollections()
      console.error('reminderTick', e)
      return { error: e.message || 'tick error' }
    }
  }
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const action = event.action
  try {
    return await runAction(action, event, openid)
  } catch (e) {
    if (isMissingCollection(e)) {
      // 新环境缺集合（例如 visitLogs）：建好后重试一次。事务失败会整体回滚，重试是安全的
      console.warn(action, 'missing collection, creating and retrying', e.message || e.errMsg)
      try {
        await ensureCollections()
        return await runAction(action, event, openid)
      } catch (err) {
        console.error(action, err)
        return { error: err.message || 'server error', code: 'SERVER' }
      }
    }
    console.error(action, e)
    return { error: e.message || 'server error', code: 'SERVER' }
  }
}

async function runAction(action, event, openid) {
  {
    switch (action) {
      case 'login':
        return await login(openid)
      case 'getProfile':
        return await getProfile(openid)
      case 'updateProfile':
        return await updateProfile(openid, event)
      case 'recognize':
        return await recognize(event)
      case 'matting':
        return await runMatting(event, openid)
      case 'createShare':
        return await createShare(openid, event)
      case 'getSharedCard':
        return await getSharedCard(openid, event)
      case 'getShareQrCode':
        return await getShareQrCode(openid, event)
      case 'createVisitInvite':
        return await createVisitInvite(openid, event)
      case 'acceptVisitInvite':
        return await acceptVisitInvite(openid, event)
      case 'embedCatPhoto':
        return await embedCatPhoto(openid, event.imageBase64)
      case 'listCards':
        return await listCards(openid, event)
      case 'repairOrphanCards':
        return await repairOrphanCards(openid)
      case 'getCard':
        return await getCard(openid, event.cardId)
      case 'createCard':
        return await createCard(openid, event)
      case 'updateCard':
        return await updateCard(openid, event.cardId, event.patch || {})
      case 'requestBreedChange':
        return await requestBreedChange(openid, event)
      case 'reviewBreedChange':
        return await reviewBreedChange(openid, event)
      case 'listBreedReviews':
        return await listBreedReviews(openid, event)
      case 'releaseCard':
        return await releaseCard(openid, event.cardId)
      case 'deleteCard':
        return await deleteCard(openid, event.cardId)
      case 'listMyReleased':
        return await listMyReleased(openid)
      case 'recallReleased':
        return await recallReleased(openid, event)
      case 'deleteAccount':
        return await deleteAccount(openid, event)
      case 'adoptVisitor':
        return await adoptVisitor(openid, event)
      case 'listMemories':
        return await listMemories(openid, event.cardId)
      case 'createMemory':
        return await createMemory(openid, event)
      case 'deleteMemory':
        return await deleteMemory(openid, event.memoryId)
      case 'breedFilters':
        return await breedFilters(openid)
      case 'reportDuelResult':
        return await reportDuelResult(openid, event)
      case 'getRoomState':
        return await tickAndGetRoomState(openid)
      case 'interactVisitor':
        return await interactVisitor(openid, event)
      case 'dismissReport':
        return await dismissReport(openid, event)
      case 'dismissLeftTrace':
        return await dismissLeftTrace(openid, event)
      case 'listOutingLogs':
        return await listOutingLogs(openid, event)
      case 'listCatFriends':
        return await listCatFriends(openid, event)
      case 'removeCatFriend':
        return await removeCatFriend(openid, event)
      case 'debugReturnHome':
        return await debugReturnHome(openid)
      case 'listVisitLogs':
        return await listVisitLogs(openid, event)
      case 'countAcquaintances':
        return await countAcquaintances(openid, event)
      case 'subscribeReminder':
        return await subscribeReminder(openid, event)
      case 'track':
        return await analytics.track(db, openid, event)
      case 'funnelStats':
        if (getAdminOpenIds().indexOf(openid) < 0) return { error: '只有管理员能看', code: 'FORBIDDEN' }
        return await analytics.funnelStats(db, event)
      default:
        return { error: `unknown action: ${action}`, code: 'BAD_ACTION' }
    }
  }
}
