/**
 * 统一 API：写操作必须「本地 + 云端」双写；读操作云端优先并可与本地合并。
 * 约定：本地先落盘保证即时可见；云成功后 mirror 回本地；云失败保留本地，不丢操作。
 */
const local = require('./local-store')
const cache = require('./storage-cache')
const { appendIdentity } = require('../utils/photo-identity')
const { mergeEncounterFields } = require('../utils/encounters')
const { isEphemeralPath, persistLocalImage, sanitizeCardMedia } = require('../utils/card-media')
const {
  blurCoordinate,
  normalizeGeo,
  isValidGeo,
  spreadFootprints,
  geoCellKey,
  getCurrentPosition
} = require('../utils/geo-blur')

function pickGeo(cloudGeo, localGeo) {
  const cloud = normalizeGeo(cloudGeo)
  const local = normalizeGeo(localGeo)
  // 本地刚补点/散开时优先保留本地，避免云端旧坐标把多只又叠回一个点
  if (local && cloud) {
    if (local.lat !== cloud.lat || local.lng !== cloud.lng) return local
    return cloud
  }
  return local || cloud
}

let useCloud = false
/** 正在往云端送的本机卡 / 记忆 id：补传时跳过，免得同一条同时送两次 */
const _pushing = {}

function setCloudEnabled(enabled) {
  useCloud = !!enabled
}

async function callCloud(name, data = {}) {
  const res = await wx.cloud.callFunction({ name: 'api', data: { action: name, ...data } })
  const result = (res && res.result) || {}
  if (result.error) {
    const err = new Error(result.error)
    err.code = result.code || 'CLOUD_ERROR'
    throw err
  }
  return result
}

/** 读：云优先，失败回落本地 */
async function withFallback(action, localFn, payload) {
  if (useCloud) {
    try {
      return await callCloud(action, payload)
    } catch (e) {
      console.warn(`[api] cloud ${action} fail, fallback local`, e)
    }
  }
  return localFn(payload)
}

/**
 * 写：本地必写 + 云端同步。
 * afterCloud(cloudRes, localRes) 可把云结果镜像回本地并返回最终结果。
 */
async function dualWrite({ action, localWrite, cloudPayload, afterCloud }) {
  const localRes = await localWrite()
  if (!useCloud) return localRes
  try {
    const payload =
      typeof cloudPayload === 'function' ? (await cloudPayload(localRes)) || {} : cloudPayload || {}
    const cloudRes = await callCloud(action, payload)
    if (typeof afterCloud === 'function') {
      const merged = await afterCloud(cloudRes, localRes)
      return merged != null ? merged : cloudRes || localRes
    }
    return cloudRes || localRes
  } catch (e) {
    console.warn(`[api] cloud ${action} fail, keep local`, e)
    return localRes
  }
}

async function refreshCardCache() {
  try {
    cache.cacheCards((await listCards({})).cards || [])
  } catch (e) {
    /* ignore */
  }
}

async function login() {
  const res = await withFallback('login', () => local.login())
  // 云端真实 openid 与本地随机 local_* 对齐，避免卡还在却被 _openid 滤掉
  if (useCloud && res && res.openid) {
    try {
      const bound = local.bindCloudOpenId(res.openid)
      if (bound && (bound.rebound || bound.reclaimed)) {
        console.info('[api] rebound local cards to cloud openid', bound)
      }
    } catch (e) {
      console.warn('[api] bindCloudOpenId fail', e)
    }
  } else {
    // 纯本地也跑一遍认领
    try {
      await local.login()
    } catch (e) {
      /* ignore */
    }
  }
  if (res.user) cache.cacheUser(res.user)
  return res
}

async function getProfile() {
  const res = await withFallback('getProfile', () => local.getProfile())
  // 还没传上云的开关等设置：以本机为准显示，免得刚关掉的「来访」看起来又开了
  if (res.user && useCloud) {
    try {
      const { keys, user } = local.listPendingSync().profile
      const mine = pendingProfilePayload(keys, user)
      Object.keys(mine).forEach((k) => {
        res.user[k] = k === 'settings' ? { ...(res.user.settings || {}), ...mine.settings } : mine[k]
      })
    } catch (e) {
      /* ignore */
    }
  }
  if (res.user) cache.cacheUser(res.user)
  return res
}

/** 这次改了资料里的哪些项；开关拆到每一项（settings.allowVisitors） */
function profileKeysOf(payload) {
  const keys = []
  Object.keys(payload || {}).forEach((k) => {
    if (k !== 'settings') keys.push(k)
    else Object.keys(payload.settings || {}).forEach((sk) => keys.push('settings.' + sk))
  })
  return keys
}

/** 把待同步的资料项从本机用户记录里取出来，拼成 updateProfile 的参数 */
function pendingProfilePayload(keys, user) {
  const payload = {}
  ;(keys || []).forEach((k) => {
    if (k.indexOf('settings.') === 0) {
      const sk = k.slice(9)
      const value = user.settings && user.settings[sk]
      if (typeof value === 'boolean') payload.settings = { ...(payload.settings || {}), [sk]: value }
    } else if (user[k] !== undefined && user[k] !== null) {
      payload[k] = user[k]
    }
  })
  return payload
}

async function updateProfile(payload) {
  // 本地始终写入：否则「设为小屋展示」只写云端时，卡在本地/房间回退会空屋
  const localRes = await local.updateProfile(payload || {})
  let res = localRes
  if (useCloud) {
    try {
      const cloudRes = await callCloud('updateProfile', payload || {})
      if (cloudRes && cloudRes.user) res = cloudRes
      local.clearProfilePending(profileKeysOf(payload))
    } catch (e) {
      console.warn('[api] cloud updateProfile fail, keep local', e)
      // 开关、背景这些没传上去的先记下，之后补传（「关闭来访」没生效是隐私问题）
      if (isRetryable(e)) local.markProfilePending(profileKeysOf(payload))
    }
  } else {
    local.markProfilePending(profileKeysOf(payload))
  }
  if (res.user) cache.cacheUser(res.user)
  return res
}

const ROOM_KEYS = ['displayCardId', 'roomMateIds']

async function syncRoomProfile(user) {
  if (!user) return
  if (!useCloud) {
    local.markProfilePending(ROOM_KEYS)
    return
  }
  try {
    await callCloud('updateProfile', {
      displayCardId: user.displayCardId || '',
      roomMateIds: Array.isArray(user.roomMateIds) ? user.roomMateIds : []
    })
    local.clearProfilePending(ROOM_KEYS)
  } catch (e) {
    console.warn('[api] sync room profile fail, keep local', e)
    if (isRetryable(e)) local.markProfilePending(ROOM_KEYS)
  }
}

async function addCardToRoom(cardId, cardHint) {
  let ensured = await ensureLocalCard(cardId)
  if (!ensured && cardHint && cardHint._id) {
    try {
      const mirrored = await local.mirrorCloudCard(cardHint, {
        cutoutPath: cardHint.cutoutPath || '',
        originalPath: cardHint.originalPath || ''
      })
      ensured = (mirrored && mirrored.card) || cardHint
    } catch (e) {
      console.warn('[api] mirror hint card fail', e)
    }
  }
  if (!ensured) {
    const err = new Error('找不到这只猫')
    err.code = 'NOT_FOUND'
    throw err
  }
  const res = await local.addCardToRoom(cardId)
  if (res && res.user) {
    cache.cacheUser(res.user)
    await syncRoomProfile(res.user)
  }
  return res
}

async function removeCardFromRoom(cardId) {
  const res = await local.removeCardFromRoom(cardId)
  if (res && res.user) {
    cache.cacheUser(res.user)
    await syncRoomProfile(res.user)
  }
  return res
}

async function setRoomMain(cardId, cardHint) {
  let ensured = await ensureLocalCard(cardId)
  if (!ensured && cardHint && cardHint._id) {
    try {
      const mirrored = await local.mirrorCloudCard(cardHint, {
        cutoutPath: cardHint.cutoutPath || '',
        originalPath: cardHint.originalPath || ''
      })
      ensured = (mirrored && mirrored.card) || cardHint
    } catch (e) {
      console.warn('[api] mirror hint card fail', e)
    }
  }
  if (!ensured) {
    const err = new Error('找不到这只猫')
    err.code = 'NOT_FOUND'
    throw err
  }
  const res = await local.setRoomMain(cardId)
  if (res && res.user) {
    cache.cacheUser(res.user)
    await syncRoomProfile(res.user)
  }
  return res
}

async function recognize(payload) {
  // 腾讯品种 + rembg（内部可并行）；拍照页更推荐 rembg 与 recognizeBreedOnly 拆开以便先出预览
  const recognizeService = require('./recognize')
  const app = typeof getApp === 'function' ? getApp() : null
  const cloudReady = !!(app && app.globalData && app.globalData.cloudReady)
  return recognizeService.recognize({
    ...(payload || {}),
    useCloud: !!(cloudReady && useCloud)
  })
}

/** 只识别品种，不含抠图 */
async function recognizeBreedOnly(payload) {
  const recognizeService = require('./recognize')
  const app = typeof getApp === 'function' ? getApp() : null
  const cloudReady = !!(app && app.globalData && app.globalData.cloudReady)
  return recognizeService.recognizeBreedOnly({
    ...(payload || {}),
    useCloud: !!(cloudReady && useCloud)
  })
}

/** 只取 DetectPet 框，供裁猫 + rembg（不跑完整识别业务文案） */
async function detectPetBox(payload) {
  const recognizeService = require('./recognize')
  return recognizeService.detectPetBox(payload || {})
}

function preferPath(localPath, cloudPath) {
  // 临时路径不要盖掉可用的云路径/持久路径
  if (localPath && !isEphemeralPath(localPath)) return localPath
  if (cloudPath && !isEphemeralPath(cloudPath)) return cloudPath
  return localPath || cloudPath || ''
}

function isWeakBreedLabel(breed) {
  const b = String(breed || '').trim()
  return !b || b === '待识别' || b === '识别中…' || b === '未知小动物'
}

