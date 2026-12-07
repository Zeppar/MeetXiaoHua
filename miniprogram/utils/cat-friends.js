// cloudfunctions/api/cat-friends.js 与 miniprogram/utils/cat-friends.js 保持一致。
// 关系只记录猫的公开立绘，不带位置或主人资料。
/** 每次相遇涨的亲密度；相遇 CLOSE_AT 次成为好朋咪，PHOTO_AT 次解锁合影 */
const MEET_INTIMACY = 12
const CLOSE_AT = 3
const PHOTO_AT = 6
const FRIEND_THRESHOLD = MEET_INTIMACY * (CLOSE_AT - 1) + 1

/** 故事角色：附近没有真实小屋可去时会遇见。形象由毛色画出来，不冒充真实用户的猫 */
const STORY_CATS = [
  { cardId: 'story_maituan', name: '麦团', breed: '橘猫', coat: { body: '#f2a24f', belly: '#fff0d9', stripe: '#cf7427', pattern: 'tabby', head: 'chubby', pose: 'loaf', tail: 'wrap', eyes: 'smile' } },
  { cardId: 'story_nuomi', name: '糯米', breed: '中华田园猫', coat: { body: '#faf5ec', belly: '#ffffff', stripe: '#d8cbb8', pattern: 'solid', head: 'fluffy', pose: 'sit', tail: 'curl', eyes: 'open' } },
  { cardId: 'story_zhi', name: '芝麻', breed: '狸花猫', coat: { body: '#9b8a76', belly: '#e9dfd0', stripe: '#4c4036', pattern: 'tabby', head: 'slim', pose: 'lie', tail: 'up', eyes: 'open' } }
].map((cat) => ({ ...cat, image: '', kind: 'illustration', simulated: true }))

function catSnapshot(card) {
  if (!card || !card._id) return null
  const image = card.mediaRisky ? '' : [card.cutoutFileId, card.cutoutPath]
    .find((path) => /^(cloud:\/\/|https:\/\/|\/assets\/)/.test(path || '')) || ''
  return {
    cardId: card._id,
    name: String(card.name || '').slice(0, 20),
    breed: String(card.breed || '小猫').slice(0, 20),
    image,
    coat: card.coat || null,
    kind: 'photo',
    simulated: false
  }
}

/** 没有真实小屋接待时：40% 会遇见故事猫，其中 65% 优先认识的那几只；hiddenIds 是用户移除过的 */
function pickStoryFriend(knownIds, hiddenIds = [], random = Math.random) {
  const pool = STORY_CATS.filter((cat) => hiddenIds.indexOf(cat.cardId) < 0)
  const known = pool.filter((cat) => knownIds.indexOf(cat.cardId) >= 0)
  if (!pool.length || random() >= 0.4) return null
  const from = known.length && random() < 0.65 ? known : pool
  return { ...from[Math.floor(random() * from.length)] }
}

/** moment：这次相遇的小事 { index: 行为序号, side: 'guest' 我的猫去做客 / 'host' 它来我家 } */
function encounter(previous, { openid, myCardId, friendOwnerOpenId, friend, visitId, now, moment }) {
  if (previous && previous.lastVisitId === visitId) return previous
  const intimacy = Math.min(100, ((previous && previous.intimacy) || 0) + MEET_INTIMACY)
  return {
    _openid: openid, myCardId, friendOwnerOpenId,
    friendCardId: friend.cardId,
    friend: { ...friend },
    firstMetAt: (previous && previous.firstMetAt) || now,
    lastMetAt: now,
    encounters: ((previous && previous.encounters) || 0) + 1,
    intimacy,
    isClose: intimacy >= FRIEND_THRESHOLD,
    lastMoment: moment && Number.isInteger(moment.index) ? moment : null,
    lastVisitId: visitId
  }
}

/** 相遇后带进明信片的朋友信息：文案要分清第一次见、又遇见、好朋咪 */
function metFriend(friend, relation) {
  return { ...friend, encounters: relation.encounters, intimacy: relation.intimacy, isClose: relation.isClose }
}

function publicRelation(row) {
  return {
    _id: row._id,
    myCardId: row.myCardId,
    friendCardId: row.friendCardId,
    friend: row.friend,
    firstMetAt: row.firstMetAt,
    lastMetAt: row.lastMetAt,
    encounters: row.encounters,
    intimacy: row.intimacy,
    isClose: row.intimacy >= FRIEND_THRESHOLD,
    lastMoment: row.lastMoment || null,
    /** 对方近况：'' 正常 / gone 已不在 / resting 不再出门 / paused 主人关了来访 */
    state: row.state || ''
  }
}

/** 爪印进度：先攒到好朋咪，再攒到合影 */
function friendProgress({ encounters = 0, state = '' }) {
  const goal = encounters < CLOSE_AT ? CLOSE_AT : PHOTO_AT
  const photoUnlocked = encounters >= PHOTO_AT
  let hint = `再相遇 ${goal - encounters} 次${goal === CLOSE_AT ? '成为好朋咪' : '解锁合影'}`
  if (photoUnlocked) hint = '合影已解锁'
  if (state === 'paused') hint = '它家暂时不接待客人'
  if (state === 'resting') hint = '它在家休息，不再串门啦'
  if (state === 'gone') hint = '它搬走了，故事留在这里'
  return { paws: Array.from({ length: goal }, (_, i) => i < encounters), photoUnlocked, hint }
}

function pickOutcome(friend, random = Math.random()) {
  return friend ? 'friend' : random < 0.45 ? 'postcard' : 'stroll'
}

module.exports = {
  CLOSE_AT, PHOTO_AT, FRIEND_THRESHOLD, STORY_CATS, catSnapshot, pickStoryFriend,
  encounter, metFriend, publicRelation, friendProgress, pickOutcome
}
