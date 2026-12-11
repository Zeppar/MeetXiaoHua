const api = require('../../services/api')
const copy = require('../../constants/copy')
const { formatDateTime, cardDisplayName } = require('../../utils/format')
const pageLoad = require('../../utils/page-load')
const { toPickerDate, fromPickerDate, recordedLater } = require('../../utils/memorial')

/** 拍照页确认「是它」存下的记忆 = 再遇见：按时间编号，建卡那次算第 1 次 */
function withEncounterLabels(memories) {
  const order = memories
    .filter((m) => m && m.encounter)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map((m) => m._id)
  return memories.map((m) => {
    const k = order.indexOf(m._id)
    return k >= 0 ? { ...m, encounterLabel: `第 ${k + 2} 次遇见` } : m
  })
}

Page({
  data: {
    card: null,
    displayImage: '',
    displayName: '',
    memories: [],
    showAdd: false,
    draft: '',
    draftImage: '',
    emptyMain: copy.empty.memoryMain,
    emptySub: copy.empty.memorySub,
    addFirst: copy.buttons.addFirstMemory,
    addText: copy.buttons.addMemory,
    max: copy.limits.memory,
    pickImageText: '加一张图（可选）',
    /** 这条记忆能不能选「发生在哪天」：图片来自相册，或这只猫是纪念的猫 */
    canPickDate: false,
    draftDate: '',
    today: '',
    pageLoading: false,
    loadingText: copy.tips.pageLoading,
    ready: false
  },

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
      if (!this.cardId) {
        this.setData({ ready: true })
        return
      }
      const [{ card }, { memories }] = await Promise.all([
        api.getCard(this.cardId),
        api.listMemories(this.cardId)
      ])
      // 按「发生时间」排：补记的老照片回到它真正所在的那段时间
      const list = withEncounterLabels(memories || [])
        .map((m) => ({ ...m, happenedAt: Number(m.happenedAt) || Number(m.createdAt) || 0 }))
        .sort((a, b) => b.happenedAt - a.happenedAt)
      this.setData({
        card,
        displayName: cardDisplayName(card),
        displayImage: (card && (card.cutoutPath || card.originalPath)) || '',
        memories: list.map((m) => ({
          ...m,
          imagePath: m.imageFileId || m.imagePath || '',
          timeLabel: formatDateTime(m.happenedAt),
          // 补记的：小字注明是哪天记下的
          recordedLabel: recordedLater(m.happenedAt, m.createdAt) ? `记录于 ${formatDateTime(m.createdAt)}` : ''
        })),
        ready: true
      })
    })
  },

  onAdd() {
    const today = toPickerDate(Date.now())
    const memorial = !!(this.data.card && this.data.card.memorial)
    this.setData({ showAdd: true, draft: '', draftImage: '', today, draftDate: today, canPickDate: memorial })
  },

  onCancelAdd() {
    this.setData({ showAdd: false, draft: '', draftImage: '', canPickDate: false })
  },

  onDateChange(e) {
    this.setData({ draftDate: e.detail.value })
  },

  onDraftInput(e) {
    this.setData({ draft: e.detail.value })
  },

  /** 分开「相册」和「现在拍」：相册里的老照片可以选当时的日期，现在拍的就是今天 */
  onPickImage() {
    wx.showActionSheet({
      itemList: ['从相册选一张', '现在拍一张'],
      success: (sheet) => {
        const fromAlbum = sheet.tapIndex === 0
        wx.chooseMedia({
          count: 1,
          mediaType: ['image'],
          sourceType: [fromAlbum ? 'album' : 'camera'],
          success: (res) => {
            const file = res.tempFiles && res.tempFiles[0]
            if (!file) return
            const memorial = !!(this.data.card && this.data.card.memorial)
            this.setData({
              draftImage: file.tempFilePath,
              canPickDate: fromAlbum || memorial,
              draftDate: fromAlbum || memorial ? this.data.draftDate : this.data.today
            })
            wx.showToast({ title: fromAlbum ? '已选择，可以选这张照片的日期' : '已拍好', icon: 'none' })
          }
        })
      }
    })
  },

  async onConfirmAdd(e) {
    const text = (e.detail.value || '').trim()
    if (!text) {
      wx.showToast({ title: '请写一点文字', icon: 'none' })
      return
    }
    const happenedAt = this.data.canPickDate ? fromPickerDate(this.data.draftDate) : 0
    this.setData({ showAdd: false })
    await api.createMemory({
      cardId: this.cardId,
      text,
      imagePath: this.data.draftImage,
      // 只有相册老照片 / 纪念的猫才带发生时间；其余由系统按记录时间算
      ...(happenedAt && happenedAt < Date.now() - 60 * 1000 ? { happenedAt } : {})
    })
    this.setData({ draft: '', draftImage: '', canPickDate: false })
    this.load()
  },

  onPreviewImg(e) {
    const src = e.currentTarget.dataset.src
    wx.previewImage({ urls: [src], current: src })
  },

  onLongDelete(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: copy.modals.deleteMemory,
      confirmColor: '#c4403c',
      success: async (res) => {
        if (!res.confirm) return
        await api.deleteMemory(id)
        this.load()
      }
    })
  }
})