function mergeBreedReviewFields(cloudCard, localCard) {
  const cloudStatus = (cloudCard && cloudCard.breedReviewStatus) || ''
  const localStatus = (localCard && localCard.breedReviewStatus) || ''
  // 本地刚审结、云端还挂 pending：以本地为准，否则品种会被冲回「待识别」
  if (
    (localStatus === 'approved' || localStatus === 'rejected') &&
    (cloudStatus === 'pending' || !cloudStatus)
  ) {
    return {
      pendingBreed: localCard.pendingBreed || '',
      breedReviewStatus: localStatus,
      breedReviewId: localCard.breedReviewId || ''
    }
  }
  // 云端已审结优先
  if (cloudStatus === 'approved' || cloudStatus === 'rejected') {
    return {
      pendingBreed: cloudCard.pendingBreed || '',
      breedReviewStatus: cloudStatus,
      breedReviewId: cloudCard.breedReviewId || ''
    }
  }
  if (cloudStatus === 'pending' || localStatus === 'pending') {
    const src = cloudStatus === 'pending' ? cloudCard : localCard
    return {
      pendingBreed: (src && src.pendingBreed) || localCard.pendingBreed || cloudCard.pendingBreed || '',
      breedReviewStatus: 'pending',
      breedReviewId:
        (src && src.breedReviewId) || localCard.breedReviewId || cloudCard.breedReviewId || ''
    }
  }
  return {
    pendingBreed: (cloudCard && cloudCard.pendingBreed) || (localCard && localCard.pendingBreed) || '',
    breedReviewStatus: cloudStatus || localStatus || '',
    breedReviewId: (cloudCard && cloudCard.breedReviewId) || (localCard && localCard.breedReviewId) || ''
  }
}

function mergeCardLists(cloudCards, localCards) {
  const map = {}
  // 本地已放生的卡：云端放生失败时云上还在，不能让它「回来」
  const released = {}
  try {
    const inCloud = {}
    ;(cloudCards || []).forEach((c) => {
      if (c && c._id) inCloud[c._id] = true
    })
    local.releasedEntries().forEach((r) => {
      // 云端确认送走过（记录是云端的 id）、现在卡又在云端图鉴里：是在别的手机上叫回来了
      const recalledElsewhere = inCloud[r.cardId] && String(r._id).indexOf('rel_') !== 0 &&
        Date.now() - r.releasedAt > 60 * 1000
      if (recalledElsewhere) local.recallReleased(r._id, { viaCloud: true }).catch(() => {})
      else released[r.cardId] = true
    })
  } catch (e) {
    /* ignore */
  }
  // 云端卡的 clientId = 当初本地 card_* id；超时没来得及换 id 时据此去重
  const cloudByClientId = {}
  ;(cloudCards || []).forEach((c) => {
    if (c && c.clientId) cloudByClientId[c.clientId] = c
  })
  ;(localCards || []).forEach((c) => {
    if (!c || !c._id) return
    const twin = cloudByClientId[c._id]
    if (twin) {
      try {
        local.rekeyCard(c._id, twin._id)
      } catch (e) {
        /* ignore */
      }
      map[twin._id] = { ...c, _id: twin._id }
      return
    }
    map[c._id] = c
  })
  // 云端覆盖同 id；本地独有（云端建卡失败时）仍保留
  ;(cloudCards || []).forEach((c) => {
    if (!c || !c._id) return
    if (released[c._id]) return
    const localCard = map[c._id]
    if (!localCard) {
      map[c._id] = c
      return
    }
    const review = mergeBreedReviewFields(c, localCard)
    // 本地已通过且有有效品种，云端仍是待识别/挂审：保住本地品种
    const preferLocalBreed =
      localCard.breedReviewStatus === 'approved' &&
      !isWeakBreedLabel(localCard.breed) &&
      (c.breedReviewStatus === 'pending' || isWeakBreedLabel(c.breed))
    map[c._id] = {
      ...c,
      cutoutPath: preferPath(localCard.cutoutPath, c.cutoutPath),
      originalPath: preferPath(localCard.originalPath, c.originalPath),
      cutoutFileId: c.cutoutFileId || localCard.cutoutFileId || '',
      originalFileId: c.originalFileId || localCard.originalFileId || '',
      ...review,
      breed: preferLocalBreed ? localCard.breed : c.breed || localCard.breed,
      confidence: preferLocalBreed
        ? localCard.confidence || c.confidence || 0
        : c.confidence != null
          ? c.confidence
          : localCard.confidence || 0,
      photoIdentities: (localCard.photoIdentities || []).reduce(
        (refs, identity) => appendIdentity(refs, identity),
        c.photoIdentities || []
      ),
      ...mergeEncounterFields(c, localCard),
      intimacy: Math.max(Number(c.intimacy) || 0, Number(localCard.intimacy) || 0),
      coat: c.coat || localCard.coat || null,
      // 「不是它」的纠正：云端还没同步到时保留本地的
      notSameAs: (c.notSameAs && c.notSameAs.length ? c.notSameAs : localCard.notSameAs) || [],
      // 纪念相关字段：云端还没同步到时保留本地的
      fromAlbum: !!(c.fromAlbum || localCard.fromAlbum),
      memorial: c.memorial !== undefined ? !!c.memorial : !!localCard.memorial,
      memorialAt: Number(c.memorialAt) || Number(localCard.memorialAt) || 0,
      metAt: Number(c.metAt) || Number(localCard.metAt) || 0,
      geo: pickGeo(c.geo, localCard.geo)
    }
    // 还没同步上云的修改以本机为准，等补传成功后再以云端为准
    const pendingKeys = local.pendingKeysOf(localCard)
    pendingKeys.forEach((k) => {
      if (localCard[k] !== undefined) map[c._id][k] = localCard[k]
    })
    if (pendingKeys.length) map[c._id].pendingSync = pendingKeys
  })
  return Object.keys(map)
    .map((id) => {
      const card = map[id]
      const geo = normalizeGeo(card && card.geo)
      return geo ? { ...card, geo } : { ...card, geo: null }
    })
    .sort((a, b) => (b.shotAt || 0) - (a.shotAt || 0))
}

let _repairTried = false

/** 一页 100 张，最多翻 30 页（3000 只猫）；翻页中途失败就当作不完整，只用拿到的部分 */
const CLOUD_PAGE = 100
const CLOUD_MAX_PAGES = 30

/**
 * 从云端取图鉴。没指定 limit 时把所有页取全，返回 complete 表示「云端就这些了」。
 * 旧版云函数不返回 hasMore：不足一页当作取全，满一页当作可能被截断。
 */
async function fetchCloudCards(payload) {
  const wantAll = !(payload && payload.limit)
  const first = await callCloud('listCards', payload)
  if (!first || !Array.isArray(first.cards)) return { cards: [], complete: false }
  const cards = first.cards.slice()
  if (!wantAll) return { cards, complete: false }
  let hasMore = first.hasMore === undefined ? null : !!first.hasMore
  if (hasMore === null) return { cards, complete: cards.length < CLOUD_PAGE }
  let complete = true
  for (let page = 1; hasMore && page < CLOUD_MAX_PAGES; page++) {
    try {
      const next = await callCloud('listCards', { ...payload, limit: CLOUD_PAGE, offset: page * CLOUD_PAGE })
      const more = (next && next.cards) || []
      cards.push(...more)
      hasMore = !!(next && next.hasMore) && more.length > 0
    } catch (e) {
      console.warn('[api] cloud listCards page fail', page, e)
      complete = false
      break
    }
  }
  if (hasMore) complete = false
  return { cards, complete }
}

/** 一次最多核对几张，免得老设备第一次同步时卡住 */
const GONE_CHECK_BATCH = 10

/**
 * 本机有、云端完整列表里却没有的云端卡：多半是在另一台设备上删掉或送去流浪了。
 * 逐张再向云端确认一次（getCard），确实没有才从本机清掉，连同它的记忆和出门记录。
 * 只在本机建、还没传上云的卡（card_ 开头）和调试卡不碰。返回被清掉的 id。
 */
async function dropCardsGoneFromCloud(cloudCards, localCards) {
  const inCloud = {}
  cloudCards.forEach((c) => {
    if (!c) return
    if (c._id) inCloud[c._id] = true
    if (c.clientId) inCloud[c.clientId] = true
  })
  const suspects = (localCards || [])
    .map((c) => (c && c._id) || '')
    .filter((id) => id && !inCloud[id] && !/^(card_|debug_)/.test(id))
    .slice(0, GONE_CHECK_BATCH)
  if (!suspects.length) return []
  const checked = await Promise.all(
    suspects.map((id) =>
      callCloud('getCard', { cardId: id })
        // 只认云端明说的 gone；查询出错、旧版云函数都不算
        .then((res) => (res && !res.card && res.gone === true ? id : ''))
        .catch(() => '')
    )
  )
  const gone = checked.filter(Boolean)
  let roomChanged = false
  for (const id of gone) {
    try {
      const res = await local.deleteCard(id, { viaCloud: true })
      if (res && res.user) {
        cache.cacheUser(res.user)
        roomChanged = true
      }
      const card = (res && res.card) || {}
      removeLocalFiles([card.cutoutPath, card.originalPath, ...((res && res.memories) || []).map((m) => m.imagePath)])
    } catch (e) {
      console.warn('[api] drop card gone from cloud fail', id, e)
    }
  }
  if (roomChanged) lastCloudRoom = null
  if (gone.length) console.info('[api] dropped cards deleted elsewhere', gone.length)
  return gone
}

async function listCards(payload = {}) {
  const breed = payload && payload.breed
  const filterByBreed = breed && breed !== '全部'
  try {
    // 本地与云并行，避免「先本地再干等云函数」
    const localPromise = local.listCards(payload)
    const cloudPromise = useCloud
      ? fetchCloudCards(payload || {}).catch((e) => {
          console.warn('[api] cloud listCards fail, use local', e)
          return null
        })
      : Promise.resolve(null)

    const [localRes, cloudRes] = await Promise.all([localPromise, cloudPromise])
    let cloudCards = cloudRes && Array.isArray(cloudRes.cards) ? cloudRes.cards : null
    // 云端这次给的是完整图鉴（没筛品种、没限条数、没被截断）才能据此判断「云端没有这张卡了」
    const cloudComplete = !!(cloudRes && cloudRes.complete && !filterByBreed)

    // 孤儿修复只试一次（会话内），避免每次进图鉴都扫库
    if (
      useCloud &&
      !_repairTried &&
      cloudCards &&
      !cloudCards.length &&
      !(localRes.cards || []).length
    ) {
      _repairTried = true
      try {
        const repairedFlag = wx.getStorageSync('mxh_orphan_repaired')
        if (!repairedFlag) {
          const repair = await callCloud('repairOrphanCards', {})
          wx.setStorageSync('mxh_orphan_repaired', 1)
          if (repair && repair.count > 0) {
            console.info('[api] repaired orphan cards', repair)
            const again = await callCloud('listCards', payload || {})
            cloudCards = (again && again.cards) || []
          }
        }
      } catch (re) {
        console.warn('[api] repairOrphanCards fail', re)
      }
    }

    let localCards = localRes.cards || []
    if (cloudCards != null && cloudComplete) {
      const gone = await dropCardsGoneFromCloud(cloudCards, localCards)
      if (gone.length) localCards = localCards.filter((c) => gone.indexOf(c._id) < 0)
    }
    const cards =
      cloudCards == null
        ? localCards
        : mergeCardLists(cloudCards, localCards)
    const filtered = (
      filterByBreed ? cards.filter((c) => c.breed === breed) : cards
    ).map((c) => sanitizeCardMedia(applyLegacyPendingBreed(c)))
    if (!filterByBreed) cache.cacheCards(filtered)
    // 云端通了：顺手把之前没传上去的补传（后台跑，不挡这次列表）
    if (cloudCards != null) syncPending().catch(() => {})
    return { cards: filtered, fromCache: false }
  } catch (e) {
    const cards = cache.getCachedCards() || []
    return { cards: filterByBreed ? cards.filter((c) => c.breed === breed) : cards, fromCache: true }
  }
}

