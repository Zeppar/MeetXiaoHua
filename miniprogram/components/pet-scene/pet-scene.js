const catAvatar = require('../../utils/cat-avatar')
const petSession = require('../../utils/pet-session')

// 还没读出毛色的猫（比如只存了原图）：先用一只奶油色的
const FALLBACK_COAT = { body: '#f0dcc0', belly: '#fff8ec', stripe: '#c9a77c', pattern: 'solid' }
const PAINT_GAP = 90 // 进度条最多这么久刷一次，触摸事件很密，别每下都 setData
const HEART_GAP = 320
const PURR_GAP = 380
const HINT = '用手指顺着毛慢慢摸，找找它最喜欢哪里'

Component({
  options: { addGlobalClass: true },

  properties: {
    show: { type: Boolean, value: false },
    coat: { type: Object, value: null },
    name: { type: String, value: '' },
    /** 用来定这只猫的脾气：同一只猫每次喜欢 / 不让碰的地方都一样 */
    seed: { type: String, value: '' },
    /** 摸满之后页面算好的结果：{ text } */
    result: { type: Object, value: null },
    safeTop: { type: Number, value: 20 }
  },

  data: {
    uris: { idle: '', happy: '', grump: '' },
    mood: 'idle',
    touching: false,
    progress: 0,
    bubble: '',
    hearts: [],
    finished: false,
    hint: HINT
  },

  observers: {
    show(show) {
      if (show) this._start()
      else this._clearTimers()
    }
  },

  lifetimes: {
    detached() {
      this._clearTimers()
    }
  },

  methods: {
    noop() {},

    _start() {
      const coat = catAvatar.normalizeCoat(this.data.coat) || FALLBACK_COAT
      this._zones = catAvatar.topZones(coat)
      this._session = petSession.createSession(this.data.seed)
      this._rect = null
      this._last = null
      this._heartId = 0
      this._paintAt = 0
      this._heartAt = 0
      this._purrAt = 0
      this.setData({
        uris: catAvatar.topViewUris(coat),
        mood: 'idle',
        touching: false,
        progress: 0,
        bubble: '',
        hearts: [],
        finished: false
      })
      // 等场景排好版再量猫图的位置，触摸点要换算到画布坐标
      setTimeout(() => this._measure(), 60)
    },

    _measure() {
      this.createSelectorQuery()
        .select('.ps-cat')
        .boundingClientRect()
        .select('.ps-stage')
        .boundingClientRect()
        .exec((res) => {
          if (res && res[0] && res[0].width) {
            this._rect = res[0]
            this._stage = res[1] || res[0]
          }
        })
    },

    _clearTimers() {
      clearTimeout(this._moodTimer)
      clearTimeout(this._bubbleTimer)
    },

    _say(line, ms) {
      if (!line) return
      clearTimeout(this._bubbleTimer)
      this.setData({ bubble: line })
      this._bubbleTimer = setTimeout(() => this.setData({ bubble: '' }), ms || 1600)
    },

    _point(e) {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0])
      return t ? { x: t.clientX, y: t.clientY, at: Date.now() } : null
    },

    onTouchStart(e) {
      if (this.data.finished) return
      if (!this._rect) this._measure()
      this._last = this._point(e)
      clearTimeout(this._moodTimer)
      if (!this.data.touching) this.setData({ touching: true })
    },

    onTouchMove(e) {
      const p = this._point(e)
      const last = this._last
      const rect = this._rect
      if (!p || !last || !rect || this.data.finished || !this._session) {
        this._last = p
        return
      }
      this._last = p
      const view = catAvatar.TOP_VIEW
      const zone = catAvatar.topZoneAt(
        ((p.x - rect.left) / rect.width) * view.w,
        ((p.y - rect.top) / rect.height) * view.h,
        this._zones
      )
      const res = petSession.stroke(this._session, {
        zone,
        dist: Math.hypot(p.x - last.x, p.y - last.y) / rect.width,
        dt: p.at - last.at,
        now: p.at
      })
      if (res.reaction === 'done') return this._finish()
      if (res.reaction === 'grump') return this._grump(res)

      const patch = {}
      if (res.reaction && this.data.mood === 'idle') patch.mood = 'happy'
      if (res.reaction && p.at - this._paintAt >= PAINT_GAP) {
        this._paintAt = p.at
        patch.progress = Math.round(res.progress)
      }
      if (res.reaction && res.reaction !== 'fast' && p.at - this._heartAt >= HEART_GAP) {
        this._heartAt = p.at
        patch.hearts = this._withHeart(p)
      }
      if (Object.keys(patch).length) this.setData(patch)
      if (res.line) this._say(res.line)
      if (res.reaction && p.at - this._purrAt >= PURR_GAP) {
        this._purrAt = p.at
        wx.vibrateShort({ type: 'light', fail() {} })
      }
    },

    onTouchEnd() {
      this._last = null
      if (this.data.finished) return
      // 进度是节流着刷的，抬手时补齐最后一截
      this.setData({ touching: false, progress: Math.round((this._session && this._session.progress) || 0) })
      clearTimeout(this._moodTimer)
      this._moodTimer = setTimeout(() => {
        if (!this.data.finished && this.data.mood !== 'idle') this.setData({ mood: 'idle' })
      }, 700)
    },

    /** 多一颗爱心；只留最近几颗，飘完的动画结束后自己就看不见了 */
    _withHeart(p) {
      const stage = this._stage || this._rect
      const next = this.data.hearts.slice(-5)
      next.push({ id: ++this._heartId, x: Math.round(p.x - stage.left - 12), y: Math.round(p.y - stage.top - 36) })
      return next
    },

    _grump(res) {
      this.setData({ mood: 'grump', progress: Math.round(res.progress) })
      this._say(res.line, 1400)
      wx.vibrateShort({ type: 'heavy', fail() {} })
      clearTimeout(this._moodTimer)
      this._moodTimer = setTimeout(() => {
        if (!this.data.finished) this.setData({ mood: 'idle' })
      }, 1100)
    },

    _finish() {
      this._clearTimers()
      this._last = null
      this.setData({ finished: true, mood: 'happy', touching: false, progress: 100, bubble: '' })
      wx.vibrateShort({ type: 'medium', fail() {} })
      this.triggerEvent('complete', { seed: this.data.seed, grumps: this._session.grumps })
    },

    onAgain() {
      this.triggerEvent('again', {})
      this._start()
    },

    onClose() {
      this.triggerEvent('close', { finished: this.data.finished })
    }
  }
})
