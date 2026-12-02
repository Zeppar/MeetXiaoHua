// 与 cloudfunctions/api/cat-friends.js 保持一致。关系只记录猫的公开立绘，不带位置或主人资料。
const FRIEND_THRESHOLD = 30

function catSnapshot(card, simulated = false) {
  if (!card || !card._id) return null
  const image = card.mediaRisky ? '' : [card.cutoutFileId, card.cutoutPath]
    .find((path) => /^(cloud:\/\/|https:\/\/|\/assets\/)/.test(path || '')) || ''
  return {
    cardId: card._id,
    name: String(card.name || '').slice(0, 20),
    breed: String(card.breed || '小猫').slice(0, 20),
    image,
    kind: simulated ? 'illustration' : 'photo',
    simulated: !!simulated
  }
}

function encounter(previous, { openid, myCardId, friendOwnerOpenId, friend, visitId, now }) {
  if (previous && previous.lastVisitId === visitId) return previous
  const intimacy = Math.min(100, ((previous && previous.intimacy) || 0) + 12)
  return {
    _openid: openid, myCardId, friendOwnerOpenId,
    friendCardId: friend.cardId,
    friend: { ...friend },
    firstMetAt: (previous && previous.firstMetAt) || now,
    lastMetAt: now,
    encounters: ((previous && previous.encounters) || 0) + 1,
    intimacy,
    isClose: intimacy >= FRIEND_THRESHOLD,
    lastVisitId: visitId
  }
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
    isClose: row.intimacy >= FRIEND_THRESHOLD
  }
}

function pickOutcome(friend, random = Math.random()) {
  return friend ? 'friend' : random < 0.45 ? 'postcard' : 'stroll'
}

module.exports = { FRIEND_THRESHOLD, catSnapshot, encounter, publicRelation, pickOutcome }