/* ---------------- 待同步补传 ----------------
 * 双写约定是「云端失败保留本地」。保留下来的东西不能永远只在这台手机上：
 * 换手机、重装、清缓存就没了，别人也看不到最新状态。这里把它们补传上去：
 *   1. 整张没上云的卡（card_ 开头）      2. 建了卡但图没传上去的
 *   3. 没传上去的字段修改（名字、备注…） 4. 没传上去的记忆、没删成的记忆
 *   5. 用户资料（开关、小屋布置、家具摆放）
 * 每次只处理一小批，失败的下次再试；云端明确拒绝的不再重试。
 */
const SYNC_MIN_GAP_MS = 60 * 1000
const SYNC_CARD_BATCH = 3
const SYNC_MEMORY_BATCH = 10
/** 刚建的卡 / 记忆正在走正常的双写，补传别抢 */
const SYNC_MIN_AGE_MS = 15 * 1000
let _syncing = null
let _lastSyncAt = 0
/** 这次运行里传不上去的图（文件不在了等）：本次会话不再试 */
const _syncSkip = {}

function hasPendingSync(p) {
  return !!(
    p.localCards.length || p.patches.length || p.imageless.some((c) => !_syncSkip[c._id]) ||
    p.memories.length || p.deletedMemories.length || p.profile.keys.length
  )
}

function syncPending({ force = false } = {}) {
  if (!useCloud) return Promise.resolve({ skipped: true })
  if (_syncing) return _syncing
  if (!force && Date.now() - _lastSyncAt < SYNC_MIN_GAP_MS) return Promise.resolve({ skipped: true })
  let pending
  try {
    pending = local.listPendingSync()
  } catch (e) {
    return Promise.resolve({ skipped: true })
  }
  if (!hasPendingSync(pending)) return Promise.resolve({ skipped: true, nothing: true })
  _lastSyncAt = Date.now()
  _syncing = runPendingSync()
    .catch((e) => {
      console.warn('[api] syncPending fail', e)
      return { error: true }
    })
    .then((done) => {
      _syncing = null
      return done
    })
  return _syncing
}

/** 本机能读到的图：用户目录下的文件，或者已经是云端 fileID */
function isUploadablePath(path) {
  const src = String(path || '')
  if (!src) return false
  if (src.indexOf('cloud://') === 0) return true
  const root = (wx.env && wx.env.USER_DATA_PATH) || ''
  return !!root && src.indexOf(root) === 0
}

async function runPendingSync() {
  const done = { cards: 0, images: 0, patches: 0, memories: 0, memoriesDeleted: 0, profile: 0 }
  const fresh = (item) => Date.now() - (Number(item.createdAt) || 0) < SYNC_MIN_AGE_MS
  let pending = local.listPendingSync()

  // 1. 整张没上云的卡
  const pushedIds = []
  for (const card of pending.localCards.filter((c) => !_pushing[c._id] && !fresh(c)).slice(0, SYNC_CARD_BATCH)) {
    _pushing[card._id] = true
    try {
      // 云端建卡不收纪念 / 相遇日期：先记成待同步，建好后随字段补传一起上去
      const later = ['memorial', 'metAt'].filter((k) => card[k])
      if (later.length) local.markCardPending(card._id, later)
      const pushed = await sendCardToCloud(card._id, {
        ...card,
        photoIdentity: (card.photoIdentities || [])[0] || null
      })
      if (pushed && pushed.card) {
        done.cards++
        pushedIds.push(pushed.card._id)
      }
    } catch (e) {
      console.warn('[api] sync local card fail', card._id, e)
      if (isRetryable(e)) break
    } finally {
      delete _pushing[card._id]
    }
  }
  if (pushedIds.length) {
    // 小屋里住着刚上云的猫：把换过 id 的名单告诉云端
    try {
      const { user } = await local.getProfile()
      const roomIds = [user && user.displayCardId, ...((user && user.roomMateIds) || [])]
      if (pushedIds.some((id) => roomIds.indexOf(id) >= 0)) local.markProfilePending(ROOM_KEYS)
    } catch (e) {
      /* ignore */
    }
    pending = local.listPendingSync()
  }

  // 2. 云端有卡、图却没传上去：别的手机上看是空白
  for (const card of pending.imageless.filter((c) => !_syncSkip[c._id]).slice(0, SYNC_CARD_BATCH)) {
    try {
      const [cut, orig] = await Promise.all([
        isUploadablePath(card.cutoutPath) ? uploadLocalImageToCloud(card.cutoutPath, 'cards/cutout') : '',
        isUploadablePath(card.originalPath) ? uploadLocalImageToCloud(card.originalPath, 'cards/original') : ''
      ])
      if (!cut && !orig) {
        _syncSkip[card._id] = true
        continue
      }
      const patch = {}
      if (cut) Object.assign(patch, { cutoutFileId: cut, cutoutPath: cut })
      if (orig) Object.assign(patch, { originalFileId: orig, originalPath: orig })
      const cloudRes = await callCloud('updateCard', { cardId: card._id, patch })
      if (cloudRes && cloudRes.card) {
        await local.mirrorCloudCard(cloudRes.card, { cutoutPath: card.cutoutPath, originalPath: card.originalPath })
        done.images++
      }
    } catch (e) {
      console.warn('[api] sync card image fail', card._id, e)
      _syncSkip[card._id] = true
    }
  }

  // 3. 没传上去的字段修改
  for (const { card, keys } of pending.patches) {
    const patch = {}
    keys.forEach((k) => {
      if (card[k] !== undefined) patch[k] = card[k]
    })
    // 云端的 path 字段跟着 fileID 走，别的手机才显示得出来
    if (patch.cutoutFileId) patch.cutoutPath = patch.cutoutFileId
    if (patch.originalFileId) patch.originalPath = patch.originalFileId
    try {
      const cloudRes = await callCloud('updateCard', { cardId: card._id, patch })
      local.clearCardPending(card._id, keys)
      if (cloudRes && cloudRes.card) {
        await local.mirrorCloudCard(cloudRes.card, { cutoutPath: card.cutoutPath, originalPath: card.originalPath })
      }
      done.patches++
    } catch (e) {
      console.warn('[api] sync card patch fail', card._id, e)
      // 云端不收（内容不合适、卡已不在）：放弃这次修改，之后以云端为准
      if (!isRetryable(e)) local.clearCardPending(card._id, keys)
      else break
    }
  }

  // 4. 没传上去的记忆
  const cloudMemoriesOf = {}
  for (const m of pending.memories.filter((x) => !_pushing[x._id] && !fresh(x)).slice(0, SYNC_MEMORY_BATCH)) {
    _pushing[m._id] = true
    try {
      if (!cloudMemoriesOf[m.cardId]) {
        const listed = await callCloud('listMemories', { cardId: m.cardId })
        cloudMemoriesOf[m.cardId] = ((listed && listed.memories) || []).slice()
      }
      // 上次其实传成功了、只是回包丢了：认回那一条，不再新建
      const pool = cloudMemoriesOf[m.cardId]
      const twinAt = pool.findIndex((c) => c && (c.clientId
        ? c.clientId === m._id
        : (c.text || '') === (m.text || '') && !!c.encounter === !!m.encounter &&
          Math.abs((c.createdAt || 0) - (m.createdAt || 0)) < 2 * 60 * 1000))
      let cloudMemory = twinAt >= 0 ? pool.splice(twinAt, 1)[0] : null
      if (!cloudMemory) {
        const res = await callCloud('createMemory', {
          cardId: m.cardId,
          text: m.text || '',
          encounter: !!m.encounter,
          happenedAt: m.happenedAt || 0,
          imagePath: '',
          imageFileId: m.imageFileId ||
            (isUploadablePath(m.imagePath) ? await uploadLocalImageToCloud(m.imagePath, 'memories/photos') : ''),
          photoIdentity: m.photoIdentity || null,
          clientId: m._id,
          clientCreatedAt: m.createdAt || 0
        })
        cloudMemory = res && res.memory
      }
      if (cloudMemory && cloudMemory._id) {
        await local.rekeyMemory(m._id, cloudMemory)
        done.memories++
      }
    } catch (e) {
      console.warn('[api] sync memory fail', m._id, e)
      if (isRetryable(e)) break
    } finally {
      delete _pushing[m._id]
    }
  }
  for (const id of pending.deletedMemories.slice(0, SYNC_MEMORY_BATCH)) {
    try {
      await callCloud('deleteMemory', { memoryId: id })
      local.clearMemoryDeleted(id)
      done.memoriesDeleted++
    } catch (e) {
      if (!isRetryable(e)) local.clearMemoryDeleted(id)
      else break
    }
  }

  // 5. 用户资料：开关、小屋布置、家具摆放
  const profile = local.listPendingSync().profile
  if (profile.keys.length) {
    const user = profile.user || {}
    // 小屋里还有没上云的猫：名单先不传，等它上云换了 id 再说
    const roomIds = [user.displayCardId, ...(user.roomMateIds || [])].filter(Boolean)
    const holdRoom = roomIds.some((id) => String(id).indexOf('card_') === 0)
    const sending = profile.keys.filter((k) => !(holdRoom && ROOM_KEYS.indexOf(k) >= 0))
    const payload = pendingProfilePayload(sending, user)
    if (Object.keys(payload).length) {
      try {
        await callCloud('updateProfile', payload)
        local.clearProfilePending(sending)
        done.profile = sending.length
      } catch (e) {
        console.warn('[api] sync profile fail', e)
        if (!isRetryable(e)) local.clearProfilePending(sending)
      }
    } else if (sending.length) {
      // 本机已经没有对应的值可传了：别一直挂着
      local.clearProfilePending(sending)
    }
  }

  const changed = done.cards + done.images + done.patches + done.memories + done.memoriesDeleted
  if (changed) {
    console.info('[api] synced pending', done)
    await refreshCardCache()
  }
  return done
}

async function repairOrphanCards() {
  if (!useCloud) return { count: 0, repaired: [] }
  _repairTried = true
  const res = await callCloud('repairOrphanCards', {})
  try {
    wx.setStorageSync('mxh_orphan_repaired', 1)
  } catch (e) {
    /* ignore */
  }
  return res
}

