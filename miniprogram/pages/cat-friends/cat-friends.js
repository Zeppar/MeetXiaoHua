const api = require('../../services/api')
const pageLoad = require('../../utils/page-load')
const { cardDisplayName, formatDateShort } = require('../../utils/format')
const { pickCardImage } = require('../../utils/card-media')
const { friendProgress } = require('../../utils/cat-friends')
const { friendImage, friendFallback } = require('../../utils/friend-image')
const { MOMENTS } = require('../../utils/outing-postcard')

/** 举报原因：与云函数 REPORT_REASONS 一致 */
const REPORT_REASONS = ['图片不合适', '名字不合适', '其他问题']

/** 上次见面的小事：分清是我的猫去做客，还是它来我家 */
function momentText(moment, catName, friendName) {
  const story = moment && MOMENTS[moment.index]
  if (!story) return ''
  return moment.side === 'host' ? `${friendName}来家里做客。${story}` : `${catName}去做客。${story}`
}

function toView(relation, catName, catImage) {
  const friend = relation.friend || {}
  const name = friend.name || friend.breed || '小猫'
  return {
    ...relation,
    ...friendProgress(relation),
    name,
    breed: friend.breed || '',
    simulated: !!friend.simulated,
    image: friendImage(friend),
    fallback: friendFallback(friend),
    catName,
    catImage,
    firstLabel: formatDateShort(relation.firstMetAt),
    lastLabel: formatDateShort(relation.lastMetAt),
    moment: momentText(relation.lastMoment, catName, name)
  }
}

Page({
  data: { groups: [], ready: false, failed: false, pageLoading: false, selected: null, broken: {} },

  cardId: '',

  onLoad(query) {
    this.cardId = query.id || ''
  },

  onUnload() {
    this.__mxhUnloaded = true
  },

  onShow() {
    this.load()
  },

  load() {
    return pageLoad.run(this, async () => {
      try {
        // 从某只猫进来也取全部：详情里要列出家里还有谁认识这位朋友
        const [{ cards = [] }, { friends = [] }] = await Promise.all([api.listCards({}), api.listCatFriends({})])
        this._all = []
        const groups = cards.map((card) => {
          const catName = cardDisplayName(card)
          const list = friends
            .filter((f) => f.myCardId === card._id)
            .sort((a, b) => b.encounters - a.encounters || b.lastMetAt - a.lastMetAt)
            .map((f) => toView(f, catName, pickCardImage(card) || '/assets/art/cat-sit.svg'))
          this._all.push(...list)
          return { cardId: card._id, catName, friends: list }
        }).filter((g) => g.friends.length && (!this.cardId || g.cardId === this.cardId))
        this.setData({ groups, ready: true, failed: false, broken: {} })
      } catch (e) {
        console.warn('[cat-friends] load fail', e)
        // 已经有内容就留着，不用整页换成失败提示
        if (!this.data.groups.length) this.setData({ ready: true, failed: true })
      }
    })
  },

  onImageError(e) {
    this.setData({ [`broken.${e.currentTarget.dataset.id}`]: true })
  },

  onOpenFriend(e) {
    const relation = (this._all || []).find((f) => f._id === e.currentTarget.dataset.id)
    if (!relation) return
    const others = this._all.filter((f) => f.friendCardId === relation.friendCardId && f.myCardId !== relation.myCardId)
    this.setData({ selected: { ...relation, others } })
  },

  onCloseFriend() {
    this.setData({ selected: null })
  },

  noop() {},

  onRemove() {
    const target = this.data.selected
    if (!target) return
    wx.showModal({
      title: `移除「${target.name}」？`,
      content: `${target.catName}的猫友里不再显示它，以后也不会再安排它们相遇。`,
      confirmText: '移除',
      success: (res) => {
        if (res.confirm) this._remove(target, '')
      }
    })
  },

  onReport() {
    const target = this.data.selected
    if (!target) return
    wx.showActionSheet({
      alertText: '举报后会同时移除它',
      itemList: REPORT_REASONS,
      success: (res) => this._remove(target, REPORT_REASONS[res.tapIndex])
    })
  },

  async _remove(target, report) {
    try {
      await api.removeCatFriend({ myCardId: target.myCardId, friendCardId: target.friendCardId, report })
      this.setData({ selected: null })
      wx.showToast({ title: report ? '已移除，举报会提交给我们' : '已移除', icon: 'none' })
      this.load()
    } catch (e) {
      wx.showToast({ title: '没移除成功，再试一次', icon: 'none' })
    }
  }
})
