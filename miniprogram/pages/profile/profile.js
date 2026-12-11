const api = require('../../services/api')
const { encounterSummary } = require('../../utils/encounters')
const copy = require('../../constants/copy')
const nav = require('../../utils/navigate')

Page({
  data: {
    nickName: '猫友',
    avatarLetter: '猫',
    stats: {
      cardCount: 0,
      breedCount: 0,
      memoryCount: 0
    },
    encounterTotal: 0,
    pageLoading: false,
    loadingText: copy.tips.pageLoading
  },

  onUnload() {
    this.__mxhUnloaded = true
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 })
    }
    this.load()
  },

  async load() {
    const { user } = await api.getProfile()
    if (!user) return
    const nick = user.nickName || '猫友'
    this.setData({
      nickName: nick,
      avatarLetter: nick.slice(0, 1),
      stats: user.stats || { cardCount: 0, breedCount: 0, memoryCount: 0 }
    })
    try {
      const { cards } = await api.listCards({})
      this.setData({ encounterTotal: encounterSummary(cards || []).encounterTotal })
    } catch (e) {
      /* 读不到就保留上次的数 */
    }
  },


  onVisitLog() {
    nav.navigateTo(this, '/pages/visit-log/visit-log')
  },

  onReleased() {
    nav.navigateTo(this, '/pages/released/released')
  },

  onPrivacy() {
    nav.navigateTo(this, '/pages/privacy/privacy')
  },

  onAbout() {
    nav.navigateTo(this, '/pages/about/about')
  },

  /** 删除我的全部数据（注销）：先说清后果，再让用户亲手输入「删除」才执行 */
  onDeleteAccount() {
    if (this._deletingAll) return
    wx.showModal({
      title: copy.tips.deleteAllTitle,
      content: copy.tips.deleteAllBody,
      confirmText: '继续',
      confirmColor: '#c4403c',
      success: (first) => {
        if (!first.confirm) return
        wx.showModal({
          title: copy.tips.deleteAllConfirmTitle,
          editable: true,
          placeholderText: `输入「${copy.tips.deleteAllWord}」确认`,
          confirmText: '全部删除',
          confirmColor: '#c4403c',
          success: (second) => {
            if (!second.confirm) return
            if (String(second.content || '').trim() !== copy.tips.deleteAllWord) {
              wx.showToast({ title: `没有输入「${copy.tips.deleteAllWord}」，什么都没删`, icon: 'none' })
              return
            }
            this._runDeleteAccount()
          }
        })
      }
    })
  },

  async _runDeleteAccount() {
    this._deletingAll = true
    wx.showLoading({ title: '正在删除…', mask: true })
    try {
      await api.deleteAccount()
      wx.hideLoading()
      // 像新用户一样重新开始：全局状态清掉，重新登录，回首页
      const app = getApp()
      if (app && app.globalData) {
        app.globalData.user = null
        app.globalData.privacyAgreed = false
      }
      if (app && typeof app.bootstrap === 'function') app.bootstrap()
      wx.showToast({ title: copy.tips.deleteAllOk, icon: 'none' })
      setTimeout(() => wx.reLaunch({ url: '/pages/home/home' }), 600)
    } catch (err) {
      this._deletingAll = false
      wx.hideLoading()
      const msg = err && err.code === 'BAD_ACTION'
        ? '云函数还没更新，暂时删不了'
        : (err && err.message) || '没删成，请重试'
      wx.showToast({ title: msg, icon: 'none', duration: 2500 })
    }
  }
})