/**
 * 品种不再审核：旧卡上还挂着的「申请换成 X」直接当作生效品种展示。
 * 只改读出来的样子；用户下次换品种时 requestBreedChange 会把两边数据一起改正。
 */
function applyLegacyPendingBreed(card) {
  if (!card || !card.pendingBreed) return card
  return { ...card, breed: card.pendingBreed, pendingBreed: '', breedReviewStatus: '' }
}

async function getCard(cardId) {
  // 云端返回 { card: null } 时不会抛错，必须再读本地，否则「保存成功却提示卡牌不存在」
  if (useCloud) {
    try {
      const res = await callCloud('getCard', { cardId })
      if (res && res.card) return { ...res, card: applyLegacyPendingBreed(res.card) }
    } catch (e) {
      console.warn('[api] cloud getCard fail, fallback local', e)
    }
  }
  const localRes = await local.getCard(cardId)
  return localRes && localRes.card ? { ...localRes, card: applyLegacyPendingBreed(localRes.card) } : localRes
}

async function uploadLocalImageToCloud(filePath, folder) {
  if (!filePath) return ''
  let src = String(filePath)
  if (src.indexOf('cloud://') === 0) return src
  // 127.0.0.1/__tmp__ 不能直接 uploadFile，先落到 USER_DATA_PATH
  try {
    const persisted = await persistLocalImage(src)
    if (persisted && !isEphemeralPath(persisted)) src = persisted
  } catch (e) {
    console.warn('[api] persist before upload fail', e)
  }
  if (isEphemeralPath(src) && /^https?:\/\//i.test(src)) {
    // 仍是 http 临时链：再试一次 download
    try {
      const again = await persistLocalImage(src)
      if (again && !isEphemeralPath(again)) src = again
    } catch (e) {
      /* ignore */
    }
  }
  if (!src || (isEphemeralPath(src) && /^https?:\/\//i.test(src))) {
    console.warn('[api] skip upload, no stable local file', src)
    return ''
  }
  const cloudPath = `${folder}/${Date.now()}_${Math.random().toString(16).slice(2)}.png`
  return new Promise((resolve) => {
    wx.cloud.uploadFile({
      cloudPath,
      filePath: src,
      success: (res) => resolve(res.fileID || ''),
      fail: (err) => {
        console.warn('[api] upload card image fail', err)
        resolve('')
      }
    })
  })
}

/**
 * 把一张只在本机的卡（card_ 开头）送上云：传图 → 云端建卡 → 本机换成云端 id 并镜像。
 * 建卡时和之后补传都走这里；云端按 clientId 去重，重试不会建出两张。
 * 成功返回 { card }，云端没返回卡时返回 null；网络等异常向上抛。
 */
async function sendCardToCloud(localCardId, localPayload) {
  let pushed = null
  // 上次图已经传上去、只是建卡没成：直接用那次的 fileID，不重复传
  const [cutoutFileId, originalFileId] = await Promise.all([
    localPayload.cutoutFileId || uploadLocalImageToCloud(localPayload.cutoutPath, 'cards/cutout'),
    localPayload.originalFileId || uploadLocalImageToCloud(localPayload.originalPath, 'cards/original')
  ])
  let cloudRes
  try {
    cloudRes = await callCloud('createCard', {
      ...localPayload,
      clientId: localCardId || '',
      cutoutFileId: cutoutFileId || '',
      originalFileId: originalFileId || '',
      // 云端 path 字段尽量存 fileID，便于纯云端展示
      cutoutPath: cutoutFileId || localPayload.cutoutPath || '',
      originalPath: originalFileId || localPayload.originalPath || ''
    })
  } catch (e) {
    if (cutoutFileId || originalFileId) {
      await local.updateCard(localCardId, { cutoutFileId, originalFileId }).catch(() => {})
    }
    throw e
  }
  if (cloudRes && cloudRes.card && cloudRes.card._id) {
    try {
      // 先换 id（连带记忆/审核/小屋引用），再用云端字段覆盖本地镜像
      local.rekeyCard(localCardId, cloudRes.card._id)
      // 本地仍是临时链时不要写入镜像，改用云 fileID
      const localCut =
        localPayload.cutoutPath && !isEphemeralPath(localPayload.cutoutPath)
          ? localPayload.cutoutPath
          : ''
      const localOrig =
        localPayload.originalPath && !isEphemeralPath(localPayload.originalPath)
          ? localPayload.originalPath
          : ''
      const mirrored = await local.mirrorCloudCard(cloudRes.card, {
        cutoutPath: localCut || cutoutFileId || '',
        originalPath: localOrig || originalFileId || ''
      })
      pushed = { ...cloudRes, card: (mirrored && mirrored.card) || cloudRes.card }
      const res = pushed
      if (res.card.breedReviewStatus === 'pending' || res.card.pendingBreed) {
        local.upsertBreedReview({
          _id: res.card.breedReviewId || '',
          cardId: res.card._id,
          fromBreed: res.card.breed || '',
          toBreed: res.card.pendingBreed || '',
          recognizedBreed: res.card.recognizedBreed || '',
          status: 'pending',
          createdAt: res.card.createdAt || Date.now()
        })
      }
    } catch (e) {
      console.warn('[api] mirrorCloudCard fail', e)
    }
  }
  return pushed
}

async function createCard(payload) {
  // 定位可选：没有坐标也能保存，足迹页「未标注地点」里可以之后补
  let nextGeo = normalizeGeo(payload && payload.geo)
  // 模糊到街区后，按同街区已有猫散开，避免地图永远叠成 1 个点
  if (nextGeo) nextGeo = blurCoordinate(nextGeo.lat, nextGeo.lng)
  if (nextGeo) try {
    const listed = await listCards({})
    const cell = geoCellKey(nextGeo.lat, nextGeo.lng)
    const siblings = (listed.cards || []).filter((c) => {
      const g = normalizeGeo(c && c.geo)
      return g && geoCellKey(g.lat, g.lng) === cell
    })
    nextGeo =
      spreadFootprints(nextGeo.lat, nextGeo.lng, siblings.length, siblings.length + 1) || nextGeo
  } catch (e) {
    /* ignore spread fail */
  }
  // 临时抠图落到用户目录，避免重启/清缓存后图鉴空白
  const [cutoutPath, originalPath] = await Promise.all([
    persistLocalImage(payload.cutoutPath),
    persistLocalImage(payload.originalPath)
  ])
  const localPayload = {
    ...(payload || {}),
    geo: nextGeo,
    cutoutPath: cutoutPath || payload.cutoutPath || '',
    originalPath: originalPath || payload.originalPath || ''
  }

  // 双写约定：本地先写（界面立刻可用），云端成功后把本地 card_* 换成云端 id
  let res = await local.createCard(localPayload)
  const localCardId = res && res.card && res.card._id
  if (useCloud) {
    _pushing[localCardId] = true
    try {
      const pushed = await sendCardToCloud(localCardId, localPayload)
      if (pushed) res = pushed
    } catch (e) {
      // 云失败：保留本地结果，不回滚用户可见状态；之后 syncPending 会补传
      console.warn('[api] cloud createCard fail, keep local', e)
    } finally {
      delete _pushing[localCardId]
    }
  }
  // 刷新缓存
  try {
    const list = await listCards({})
    cache.cacheCards(list.cards)
  } catch (e) {
    /* ignore */
  }
  return res
}

/** 保证本地有这张卡的镜像（云端列表出来的卡可能尚未落本地） */
async function ensureLocalCard(cardId) {
  if (!cardId) return null
  try {
    const localHit = await local.getCard(cardId)
    if (localHit && localHit.card) return localHit.card
  } catch (e) {
    /* ignore */
  }
  if (useCloud) {
    try {
      const cloudRes = await callCloud('getCard', { cardId })
      if (cloudRes && cloudRes.card) {
        const mirrored = await local.mirrorCloudCard(cloudRes.card, {
          cutoutPath: cloudRes.card.cutoutPath || '',
          originalPath: cloudRes.card.originalPath || ''
        })
        return (mirrored && mirrored.card) || cloudRes.card
      }
    } catch (e) {
      console.warn('[api] ensureLocalCard cloud fail', e)
    }
  }
  // 列表缓存兜底
  const cached = (cache.getCachedCards() || []).find((c) => c && c._id === cardId)
  if (cached) {
    try {
      const mirrored = await local.mirrorCloudCard(cached, {
        cutoutPath: cached.cutoutPath || '',
        originalPath: cached.originalPath || ''
      })
      return (mirrored && mirrored.card) || cached
    } catch (e) {
      return cached
    }
  }
  return null
}

/** 云端明确拒绝的请求重试也没用；其余（断网、超时、云函数异常）之后再试 */
const NO_RETRY_CODES = ['CONTENT_RISKY', 'BAD_REQUEST', 'NOT_FOUND', 'FORBIDDEN']
function isRetryable(err) {
  return !(err && err.code && NO_RETRY_CODES.indexOf(err.code) >= 0)
}

/** 只在本机的卡（card_ 开头）整张补传，不用单独记字段 */
function markCardPendingQuiet(cardId, keys) {
  if (!cardId || /^(card_|debug_)/.test(String(cardId))) return
  try {
    local.markCardPending(cardId, keys)
  } catch (e) {
    /* 记不下就算了，不影响这次保存 */
  }
}

async function updateCard(cardId, patch, { requireCloudWrite = false } = {}) {
  // 云端合并出来的卡可能不在本地：先镜像再改
  await ensureLocalCard(cardId)
  // 禁止客户端直接改品种，统一走 requestBreedChange
  const safePatch = { ...(patch || {}) }
  if (safePatch.breed !== undefined && !safePatch._breedReviewApply) {
    delete safePatch.breed
  }

  if (requireCloudWrite) {
    if (!useCloud) return local.updateCard(cardId, safePatch)
    const cloudRes = await callCloud('updateCard', { cardId, patch: safePatch })
    if (!cloudRes.card) throw new Error('云端未返回更新后的猫卡')
    const { card } = cloudRes
    try {
      const localRes = await local.getCard(cardId)
      await local.mirrorCloudCard(card, (localRes && localRes.card) || {})
    } catch (err) {
      console.warn('[api] updateCard local mirror fail', err)
    }
    return cloudRes
  }

  let localRes = null
  // 名字 / 地点会给别人看，云端可能因内容安全拒绝：先记下旧值，被拒时改回去并提示
  let previousText = null
  if (useCloud && (safePatch.name !== undefined || safePatch.placeText !== undefined)) {
    try {
      const before = await local.getCard(cardId)
      if (before && before.card) previousText = { name: before.card.name || '', placeText: before.card.placeText || '' }
    } catch (e) {
      /* 拿不到旧值就不回滚 */
    }
  }
  try {
    localRes = await local.updateCard(cardId, safePatch)
  } catch (e) {
    console.warn('[api] local updateCard', e)
  }
  let res = localRes
  if (useCloud) {
    try {
      const cloudRes = await callCloud('updateCard', { cardId, patch: safePatch })
      if (cloudRes && cloudRes.card) {
        local.clearCardPending(cardId, Object.keys(safePatch))
        // 刚写入的 geo 以本地补丁为准，防止镜像把散开坐标冲掉
        const mirroredCard = {
          ...cloudRes.card,
          geo:
            safePatch.geo !== undefined
              ? normalizeGeo(safePatch.geo) || normalizeGeo(cloudRes.card.geo)
              : pickGeo(cloudRes.card.geo, localRes && localRes.card && localRes.card.geo)
        }
        res = { ...cloudRes, card: mirroredCard }
        try {
          await local.mirrorCloudCard(mirroredCard, {
            cutoutPath: (safePatch && safePatch.cutoutPath) || mirroredCard.cutoutPath || '',
            originalPath: (safePatch && safePatch.originalPath) || mirroredCard.originalPath || ''
          })
        } catch (me) {
          /* ignore */
        }
      } else if (cloudRes && cloudRes.error) {
        throw new Error(cloudRes.error)
      }
    } catch (e) {
      // 内容安全拒绝不是「云端故障」：这段文字本来就不该保存，本地改回去并告诉用户
      if (e && e.code === 'CONTENT_RISKY') {
        if (previousText) {
          const revert = {}
          if (safePatch.name !== undefined) revert.name = previousText.name
          if (safePatch.placeText !== undefined) revert.placeText = previousText.placeText
          await local.updateCard(cardId, revert).catch(() => {})
        }
        throw e
      }
      console.warn('[api] cloud updateCard fail, keep local', e)
      // 网络或云端故障：记下哪些字段没传上去，之后补传；云端明确拒绝的（日期不对等）不重试
      if (localRes && isRetryable(e)) markCardPendingQuiet(cardId, Object.keys(safePatch))
    }
  } else if (localRes) {
    // 云还没连上（启动时初始化失败等）：同样记下，连上后补传
    markCardPendingQuiet(cardId, Object.keys(safePatch))
  }
  if (!res || !res.card) {
    if (localRes && localRes.card) return localRes
    throw new Error('更新失败')
  }
  if (res.card && res.card.geo) {
    res.card.geo = normalizeGeo(res.card.geo)
  }
  try {
    const list = await listCards({})
    cache.cacheCards(list.cards)
  } catch (e) {
    /* ignore */
  }
  return res
}

async function requestBreedChange(cardId, breed) {
  await ensureLocalCard(cardId)
  const res = await dualWrite({
    action: 'requestBreedChange',
    localWrite: () => local.requestBreedChange(cardId, breed),
    cloudPayload: { cardId, breed },
    afterCloud: async (cloudRes, localRes) => {
      const card = {
        ...(cloudRes.card || localRes.card || {}),
        pendingBreed:
          (cloudRes.card && cloudRes.card.pendingBreed) ||
          (localRes.card && localRes.card.pendingBreed) ||
          breed,
        breedReviewStatus:
          (cloudRes.card && cloudRes.card.breedReviewStatus) ||
          (localRes.card && localRes.card.breedReviewStatus) ||
          'pending',
        breedReviewId:
          (cloudRes.card && cloudRes.card.breedReviewId) ||
          (localRes.card && localRes.card.breedReviewId) ||
          ''
      }
      await local.mirrorCloudCard(card, {
        cutoutPath: card.cutoutPath || '',
        originalPath: card.originalPath || ''
      })
      local.upsertBreedReview({
        _id: card.breedReviewId || (localRes.review && localRes.review._id) || '',
        cardId,
        fromBreed: (localRes.review && localRes.review.fromBreed) || card.breed || '',
        toBreed: card.pendingBreed || breed,
        recognizedBreed: card.recognizedBreed || '',
        status: 'pending',
        createdAt: (localRes.review && localRes.review.createdAt) || Date.now()
      })
      return { ...(cloudRes || {}), ...(localRes || {}), card, toast: (cloudRes && cloudRes.toast) || (localRes && localRes.toast) }
    }
  })
  await refreshCardCache()
  return res
}

async function reviewBreedChange(payload) {
  const body = payload || {}
  const approve = !!body.approve
  const res = await dualWrite({
    action: 'reviewBreedChange',
    localWrite: () => local.reviewBreedChange(body),
    cloudPayload: (localRes) => ({
      ...body,
      cardId: body.cardId || (localRes.card && localRes.card._id) || '',
      approve,
      approveBreed: approve && localRes.card ? localRes.card.breed : ''
    }),
    afterCloud: async (cloudRes, localRes) => {
      const localCard = localRes && localRes.card
      let card = { ...(cloudRes.card || localCard || {}) }
      if (isWeakBreedLabel(card.breed) && localCard && !isWeakBreedLabel(localCard.breed)) {
        card.breed = localCard.breed
        card.confidence = localCard.confidence || 100
      }
      card.pendingBreed = ''
      card.breedReviewStatus = approve ? 'approved' : 'rejected'
      card.breedReviewId = ''
      await local.mirrorCloudCard(card, {
        cutoutPath: card.cutoutPath || '',
        originalPath: card.originalPath || ''
      })
      local.upsertBreedReview({
        _id: body.reviewId || '',
        cardId: card._id || body.cardId,
        toBreed: card.breed || '',
        status: approve ? 'approved' : 'rejected',
        reviewedAt: Date.now()
      })
      return {
        ...(localRes || {}),
        ...(cloudRes || {}),
        card,
        toast: (cloudRes && cloudRes.toast) || (localRes && localRes.toast)
      }
    }
  })
  if (res && res.card) {
    local.upsertBreedReview({
      _id: body.reviewId || '',
      cardId: res.card._id || body.cardId,
      toBreed: res.card.breed || '',
      status: approve ? 'approved' : 'rejected',
      reviewedAt: Date.now()
    })
  }
  await refreshCardCache()
  return res
}

async function listBreedReviews(payload) {
  const localRes = await local.listBreedReviews(payload || {})
  let cloudList = null
  if (useCloud) {
    try {
      const cloudRes = await callCloud('listBreedReviews', payload || {})
      if (cloudRes && Array.isArray(cloudRes.list)) cloudList = cloudRes.list
    } catch (e) {
      console.warn('[api] cloud listBreedReviews fail, use local', e)
    }
  }
  // 云端空列表不能盖掉本地待审（集合未建、函数未部署、openid 未对齐时常见）
  const map = {}
  ;(localRes.list || []).forEach((r) => {
    if (!r) return
    const key = r._id || `${r.cardId}_${r.toBreed}_${r.createdAt || 0}`
    map[key] = r
  })
  ;(cloudList || []).forEach((r) => {
    if (!r) return
    const key = r._id || `${r.cardId}_${r.toBreed}_${r.createdAt || 0}`
    map[key] = { ...(map[key] || {}), ...r }
    // 云端审核单同步进本地，保证下次离线也能审/能见
    try {
      local.upsertBreedReview(map[key])
    } catch (e) {
      /* ignore */
    }
  })
  let list = Object.keys(map).map((k) => map[k])
  const status = payload && payload.status
  if (status) list = list.filter((r) => r && r.status === status)
  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  return { list }
}

/** 给丢图的卡补一张图：本地持久化 + 云上传 */
async function reattachCardImage(cardId, filePath) {
  if (!cardId || !filePath) throw new Error('缺少图片')
  const ensured = await ensureLocalCard(cardId)
  if (!ensured) throw new Error('找不到这张卡')

  const localPath = await persistLocalImage(filePath)
  let stable = localPath && !isEphemeralPath(localPath) ? localPath : ''
  if (!stable) {
    // chooseMedia 的 tempFilePath 再拷一次
    const again = await persistLocalImage(filePath)
    stable = again && !isEphemeralPath(again) ? again : filePath
  }

  let cutoutFileId = ''
  if (useCloud) {
    cutoutFileId = await uploadLocalImageToCloud(stable, 'cards/cutout')
  }
  // 本地路径优先用于开发者工具展示；云 fileID 双写
  const patch = {
    cutoutPath: (!isEphemeralPath(stable) && stable) || cutoutFileId || stable,
    originalPath: (!isEphemeralPath(stable) && stable) || cutoutFileId || stable,
    cutoutFileId: cutoutFileId || '',
    originalFileId: cutoutFileId || '',
    mattingFailed: true,
    // 换了一张没抠的原图：旧的卡通形象不再对得上，清掉，小屋改显示这张照片
    coat: null
  }
  const res = await updateCard(cardId, patch)
  if (!res || !res.card) throw new Error('补图保存失败')
  return res
}

/**
 * 原图卡补贴纸：服务忙时先用原图存下的卡，事后重新抠好了换上贴纸。
 * 只换 cutout，原图不动；贴纸先落到本地，再传云，两边一起改。
 * 开了云但贴纸没传上去就整体不改（猫卡还是原图卡，可以再试），免得云端指向一个本机路径。
 */
async function restickerCard(cardId, cutoutPath, { coat } = {}) {
  if (!cardId || !cutoutPath) throw new Error('缺少贴纸')
  const ensured = await ensureLocalCard(cardId)
  if (!ensured) throw new Error('找不到这张卡')

  const localPath = await persistLocalImage(cutoutPath)
  const stable = localPath && !isEphemeralPath(localPath) ? localPath : cutoutPath
  let cutoutFileId = ''
  if (useCloud) {
    cutoutFileId = await uploadLocalImageToCloud(stable, 'cards/cutout')
    if (!cutoutFileId) throw new Error('贴纸没传上去，稍后再试一次')
  }
  const patch = {
    cutoutPath: (!isEphemeralPath(stable) && stable) || cutoutFileId || stable,
    cutoutFileId,
    mattingFailed: false
  }
  if (coat !== undefined) patch.coat = coat
  const res = await updateCard(cardId, patch)
  if (!res || !res.card) throw new Error('贴纸没保存上，请重试')
  return res
}

/** 按 _id 合并：云端覆盖同 id，本地独有（云写失败时）保留；云端空列表不会清掉本地 */
function mergeById(cloudList, localList) {
  const map = {}
  ;(localList || []).forEach((x) => {
    if (x && x._id) map[x._id] = x
  })
  ;(cloudList || []).forEach((x) => {
    if (x && x._id) map[x._id] = { ...(map[x._id] || {}), ...x }
  })
  return Object.keys(map).map((k) => map[k])
}

async function listMemories(cardId) {
  const localRes = await local.listMemories(cardId)
  if (!useCloud) return localRes
  try {
    const cloudRes = await callCloud('listMemories', { cardId })
    const deleted = local.deletedMemoryIds()
    const cloudMemories = ((cloudRes && cloudRes.memories) || []).filter((m) => m && deleted.indexOf(m._id) < 0)
    const memories = mergeById(cloudMemories, localRes.memories).sort(
      (a, b) => (a.createdAt || 0) - (b.createdAt || 0)
    )
    return { memories }
  } catch (e) {
    console.warn('[api] cloud listMemories fail, use local', e)
    return localRes
  }
}

let embeddingUnavailable = false
/** 本机服务没开或没配模型：这次运行不再试本机 */
let localEmbedOff = false

/** 只有微信开发者工具里才连得到本机 127.0.0.1；手机上一律走云函数 */
function isDevtools() {
  try {
    const info = (wx.getDeviceInfo && wx.getDeviceInfo()) || wx.getSystemInfoSync()
    return !!info && info.platform === 'devtools'
  } catch (e) {
    return false
  }
}

/** rembg /health 的 embed 开关：没配模型时别打 /api/embed（避免 503 + 多余画布导出） */
function noteLocalEmbedAvailability(health) {
  if (!health || health.embed == null) return
  localEmbedOff = health.embed === false
}

/**
 * 开发者工具里直接请求本机 scripts/rembg-server.py 的 /api/embed。
 * 云函数跑在腾讯云上，访问不到本机，所以本地调试不能走云端这条路。
 */
function embedLocally(imageBase64) {
  const base = String(require('../constants/matting-local').BASE_URL || 'http://127.0.0.1:7001').replace(/\/$/, '')
  return new Promise((resolve) => {
    wx.request({
      url: `${base}/api/embed`,
      method: 'POST',
      data: wx.base64ToArrayBuffer(imageBase64),
      header: { 'Content-Type': 'image/jpeg' },
      timeout: 8000,
      success: (res) => resolve({ status: res.statusCode, embedding: (res.data && res.data.embedding) || '' }),
      fail: () => resolve({ status: 0, embedding: '' })
    })
  })
}

/** 订阅提醒：只在云端有意义（推送靠云函数定时检查），本地模式直接跳过 */
async function subscribeReminder(kinds) {
  if (!useCloud) return { ok: false }
  return callCloud('subscribeReminder', { kinds })
}

/** 附近还有几个人也遇见过这只猫（只给人数）；本地模式 / 出错都当 0 */
async function countAcquaintances(cardId) {
  if (!useCloud || !cardId) return 0
  try {
    const res = await callCloud('countAcquaintances', { cardId })
    return Number(res && res.count) || 0
  } catch (e) {
    return 0
  }
}

/** 管理员：最近 N 天的漏斗 / 渠道 / 留存 */
async function funnelStats(days = 7) {
  return callCloud('funnelStats', { days })
}

function canEmbedCatPhoto() {
  // 开发者工具：只看本机 ReID；没开就走 phash 查重，别为云端 embed 再导出大图
  if (isDevtools()) return !localEmbedOff
  return !!(useCloud && !embeddingUnavailable)
}

async function embedCatPhoto(imageBase64) {
  if (!canEmbedCatPhoto() || !imageBase64) return ''
  if (isDevtools() && !localEmbedOff) {
    const res = await embedLocally(imageBase64)
    if (res.embedding) return res.embedding
    // 连不上或 503（没配 CAT_REID_MODEL）
    if (res.status === 0 || res.status === 503) localEmbedOff = true
    return ''
  }
  if (!useCloud || embeddingUnavailable) return ''
  try {
    const result = await callCloud('embedCatPhoto', { imageBase64 })
    if (result.code === 'DISABLED') embeddingUnavailable = true
    return result.embedding || ''
  } catch (e) {
    if (e && e.code === 'BAD_ACTION') embeddingUnavailable = true
    return ''
  }
}

async function createMemory(payload) {
  await ensureLocalCard(payload && payload.cardId)
  const imagePath = await persistLocalImage(payload.imagePath)
  const input = { ...payload, imagePath }
  let localId = ''
  return dualWrite({
    action: 'createMemory',
    localWrite: async () => {
      const res = await local.createMemory(input)
      if (res && res.memory) {
        localId = res.memory._id
        _pushing[localId] = true
      }
      return res
    },
    // clientId：云端据此去重，这次没传上、之后补传也不会存出两条
    cloudPayload: async (localRes) => ({
      ...input,
      imagePath: '',
      imageFileId: await uploadLocalImageToCloud(imagePath, 'memories/photos'),
      clientId: localId,
      clientCreatedAt: (localRes && localRes.memory && localRes.memory.createdAt) || 0
    }),
    afterCloud: async (cloudRes, localRes) => {
      if (cloudRes && cloudRes.memory && localId) {
        const re = await local.rekeyMemory(localId, cloudRes.memory)
        if (re && re.memory) return { memory: re.memory }
      }
      return cloudRes || localRes
    }
  }).finally(() => {
    delete _pushing[localId]
  })
}

async function deleteMemory(memoryId) {
  const localRes = await local.deleteMemory(memoryId)
  // 还没传上云的记忆（mem_ 开头）云端没有，本机删掉就完了
  if (String(memoryId || '').indexOf('mem_') === 0) return localRes
  if (!useCloud) {
    local.markMemoryDeleted(memoryId)
    return localRes
  }
  try {
    const cloudRes = await callCloud('deleteMemory', { memoryId })
    return {
      ...(localRes || {}),
      ...(cloudRes || {}),
      cardId: (cloudRes && cloudRes.cardId) || (localRes && localRes.cardId) || ''
    }
  } catch (e) {
    console.warn('[api] cloud deleteMemory fail, keep local', e)
    // 云端没删成：记下来，列表里不再显示，之后补删（否则下次打开它又回来了）
    if (isRetryable(e)) local.markMemoryDeleted(memoryId)
    return localRes
  }
}

async function reportDuelResult(payload) {
  return dualWrite({
    action: 'reportDuelResult',
    localWrite: () => local.reportDuelResult(payload),
    cloudPayload: payload || {}
  })
}

function filtersFromCards(cards) {
  const counts = {}
  ;(cards || []).forEach((c) => {
    const breed = (c && c.breed) || '待识别'
    counts[breed] = (counts[breed] || 0) + 1
  })
  return Object.keys(counts)
    .map((breed) => ({ breed, count: counts[breed] }))
    .sort((a, b) => b.count - a.count)
}

async function breedFilters(cardsMaybe) {
  // 优先用已有列表现算，禁止再打一遍 listCards
  if (Array.isArray(cardsMaybe)) {
    return { filters: filtersFromCards(cardsMaybe) }
  }
  const cached = cache.getCachedCards()
  if (cached && cached.length) {
    return { filters: filtersFromCards(cached) }
  }
  try {
    return { filters: local.breedFilters() }
  } catch (e) {
    return { filters: [] }
  }
}

let lastCloudRoom = null

async function getCloudRoomState() {
  try {
    const room = await callCloud('getRoomState', {})
    lastCloudRoom = room
    return room
  } catch (err) {
    console.warn('[api] cloud getRoomState fail', err)
  }

  try {
    const { user } = await callCloud('getProfile', {})
    if (user) {
      const outing = user.outing || {}
      const away = outing.status === 'out' || outing.status === 'visiting'
      // 兜底结果也记下来：护理前要靠它把云端小屋布局镜像到本地
      lastCloudRoom = {
        user,
        myCatStatus: away ? 'away' : user.displayCardId ? 'home' : 'none',
        outingPhase: away ? outing.status : user.displayCardId ? 'home' : 'none',
        outingCardId: away ? outing.cardId || user.displayCardId || '' : '',
        outingCatName: '',
        visitor: null,
        leftTrace: null,
        unreadBadge: outing.unreadReport ? 1 : 0,
        unreadReport: outing.unreadReport || null,
        autoShowReport: false
      }
      return lastCloudRoom
    }
  } catch (err) {
    console.warn('[api] cloud room profile fail', err)
  }
  return lastCloudRoom
}

function furnitureFromCloud(cloudUser) {
  if (!cloudUser || !Array.isArray(cloudUser.roomFurniture)) return null
  try {
    return local.mirrorCloudFurniture(cloudUser.roomFurniture, cloudUser.roomFurnitureAt)
  } catch (e) {
    return null
  }
}

async function getRoomState() {
  const [localRoom, cloudRes] = await Promise.all([
    local.getRoomState({ cloudMode: useCloud }),
    useCloud ? getCloudRoomState() : null
  ])
  const localTrip = localRoom.outingCardId.startsWith('card_') && !(cloudRes && cloudRes.outingCardId)
  const localOuting = localTrip ? {
    myCatStatus: localRoom.myCatStatus,
    outingPhase: localRoom.outingPhase,
    outingCardId: localRoom.outingCardId,
    outingCatName: localRoom.outingCatName
  } : {}

  // 云模式下出门和访客都以云端状态为准。
  let res = cloudRes
    ? {
        ...localRoom,
        ...cloudRes,
        user: {
          ...(localRoom.user || {}),
          ...(cloudRes.user || {}),
          displayCardId:
            (cloudRes.user && cloudRes.user.displayCardId) ||
            (localRoom.user && localRoom.user.displayCardId) ||
            '',
          roomMateIds: [
            ...((cloudRes.user && cloudRes.user.roomMateIds) || []),
            ...((localRoom.user && localRoom.user.roomMateIds) || []).filter((id) => id.startsWith('card_'))
          ]
        },
        displayCard: cloudRes.displayCard || localRoom.displayCard || null,
        care: localRoom.care,
        careBars: localRoom.careBars,
        // 家具摆放：云端比本机新（换了手机、重装）就用云端的，否则用本机的
        furniture: furnitureFromCloud(cloudRes.user) || localRoom.furniture,
        ...localOuting
      }
    : useCloud
      ? {
          ...localRoom,
          myCatStatus: localRoom.displayCard ? 'home' : 'none',
          outingPhase: localRoom.displayCard ? 'home' : 'none',
          outingCardId: '',
          outingCatName: '',
          visitor: null,
          leftTrace: null,
          unreadBadge: 0,
          unreadReport: null,
          autoShowReport: false,
          ...localOuting
        }
      : localRoom

  const displayId = res && res.user && res.user.displayCardId
  if (displayId && res.displayCard && res.displayCard._id !== displayId) res.displayCard = null
  if (displayId && !res.displayCard) {
    try {
      const localCard = await local.getCard(displayId)
      if (localCard && localCard.card) {
        res = {
          ...res,
          displayCard: localCard.card,
          myCatStatus:
            res.myCatStatus && res.myCatStatus !== 'none' ? res.myCatStatus : 'home'
        }
      }
    } catch (e) {
      console.warn('[api] fill displayCard from local fail', e)
    }
  }

  if (res.displayCard && (!res.myCatStatus || res.myCatStatus === 'none')) {
    res.myCatStatus =
      localRoom.myCatStatus && localRoom.myCatStatus !== 'none'
        ? localRoom.myCatStatus
        : 'home'
  }

  return res
}

/**
 * 小屋画面按云端布局显示，护理却走本地：换设备 / 清过缓存时本地没有小屋布局，
 * 会报「小屋里还没有猫」或护理错猫。护理前把云端的小屋布局和这只猫镜像到本地。
 */
async function mirrorCloudRoomLayout(cardId) {
  const cloudUser = useCloud && lastCloudRoom && lastCloudRoom.user
  if (!cloudUser) return
  const cloudIds = [cloudUser.displayCardId, ...(cloudUser.roomMateIds || [])].filter(Boolean)
  if (!cloudIds.length) return
  const target = cardId || cloudUser.displayCardId || ''
  if (!target || cloudIds.indexOf(target) < 0) return
  try {
    const { user } = await local.getProfile()
    const localIds = [user && user.displayCardId, ...((user && user.roomMateIds) || [])].filter(Boolean)
    if (localIds.indexOf(target) >= 0) return
    await ensureLocalCard(target)
    // 本地独有的本机猫（card_ 开头）保留在同住名单里
    const localOnly = localIds.filter((id) => id.startsWith('card_') && cloudIds.indexOf(id) < 0)
    const res = await local.updateProfile({
      displayCardId: cloudUser.displayCardId || target,
      roomMateIds: [...(cloudUser.roomMateIds || []), ...localOnly]
    })
    if (res && res.user) cache.cacheUser(res.user)
  } catch (e) {
    console.warn('[api] mirror cloud room layout fail', e)
  }
}

async function careCat(payload) {
  // 护理状态优先本地，保证离线衰减与互动即时；亲密度同步云端
  if (payload && payload.cardId && lastCloudRoom && lastCloudRoom.outingCardId === payload.cardId) {
    const err = new Error('它还在外面呢')
    err.code = 'CAT_AWAY'
    throw err
  }
  await mirrorCloudRoomLayout(payload && payload.cardId)
  const res = await local.careCat({ ...(payload || {}), useCloudOuting: useCloud })
  if (res && res.user) {
    cache.cacheUser(res.user)
    syncRoomProfile(res.user)
  }
  if (res && res.cardId && res.intimacyPatch) {
    try {
      await updateCard(res.cardId, res.intimacyPatch)
    } catch (e) {
      console.warn('[api] sync intimacy fail, keep local', e)
    }
  }
  return res
}

async function saveRoomFurniture(payload) {
  // 双写：本机先存（立刻生效），再同步到用户资料；云端没存上就记下，之后补传
  const res = await local.saveRoomFurniture(payload || {})
  local.markProfilePending(['roomFurniture'])
  if (useCloud) {
    try {
      await callCloud('updateProfile', { roomFurniture: res.furniture })
      local.clearProfilePending(['roomFurniture'])
    } catch (e) {
      console.warn('[api] cloud save furniture fail, keep local', e)
    }
  }
  return res
}

async function interactVisitor({ visitId, action, source } = {}) {
  return useCloud && source !== 'local'
    ? callCloud('interactVisitor', { visitId, interaction: action })
    : local.interactVisitor({ visitId, action })
}

async function dismissReport(payload = {}) {
  return dualWrite({
    action: 'dismissReport',
    localWrite: () => local.dismissReport(payload),
    cloudPayload: payload || {}
  })
}

async function dismissLeftTrace(payload) {
  return dualWrite({
    action: 'dismissLeftTrace',
    localWrite: () => local.dismissLeftTrace(payload),
    cloudPayload: payload || {}
  })
}

async function listOutingLogs(payload) {
  // 不能用 withFallback：云端空列表会盖掉本地有效记录
  const localRes = await local.listOutingLogs(payload)
  if (!useCloud) return localRes
  try {
    const cloudRes = await callCloud('listOutingLogs', payload)
    const cloudLogs = (cloudRes && cloudRes.logs) || []
    if (!cloudLogs.length) return localRes
    const logs = mergeById(cloudLogs, localRes.logs).sort(
      (a, b) => (b.returnedAt || 0) - (a.returnedAt || 0)
    )
    return { logs }
  } catch (e) {
    console.warn('[api] cloud listOutingLogs fail, use local', e)
    return localRes
  }
}

async function listCatFriends(payload = {}) {
  const localRes = await local.listCatFriends(payload)
  if (!useCloud) return localRes
  try {
    const result = await callCloud('listCatFriends', payload)
    if (!result || !Array.isArray(result.friends)) return localRes
    // 本机移除过、当时没同步上的：继续隐藏，并补一次云端移除
    const pending = local.mirrorCatFriends(result.friends, payload.cardId)
    pending.forEach((row) => {
      callCloud('removeCatFriend', { myCardId: row.myCardId, friendCardId: row.friendCardId, report: row.report || '' })
        .catch((e) => console.warn('[api] retry removeCatFriend fail', e))
    })
    const keyOf = (row) => `${row.myCardId}:${row.friendCardId}`
    const removed = new Set(pending.map(keyOf))
    const rows = new Map()
    ;[...localRes.friends.filter((row) => !local.isCloudRelation(row)), ...result.friends].forEach((row) => {
      if (!removed.has(keyOf(row))) rows.set(keyOf(row), row)
    })
    return { friends: [...rows.values()] }
  } catch (e) {
    console.warn('[api] cloud listCatFriends fail, use local', e)
    return localRes
  }
}

/** 移除（可同时举报）猫友：本地先隐藏，云端失败会在下次打开猫友页时补上 */
async function removeCatFriend({ myCardId, friendCardId, report = '' }) {
  const payload = { myCardId, friendCardId, report }
  return dualWrite({
    action: 'removeCatFriend',
    localWrite: () => local.removeCatFriend(payload),
    cloudPayload: payload
  })
}

/** 测试模式：出门的猫立刻回家。云端的猫由云函数推进，只存在本机的猫走本地 */
async function debugReturnHome(cardId) {
  return useCloud && !String(cardId || '').startsWith('card_')
    ? callCloud('debugReturnHome')
    : local.debugReturnHome()
}

async function listVisitLogs(payload = {}) {
  const localRes = await local.listVisitLogs(payload || {})
  if (!useCloud) return localRes
  try {
    const cloudRes = await callCloud('listVisitLogs', payload || {})
    const cloudLogs = (cloudRes && cloudRes.logs) || []
    if (!cloudLogs.length) return localRes
    const map = {}
    ;(localRes.logs || []).forEach((l) => {
      if (!l) return
      const key = l.visitId || l._id || `${l.direction}_${l.at}`
      map[key] = l
    })
    cloudLogs.forEach((l) => {
      if (!l) return
      const key = l.visitId || l._id || `${l.direction}_${l.at}`
      map[key] = { ...(map[key] || {}), ...l }
    })
    const logs = Object.keys(map)
      .map((k) => map[k])
      .sort((a, b) => (b.at || 0) - (a.at || 0))
    return { logs }
  } catch (e) {
    console.warn('[api] listVisitLogs cloud fail', e)
    return localRes
  }
}

async function debugAdvanceOuting() {
  // 仅本地加速验收
  return local.debugAdvanceOuting()
}

async function releaseCard(cardId) {
  if (!cardId) throw new Error('缺少猫卡')
  let res
  if (useCloud && !String(cardId).startsWith('card_')) {
    res = await callCloud('releaseCard', { cardId })
    if (!res.released) throw new Error('没送成，请确认云函数已更新')
    try {
      lastCloudRoom = null
      const localRes = await local.releaseCard(cardId, res.released, res.room)
      cache.cacheUser(localRes.user)
    } catch (e) {
      console.warn('[api] mirror released card fail', e)
    }
  } else {
    res = await local.releaseCard(cardId)
    if (res.user) cache.cacheUser(res.user)
  }
  await refreshCardCache()
  return res
}

/** 本机存的图片文件（USER_DATA_PATH 下）顺手删掉；删不掉不影响结果 */
function removeLocalFiles(paths) {
  const root = (wx.env && wx.env.USER_DATA_PATH) || ''
  if (!root || typeof wx.getFileSystemManager !== 'function') return
  const fs = wx.getFileSystemManager()
  ;(paths || []).forEach((p) => {
    if (!p || String(p).indexOf(root) !== 0) return
    try {
      fs.unlink({ filePath: p, fail: () => {} })
    } catch (e) {
      /* ignore */
    }
  })
}

/**
 * 删除猫卡：只删自己这一份，不进流浪池。
 * 和送去流浪一样以云端为准：云端没删成就整体不删（否则下次同步它又会从云端回来），
 * 云端删成后再清本机；只存在本机的卡直接删本机。
 */
async function deleteCard(cardId) {
  if (!cardId) throw new Error('缺少猫卡')
  let localRes
  if (useCloud && !String(cardId).startsWith('card_')) {
    const res = await callCloud('deleteCard', { cardId })
    if (!res || !res.ok) throw new Error((res && res.error) || '没删成，请确认云函数已更新')
    lastCloudRoom = null
    localRes = await local.deleteCard(cardId, { viaCloud: true, cloudRoom: res.room || null })
  } else {
    localRes = await local.deleteCard(cardId)
  }
  if (localRes.user) cache.cacheUser(localRes.user)
  const gone = localRes.card || {}
  removeLocalFiles([
    gone.cutoutPath,
    gone.originalPath,
    ...(localRes.memories || []).map((m) => m.imagePath)
  ])
  await refreshCardCache()
  return { ok: true }
}

/**
 * 24 小时内把准备去流浪的卡叫回来。云端的卡以云端为准（放回 cards），再镜像到本机；
 * 只在本机的卡直接从本机留着的那份恢复。
 */
async function recallReleased(item) {
  const releasedId = (item && item._id) || ''
  const cardId = (item && item.cardId) || ''
  if (!releasedId && !cardId) throw new Error('缺少卡片')
  const cloudOwned = useCloud && String(releasedId).indexOf('rel_') !== 0 && String(cardId).indexOf('card_') !== 0
  let res
  if (cloudOwned) {
    const cloudRes = await callCloud('recallReleased', { releasedId, cardId })
    if (!cloudRes || !cloudRes.card) throw new Error('没叫回来，请确认云函数已更新')
    res = await local.recallReleased(releasedId || cardId, { viaCloud: true })
    const paths = res.paths || {}
    const mirrored = await local.mirrorCloudCard(cloudRes.card, {
      cutoutPath: preferPath(paths.cutoutPath, cloudRes.card.cutoutPath),
      originalPath: preferPath(paths.originalPath, cloudRes.card.originalPath)
    })
    res = { ...res, card: (mirrored && mirrored.card) || cloudRes.card }
  } else {
    res = await local.recallReleased(releasedId || cardId)
  }
  if (res.user) cache.cacheUser(res.user)
  await refreshCardCache()
  return { ok: true, card: res.card || null }
}

/**
 * 删除我的全部数据（注销）。云端为准：云端没删干净就报错，本机先不动，可以再点一次接着删；
 * 云端删完再清本机的数据库、缓存和图片文件。
 */
async function deleteAccount() {
  if (useCloud) {
    const res = await callCloud('deleteAccount', { confirm: 'DELETE' })
    if (!res || !res.ok) throw new Error('没删成，请确认云函数已更新')
  }
  // 本机：存储全清（含隐私同意、缓存、待同步标记），用户目录下的图片删掉
  lastCloudRoom = null
  _lastSyncAt = 0
  Object.keys(_syncSkip).forEach((k) => delete _syncSkip[k])
  local.resetAll()
  try {
    wx.clearStorageSync()
  } catch (e) {
    console.warn('[api] clear storage fail', e)
  }
  try {
    const root = (wx.env && wx.env.USER_DATA_PATH) || ''
    const fs = wx.getFileSystemManager()
    if (root) {
      fs.readdir({
        dirPath: root,
        success: (r) => (r.files || []).forEach((name) => fs.unlink({ filePath: `${root}/${name}`, fail() {} })),
        fail() {}
      })
    }
  } catch (e) {
    /* 图片删不掉不影响结果 */
  }
  return { ok: true }
}

async function listMyReleased() {
  const localRes = await local.listMyReleased()
  if (!useCloud) return localRes
  try {
    const cloudRes = await callCloud('listMyReleased', {})
    const cloudList = (cloudRes && cloudRes.list) || []
    const map = {}
    const cloudKeys = {}
    cloudList.forEach((c) => {
      if (c) cloudKeys[c.cardId || c._id] = true
    })
    ;(localRes.list || []).forEach((r) => {
      if (!r) return
      const key = r.cardId || r._id
      // 云端送走过的记录云端已经没有了：在别的手机上叫回来了，本机不再显示
      if (String(r._id).indexOf('rel_') !== 0 && !cloudKeys[key]) return
      map[key] = r
    })
    cloudList.forEach((c) => {
      if (!c) return
      const key = c.cardId || c._id
      const hit = map[key]
      map[key] = {
        ...(hit || {}),
        ...c,
        cutoutPath: (hit && hit.cutoutPath) || c.cutoutFileId || c.cutoutPath || '',
        statusLabel: c.statusLabel || (hit && hit.statusLabel) || '',
        statusTone: c.statusTone || c.status || (hit && hit.statusTone) || 'wandering',
        // 能不能叫回来只听云端的
        canRecall: !!c.canRecall,
        recallUntil: c.recallUntil || 0
      }
    })
    const list = Object.keys(map)
      .map((k) => map[k])
      .sort((a, b) => (b.releasedAt || 0) - (a.releasedAt || 0))
    return { list }
  } catch (e) {
    console.warn('[api] listMyReleased cloud fail', e)
    return localRes
  }
}

/**
 * 邀请好友接待我的猫（只走云端）：串门记录本来就只在云端，没有本地副本可写；
 * 没开云开发时直接提示，不假装成功。
 */
async function createVisitInvite(cardId) {
  if (!useCloud) throw new Error('需要云开发才能邀请好友')
  if (!cardId || String(cardId).startsWith('card_')) throw new Error('这只猫还没同步到云端，稍后再试')
  return callCloud('createVisitInvite', { cardId })
}

async function acceptVisitInvite(inviteId) {
  if (!useCloud) throw new Error('需要云开发才能接待好友的猫')
  const res = await callCloud('acceptVisitInvite', { inviteId })
  lastCloudRoom = null
  return res
}

/**
 * 分享（只走云端）：分享是给别人看的只读快照，本地没有对应数据可写。
 * 卡还没同步到云端（card_ 开头）时返回 null，调用方退回普通分享。
 */
async function createShare({ kind = 'card', cardId, postcard } = {}) {
  if (!useCloud || !cardId || String(cardId).startsWith('card_')) return null
  return callCloud('createShare', { kind, cardId, postcard })
}

async function getSharedCard(shareId) {
  if (!useCloud) throw new Error('需要联网才能查看这只猫')
  return callCloud('getSharedCard', { shareId })
}

async function getShareQrCode(shareId) {
  if (!useCloud) return null
  let envVersion = 'release'
  try {
    envVersion = wx.getAccountInfoSync().miniProgram.envVersion || 'release'
  } catch (e) {
    /* 取不到就按正式版 */
  }
  return callCloud('getShareQrCode', { shareId, envVersion })
}

async function adoptVisitor({ visitId, geo, placeText, source } = {}) {
  const payload = { visitId, geo, placeText }
  const useCloudVisit = useCloud && source !== 'local'
  const res = useCloudVisit
    ? await callCloud('adoptVisitor', payload)
    : await local.adoptVisitor(payload)
  if (useCloudVisit && res.card) {
    lastCloudRoom = null
    try {
      await local.mirrorCloudCard(res.card)
    } catch (e) {
      console.warn('[api] mirror adopted card fail', e)
    }
  }
  await refreshCardCache()
  return res
}

/**
 * 给缺坐标的旧卡补定位，并把叠在同一模糊点上的多只猫散开。
 * 返回整理后的卡片（含规范化 geo），供足迹页直接使用，避免再被云端旧坐标盖掉。
 */
async function backfillMissingCardGeo(options = {}) {
  const { cards } = await listCards({})
  const real = (cards || [])
    .filter((c) => c && c._id && String(c._id).indexOf('debug_') !== 0)
    .map((c) => {
      const geo = normalizeGeo(c.geo)
      return { ...c, geo }
    })

  const missing = real.filter((c) => !c.geo)
  let updated = 0
  let needAuth = false

  // fillMissing:false：只散开叠点，不替缺地点的猫猜位置（足迹页打开时用）
  if (missing.length && options.fillMissing !== false) {
    // 足迹页可传入已拿到的定位，避免二次 getLocation 失败导致补不齐
    const hinted = options.baseLoc || null
    const loc =
      hinted &&
      Number.isFinite(Number(hinted.latitude)) &&
      Number.isFinite(Number(hinted.longitude))
        ? { latitude: Number(hinted.latitude), longitude: Number(hinted.longitude) }
        : await getCurrentPosition()
    const withGeoNow = real.filter((c) => c.geo)
    let base = null
    if (loc) {
      base = blurCoordinate(loc.latitude, loc.longitude)
    } else if (withGeoNow.length) {
      // 无定位时，围着已有足迹补，避免整页只剩 1 只
      base = blurCoordinate(withGeoNow[0].geo.lat, withGeoNow[0].geo.lng)
    } else {
      needAuth = true
    }

    if (base) {
      for (let i = 0; i < missing.length; i++) {
        const card = missing[i]
        const geo = spreadFootprints(base.lat, base.lng, i, missing.length)
        if (!geo) continue
        const placeText = (card.placeText || '').trim() || '相遇地点'
        try {
          await updateCard(card._id, { geo, placeText })
          card.geo = geo
          if (!card.placeText) card.placeText = placeText
          updated += 1
        } catch (e) {
          console.warn('[api] backfill geo fail', card._id, e)
        }
      }
    }
  }

  // 同一模糊街区叠点 → 强制散开
  const withGeo = real.filter((c) => c.geo)
  const groups = {}
  withGeo.forEach((c) => {
    const key = geoCellKey(c.geo.lat, c.geo.lng)
    if (!groups[key]) groups[key] = []
    groups[key].push(c)
  })

  const groupKeys = Object.keys(groups)
  for (let g = 0; g < groupKeys.length; g++) {
    const group = groups[groupKeys[g]]
    if (!group || group.length <= 1) continue

    let minLat = group[0].geo.lat
    let maxLat = group[0].geo.lat
    let minLng = group[0].geo.lng
    let maxLng = group[0].geo.lng
    group.forEach((c) => {
      minLat = Math.min(minLat, c.geo.lat)
      maxLat = Math.max(maxLat, c.geo.lat)
      minLng = Math.min(minLng, c.geo.lng)
      maxLng = Math.max(maxLng, c.geo.lng)
    })
    const span = Math.max(maxLat - minLat, maxLng - minLng)
    // 几乎重叠才散开；已拉开的保留真实相遇距离
    if (span >= 0.0012) continue

    const center = blurCoordinate(group[0].geo.lat, group[0].geo.lng)
    for (let i = 0; i < group.length; i++) {
      const card = group[i]
      const geo = spreadFootprints(center.lat, center.lng, i, group.length)
      if (!geo) continue
      if (
        Math.abs(geo.lat - card.geo.lat) < 1e-6 &&
        Math.abs(geo.lng - card.geo.lng) < 1e-6
      ) {
        continue
      }
      try {
        await updateCard(card._id, { geo })
        card.geo = geo
        updated += 1
      } catch (e) {
        console.warn('[api] respread geo fail', card._id, e)
      }
    }
  }

  const footprintCards = real.filter((c) => c.geo)
  return {
    updated,
    needAuth,
    cards: real,
    footprintCards,
    total: real.length,
    withGeoCount: footprintCards.length
  }
}

module.exports = {
  setCloudEnabled,
  syncPending,
  login,
  getProfile,
  updateProfile,
  addCardToRoom,
  removeCardFromRoom,
  setRoomMain,
  recognize,
  recognizeBreedOnly,
  detectPetBox,
  listCards,
  repairOrphanCards,
  getCard,
  createCard,
  updateCard,
  requestBreedChange,
  reviewBreedChange,
  listBreedReviews,
  reattachCardImage,
  restickerCard,
  releaseCard,
  deleteCard,
  listMyReleased,
  recallReleased,
  deleteAccount,
  adoptVisitor,
  createVisitInvite,
  acceptVisitInvite,
  createShare,
  getSharedCard,
  getShareQrCode,
  backfillMissingCardGeo,
  listMemories,
  createMemory,
  canEmbedCatPhoto,
  subscribeReminder,
  funnelStats,
  countAcquaintances,
  noteLocalEmbedAvailability,
  embedCatPhoto,
  deleteMemory,
  reportDuelResult,
  breedFilters,
  filtersFromCards,
  getRoomState,
  careCat,
  saveRoomFurniture,
  interactVisitor,
  dismissReport,
  dismissLeftTrace,
  listOutingLogs,
  listCatFriends,
  removeCatFriend,
  debugReturnHome,
  listVisitLogs,
  debugAdvanceOuting
}
