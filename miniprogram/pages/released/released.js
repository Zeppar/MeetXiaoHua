const api = require('../../services/api')
const copy = require('../../constants/copy')
const { formatDateShort } = require('../../utils/format')
const { pickCardImage } = require('../../utils/card-media')
const pageLoad = require('../../utils/page-load')
const { track } = require('../../utils/track')

/** 还能叫回来多久：不到 1 小时按分钟说 */
function recallLeftText(until, now = Date.now()) {
  const left = Number(until) - now
  if (!(left > 0)) return ''
  const minutes = Math.ceil(left / 60000)
  return minutes >= 60 ? `还有 ${Math.floor(minutes / 60)} 小时出发` : `还有 ${minutes} 分钟出发`
}

function mapItem(r) {
  const media = {
    cutoutPath: r.cutoutPath || '',
    cutoutFileId: r.cutoutFileId || '',
    originalPath: r.originalPath || '',
    originalFileId: r.originalFileId || ''
  }
  const dateLabel = formatDateShort(r.releasedAt)
  const statusTone = r.statusTone || r.status || 'wandering'
  return {
    ...r,
    displayImage: pickCardImage(media),
    displayName: r.name || r.breed || '小猫',
    dateLabel,
    statusLabel: r.statusLabel || '流浪中',
    statusTone,
    adoptLabel: r.adoptedAt ? formatDateShort(r.adoptedAt) : '',
    // 准备出发（24 小时内）：显示还剩多久，可以叫回来
    recallLeft: r.canRecall ? recallLeftText(r.recallUntil) : '',
    // 以下仅用于展示：邮戳拆成「年 / 月.日」，状态章的颜色和一句话
    stampYear: dateLabel ? dateLabel.slice(0, 4) : '',
    stampDay: dateLabel ? dateLabel.slice(5) : '',
    sealClass: SEAL_CLASS[statusTone] || '',
    noteText: NOTE_TEXT[statusTone] || NOTE_TEXT.wandering
  }
}

const SEAL_CLASS = {
  leaving: 'seal-sky',
  adopted: 'seal-mint',
  visiting: 'seal-sky',
  wandering: ''
}

const NOTE_TEXT = {
  leaving: '它还在门口收拾行李。出发以后别人可能会收下它，就叫不回来了。',
  adopted: '它找到了一个新家，会被好好照顾的。',
  visiting: '它正在别人家的小屋里做客，过阵子再来看看。',
  wandering: '它在街上慢慢走着，也许下一站就是谁的窗台。'
}

Page({
  data: {
    list: [],
    empty: true,
    pageLoading: false,
    loadingText: copy.tips.pageLoading,
    ready: false
  },

  onUnload() {
    this.__mxhUnloaded = true
  },

  onShow() {
    this.load()
  },

  load() {
    return pageLoad.run(this, async () => {
      const { list } = await api.listMyReleased()
      const mapped = (list || []).map(mapItem)
      this.setData({
        list: mapped,
        empty: !mapped.length,
        ready: true
      })
    })
  },

  /** 24 小时内把它叫回来：原样放回图鉴 */
  async onRecall(e) {
    const id = e.currentTarget.dataset.id
    const item = (this.data.list || []).find((r) => r._id === id)
    if (!item || this._recalling) return
    this._recalling = true
    wx.showLoading({ title: '正在叫它回来…', mask: true })
    try {
      await api.recallReleased(item)
      track('release_recalled', { hoursLeft: Math.max(0, Math.round((item.recallUntil - Date.now()) / 3600000)) })
      wx.hideLoading()
      wx.showToast({ title: copy.tips.recallOk, icon: 'none' })
    } catch (err) {
      wx.hideLoading()
      const msg = err && err.code === 'BAD_ACTION' ? '云函数还没更新，暂时叫不回来' : (err && err.message) || '没叫回来，请重试'
      wx.showToast({ title: msg, icon: 'none' })
    }
    this._recalling = false
    this.load()
  }
})
