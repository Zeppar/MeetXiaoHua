const api = require('../../services/api')
const pageLoad = require('../../utils/page-load')
const { cardDisplayName } = require('../../utils/format')

Page({
  data: { cards: [], friends: [], groups: [], ready: false, pageLoading: false, selected: null },
  cardId: '',
  onLoad(query) { this.cardId = query.id || '' },
  onUnload() { this.__mxhUnloaded = true },
  onShow() { this.load() },
  load() {
    return pageLoad.run(this, async () => {
      const [{ cards = [] }, { friends = [] }] = await Promise.all([api.listCards({}), api.listCatFriends({ cardId: this.cardId })])
      const ownCards = cards.filter((c) => !this.cardId || c._id === this.cardId)
      const groups = ownCards.map((card) => ({
        cardId: card._id,
        catName: cardDisplayName(card),
        friends: friends.filter((f) => f.myCardId === card._id)
          .sort((a, b) => Number(b.isClose) - Number(a.isClose) || b.intimacy - a.intimacy)
          .map((f) => ({ ...f, percent: Math.min(100, f.intimacy), nextHint: f.isClose ? '好朋咪' : `再相遇 ${Math.max(1, Math.ceil((30 - f.intimacy) / 12))} 次成为好朋咪` }))
      })).filter((g) => g.friends.length)
      this.setData({ cards: ownCards, friends, groups, ready: true })
    })
  },
  onOpenCircle(e) {
    const relation = this.data.friends.find((f) => f._id === e.currentTarget.dataset.id)
    if (!relation) return
    const friendCardId = relation.friendCardId
    const circle = this.data.friends.filter((f) => f.friendCardId === friendCardId)
      .sort((a, b) => b.intimacy - a.intimacy)
      .map((f) => ({ ...f, catName: (this.data.cards.find((c) => c._id === f.myCardId) && cardDisplayName(this.data.cards.find((c) => c._id === f.myCardId))) || '我的小猫' }))
    this.setData({ selected: { ...relation, circle } })
  },
  noop() {},
  onCloseCircle() { this.setData({ selected: null }) }
})
