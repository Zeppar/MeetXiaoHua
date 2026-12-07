const api = require('../../services/api')
const { findCatMatches } = require('../../services/cat-identity')
const copy = require('../../constants/copy')
const { UNKNOWN_LABEL, CAT_BREEDS } = require('../../constants/breeds')
const {
  blurCoordinate,
  isValidGeo,
  getCurrentPosition,
  getLocationAuthState,
  chooseMeetPlace,
  openLocationSetting
} = require('../../utils/geo-blur')
const nav = require('../../utils/navigate')
const { makeStickerWithCloudMatting } = require('../../services/cloud-matting')
const mattingMode = require('../../constants/matting-mode')
const { isDevBuild } = require('../../utils/env')
const onboarding = require('../../utils/onboarding')

// false：暂关闭云识别，只做抠图白边；改回 true 恢复识别
const RECOGNITION_ENABLED = true

function resolveMode() {
  return mattingMode.getMode ? mattingMode.getMode() : mattingMode.MODE || 'lite'
}

function timeoutForMode(mode) {
  if (mode === 'quality' || mode === 'rembg') return 180000
  if (mode === 'baidu' || mode === 'tencent' || mode === 'fast') return 50000
  // 极速含腾讯取框，给足云调用时间
  return 60000
}

function recognizingTextForMode(mode) {
  if (RECOGNITION_ENABLED) return copy.tips.recognizing
  const opt = mattingMode.getOption ? mattingMode.getOption(mode) : null
  return (opt && opt.recognizing) || '抠图中…'
}

function formatMs(ms) {
  const n = Math.max(0, Number(ms) || 0)
  if (n >= 1000) return `${(n / 1000).toFixed(1)}s`
  return `${Math.round(n)}ms`
}

/** 邮戳上的日期，如 11.20 */
function stampDateText(d = new Date()) {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${mm}.${dd}`
}

/** 把 timing 字符串数组解析成步骤列表 + 总耗时 */
function buildTimingView(timingLines, fallbackTotalMs) {
  const lines = Array.isArray(timingLines) ? timingLines : []
  const steps = []
  let totalMs = 0
  lines.forEach((raw) => {
    const s = String(raw || '').trim()
    if (!s) return
    const m = s.match(/^(.*?):\s*(\d+)\s*ms(.*)$/i)
    if (m) {
      const label = String(m[1] || '').trim()
      const ms = Number(m[2]) || 0
      const extra = String(m[3] || '').trim()
      if (/总耗时/.test(label)) {
        totalMs = ms
        return
      }
      steps.push({
        label,
        ms,
        text: `${label}  ${formatMs(ms)}${extra ? ' ' + extra : ''}`
      })
      return
    }
    steps.push({ label: s, ms: 0, text: s })
  })
  if (!totalMs && fallbackTotalMs != null) totalMs = Math.max(0, Number(fallbackTotalMs) || 0)
  return {
    steps,
    totalMs,
    totalText: totalMs ? `总耗时 ${formatMs(totalMs)}` : '',
    lines
  }
}

Page({
  data: {
    // 耗时明细已去掉（识别中每 200ms setData 会卡）；抠图类型切换仍仅开发版
    showTiming: false,
    showMattingPicker: isDevBuild(),
    state: 'ready', // ready | recognizing | preview | fail
    tempPath: '',
    result: null,
    failMessage: '',
    failCode: '',
    showCameraAuth: false,
    showLocationAuth: false,
    showNoteModal: false,
    showPlaceModal: false,
    checkingMatches: false,
    catMatches: [],
    note: '',
    placeText: '',
    geo: null,
    locating: false,
    locationHint: '',
    saving: false,
    shootHint: copy.tips.shootHint,
    mattingMode: resolveMode(),
    mattingOptions: mattingMode.OPTIONS || [],
    recognizingText: recognizingTextForMode(resolveMode()),
    unknownLabel: UNKNOWN_LABEL,
    unknownHint: copy.tips.unknownHint,
    mattingFailed: copy.tips.mattingFailed,
    retakeText: copy.buttons.retake,
    retakeAgainText: copy.buttons.retakeAgain,
    saveText: copy.buttons.saveAlbum,
    retryText: copy.buttons.retry,
    backHomeText: copy.buttons.backHome,
    cameraTitle: copy.modals.cameraTitle,
    cameraBody: copy.modals.cameraBody,
    notNowText: copy.buttons.notNow,
    goSettingsText: copy.buttons.goSettings,
    noteTitle: copy.modals.noteTitle,
    notePlaceholder: copy.modals.notePlaceholder,
    noteMax: copy.limits.note,
    placeTitle: copy.modals.placeTitle,
    placePlaceholder: copy.modals.placePlaceholder,
    placeOnlyYou: copy.tips.privacyOnlyYou,
    placeMax: copy.limits.place,
    useLocationText: copy.modals.useLocation,
    locationTitle: copy.modals.locationTitle,
    locationBody: copy.modals.locationBody,
    skipText: copy.buttons.skip,
    cancelText: '取消',
    saveBtnText: copy.buttons.save,
    doneText: copy.buttons.done,
    pageLoading: false,
    loadingText: copy.tips.pageLoading,
    timingElapsedText: '',
    timingSteps: [],
    timingTotalText: '',
    showBreedPicker: false,
    breedOptions: CAT_BREEDS.slice()
  },

  recognizeToken: 0,
  recognizeTimer: null,
  elapsedTimer: null,
  mattingStartedAt: 0,
  mattingCanvas: null,

  onLoad(query) {
    // 首页「从相册选一张」进来：直接打开相册
    this._autoAlbum = !!(query && query.source === 'album')
  },

  onReady() {
    this.initMattingCanvas()
    if (this._autoAlbum) {
      this._autoAlbum = false
      this.onUpload()
    }
    try {
      wx.createSelectorQuery().select('#identityCanvas').fields({ node: true }).exec((res) => {
        this.identityCanvas = res && res[0] && res[0].node
      })
    } catch (e) {
      // 查重仍可使用离屏画布或文件摘要。
    }
  },

  onShow() {
    const mode = resolveMode()
    this.setData({
      mattingMode: mode,
      mattingOptions: mattingMode.OPTIONS || [],
      recognizingText: recognizingTextForMode(mode)
    })
  },

  onUnload() {
    this.__mxhUnloaded = true
    this.recognizeToken += 1
    this.clearRecognizeTimer()
    this.clearElapsedTimer()
  },

  noop() {},

  onSelectMattingMode(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!id) return
    const mode = mattingMode.setMode ? mattingMode.setMode(id) : id
    this.setData({
      mattingMode: mode,
      recognizingText: recognizingTextForMode(mode)
    })
    wx.showToast({
      title: (mattingMode.getOption(mode) || {}).label || mode,
      icon: 'none',
      duration: 900
    })
  },

  initMattingCanvas() {
    try {
      const query = wx.createSelectorQuery()
      query
        .select('#mattingCanvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const canvas = res && res[0] && res[0].node
          if (canvas) this.mattingCanvas = canvas
        })
    } catch (e) {
      /* ignore */
    }
  },

  clearRecognizeTimer() {
    if (this.recognizeTimer) {
      clearTimeout(this.recognizeTimer)
      this.recognizeTimer = null
    }
  },

  clearElapsedTimer() {
    if (this.elapsedTimer) {
      clearInterval(this.elapsedTimer)
      this.elapsedTimer = null
    }
  },

  startElapsedTimer() {
    // 只记起点给超时用，不再每 200ms setData 刷「已用时」（开发者工具里会明显卡）
    this.clearElapsedTimer()
    this.mattingStartedAt = Date.now()
  },

  onShoot() {
    this._fromAlbum = false
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera'],
      camera: 'back',
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0]
        if (!file || !file.tempFilePath) return
        this.startRecognize(file.tempFilePath)
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || ''
        if (msg.indexOf('cancel') >= 0 || msg.indexOf('取消') >= 0) return
        wx.showModal({
          title: '无法使用相机',
          content: '当前环境可能没有相机，可以用「上传图片识别」继续。',
          confirmText: '去上传',
          cancelText: '取消',
          success: (r) => {
            if (r.confirm) this.onUpload()
          }
        })
      }
    })
  },

  onUpload() {
    // 相册里的老照片：建卡后可以补「第一次见面」的日期
    this._fromAlbum = true
    const handlePath = (path) => {
      if (!path) {
        wx.showToast({ title: '未选到图片', icon: 'none' })
        return
      }
      this.startRecognize(path)
    }

    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album'],
      success: (res) => {
        const file = res.tempFiles && res.tempFiles[0]
        handlePath(file && file.tempFilePath)
      },
      fail: () => {
        wx.chooseImage({
          count: 1,
          sizeType: ['compressed'],
          sourceType: ['album'],
          success: (res) => handlePath(res.tempFilePaths && res.tempFilePaths[0]),
          fail: () => wx.showToast({ title: '选图失败，请重试', icon: 'none' })
        })
      }
    })
  },

  onAuthCancel() {
    this.setData({ showCameraAuth: false, showLocationAuth: false })
  },

  onOpenSetting() {
    this.setData({ showCameraAuth: false, showLocationAuth: false })
    wx.openSetting({})
  },

  finishRecognize(token, patch) {
    if (token !== this.recognizeToken) return
    this.clearRecognizeTimer()
    this.clearElapsedTimer()
    // 先离开 recognizing，避免后续 setData 竞态仍停在转圈
    const next = Object.assign({ pageLoading: false }, patch || {})
    if (!next.state) next.state = 'preview'
    this.setData(next)
  },

  startRecognize(tempPath) {
    const token = ++this.recognizeToken
    this.clearRecognizeTimer()
    this.startElapsedTimer()

    this.setData({
      state: 'recognizing',
      tempPath,
      result: null,
      failMessage: '',
      failCode: '',
      timingSteps: [],
      timingTotalText: ''
    })

    const mode = resolveMode()
    this.recognizeTimer = setTimeout(() => {
      const elapsed = Date.now() - (this.mattingStartedAt || Date.now())
      this.finishRecognize(token, {
        state: 'fail',
        failCode: 'TIMEOUT',
        failMessage: RECOGNITION_ENABLED ? '识别超时，请重试' : '抠图超时，请重试',
        timingElapsedText: `已用时 ${(elapsed / 1000).toFixed(1)}s`,
        timingTotalText: `总耗时 ${formatMs(elapsed)}`,
        timingSteps: this.data.timingSteps || []
      })
    }, timeoutForMode(mode))

    const applyResult = (result) => {
      if (token !== this.recognizeToken) return
      const elapsed = Date.now() - (this.mattingStartedAt || Date.now())
      const timingView = buildTimingView(result && result.timing, elapsed)

      if (!result || !result.ok) {
        const code = (result && result.code) || 'MATTING_FAILED'
        let failMessage = (result && result.message) || '处理失败，请重试'
        if (code === 'NO_CAT') failMessage = copy.tips.noCat || '找不到猫咪'
        if (code === 'HEAD_ONLY') failMessage = (result && result.message) || copy.tips.headOnly
        if (code === 'TOO_FAR') failMessage = (result && result.message) || copy.tips.tooFar
        if (code === 'TIMEOUT') failMessage = RECOGNITION_ENABLED ? '识别超时，请重试' : '抠图超时，请重试'
        if (code === 'MATTING_FAILED' || code === 'REMBG_UNREACHABLE') {
          failMessage = (result && result.message) || '抠图失败，请换一张清晰全身照'
        }

        this.finishRecognize(token, {
          state: 'fail',
          failCode: code,
          failMessage,
          timingSteps: timingView.steps,
          timingTotalText: timingView.totalText || `总耗时 ${formatMs(elapsed)}`,
          timingElapsedText: `已用时 ${(elapsed / 1000).toFixed(1)}s`
        })
        return
      }

      // 贴纸先上屏；查重/精修延后到下一拍，避免 setData(preview) 被同步 canvas 堵死
      // （否则控制台已打完 rembg timing，界面仍停在「描白边」）
      const refining = !!(result.needsRefine && typeof result.refine === 'function')
      const quickCutout = result.cutoutPath || tempPath
      const originalPath = result.originalPath || tempPath
      const mattingFailed = !!result.mattingFailed
      this.finishRecognize(token, {
        state: 'preview',
        stampDate: stampDateText(),
        timingSteps: timingView.steps,
        timingTotalText: timingView.totalText || `总耗时 ${formatMs(elapsed)}`,
        timingElapsedText: `已用时 ${(elapsed / 1000).toFixed(1)}s`,
        result: {
          breed: result.breed || (RECOGNITION_ENABLED ? '中华田园猫' : '待识别'),
          confidence: result.confidence || 0,
          hint:
            result.hint ||
            (RECOGNITION_ENABLED
              ? `识别置信度 ${result.confidence || 0}%`
              : '暂未识别品种，仅抠图预览'),
          mattingFailed,
          cutoutPath: quickCutout,
          originalPath,
          provider: result.provider || '',
          refining,
          popSeq: 0,
          breedPending: !!result.breedPending,
          notCat: !!result.notCat,
          timing: timingView.lines,
          timingTotalText: timingView.totalText || `总耗时 ${formatMs(elapsed)}`
        }
      })
      setTimeout(() => {
        if (token !== this.recognizeToken) return
        try {
          if (refining) this.startRefine(token, result.refine, quickCutout)
          this._startCatMatch(token, quickCutout, { originalPath, mattingFailed })
        } catch (e) {
          console.warn('[camera] post-preview hooks', e)
        }
      }, 0)
    }

    setTimeout(() => {
      // 开识别：先 rembg 出预览（结束 loading），再百度识品种。
      // 禁止与 rembg 并行共用 mattingCanvas，否则抠图日志已出仍会卡在 recognizing。
      if (RECOGNITION_ENABLED) {
        const totalStart = Date.now()
        const timing = []

        makeStickerWithCloudMatting(tempPath, {
          canvas: this.mattingCanvas,
          forceRembgFull: true
        })
          .then((sticker) => {
            if (token !== this.recognizeToken) return
            const rembgMs = Date.now() - totalStart
            if (sticker && Array.isArray(sticker.timing)) timing.push(...sticker.timing)
            timing.push(`整图rembg: ${rembgMs}ms`)
            console.log('[camera] rembg done → preview', rembgMs, 'ms', sticker && sticker.ok)

            // 服务不可用 / 超时 / 今天次数用完：给失败页让用户重试；其他失败退回用原图做卡
            if (
              sticker &&
              !sticker.ok &&
              (sticker.code === 'REMBG_UNREACHABLE' || sticker.code === 'TIMEOUT' || sticker.code === 'DAILY_LIMIT')
            ) {
              applyResult({
                ok: false,
                code: sticker.code || 'MATTING_FAILED',
                message:
                  sticker.code === 'DAILY_LIMIT'
                    ? sticker.message || '今天抠图次数用完了，明天再来吧'
                    : this.data.showTiming
                      ? sticker.message || '本机 rembg 失败，请确认已启动 7001 服务'
                      : '抠图服务有点忙，请稍后再试',
                timing
              })
              return
            }

            const cutoutPath = (sticker && sticker.cutoutPath) || tempPath
            // 立刻结束转圈；品种稍后回填
            this._breedPending = true
            this._notCat = false
            applyResult({
              ok: true,
              breed: '识别中…',
              confidence: 0,
              mattingFailed: !sticker || !sticker.ok || cutoutPath === tempPath,
              cutoutPath,
              originalPath: tempPath,
              needsRefine: !!(sticker && sticker.needsRefine),
              refine: sticker && sticker.refine,
              provider: (sticker && sticker.provider) || 'rembg-local',
              hint: '贴纸已出，百度品种识别中…',
              timing: timing.concat([`总耗时(抠图): ${rembgMs}ms`]),
              breedPending: true,
              notCat: false
            })

            const breedStart = Date.now()
            // 云识别卡住时别让保存按钮一直灰：8s 后先放开，晚到结果仍可回填
            if (this._breedUnlockTimer) clearTimeout(this._breedUnlockTimer)
            this._breedUnlockTimer = setTimeout(() => {
              if (token !== this.recognizeToken) return
              if (!this._breedPending) return
              if (this.data.state !== 'preview' || !this.data.result) return
              this._breedPending = false
              this.setData({
                ...(this.data.result.breedManual ? {} : { 'result.breed': '待识别' }),
                'result.breedPending': false,
                'result.hint': '品种识别较慢，可先改名保存'
              })
            }, 8000)

            // 不用页面 canvas，避免和抠图抢同一块 2d 节点
            api
              .recognizeBreedOnly({ filePath: tempPath })
              .then((cloud) => {
                if (token !== this.recognizeToken) return
                if (this.data.state !== 'preview' || !this.data.result) return
                if (this._breedUnlockTimer) {
                  clearTimeout(this._breedUnlockTimer)
                  this._breedUnlockTimer = null
                }

                // 用户已手动选品种：晚到的识别结果只回填 recognizedBreed，不覆盖手选
                const manual = !!this.data.result.breedManual
                const petType = String((cloud && cloud.petType) || '')
                const code = String((cloud && cloud.code) || '')
                const breedMs = Date.now() - breedStart
                const steps = (this.data.timingSteps || []).slice()
                steps.push({ text: `百度品种识别: ${breedMs}ms` })

                // 硬拦截只针对「明确非猫」（如狗）。
                // 光 NO_CAT / 找不到猫咪 ≠ 一定是人：百度对不少真猫也会这样返回，
                // 以前一刀切导致「明显是猫却不能保存」。
                const labels = (cloud && cloud.labels) || []
                const humanLike = labels.some((l) => {
                  const n = String((l && (l.name || l.Name)) || '')
                  const c = Number((l && (l.confidence != null ? l.confidence : l.Confidence)) || 0)
                  return c >= 30 && /非动物|人物|人像|人脸|人体|行人|自拍/.test(n)
                })
                const notCat =
                  !!(petType && petType !== 'cat') ||
                  humanLike
                this._breedPending = false
                this._notCat = notCat

                const recognized = !!(cloud && cloud.ok)
                const breed = recognized
                  ? cloud.breed
                  : (cloud && cloud.breed) || '待识别'
                const confidence = recognized
                  ? cloud.confidence || 0
                  : Number(cloud && cloud.confidence) || 0
                const provider = (cloud && cloud.provider) || 'baidu'
                const topLabel =
                  labels[0] && (labels[0].name || labels[0].Name)
                    ? `${labels[0].name || labels[0].Name}`
                    : ''
                if (topLabel) steps.push({ text: `识别top: ${topLabel}` })
                this.setData({
                  timingSteps: steps,
                  ...(manual ? {} : { 'result.breed': notCat ? '待识别' : breed }),
                  'result.recognizedBreed': recognized ? breed : '',
                  'result.confidence': confidence,
                  'result.breedPending': false,
                  'result.notCat': notCat,
                  'result.hint': notCat
                    ? (cloud && cloud.message) || '未识别为猫，请换一张猫的照片'
                    : recognized
                      ? `百度识别 · 置信度 ${confidence}%`
                      : code === 'NO_CAT'
                        ? '未识别到品种，可点编辑改名后保存'
                        : '未识别到品种，可点编辑改名',
                  'result.provider': `${provider}+rembg`
                })
              })
              .catch((e) => {
                console.warn('[camera] breed only fail', e)
                if (token !== this.recognizeToken) return
                if (this.data.state !== 'preview' || !this.data.result) return
                if (this._breedUnlockTimer) {
                  clearTimeout(this._breedUnlockTimer)
                  this._breedUnlockTimer = null
                }
                // 接口失败：允许待识别保存，避免真猫因网络/密钥问题被误杀
                this._breedPending = false
                this._notCat = false
                this.setData({
                  ...(this.data.result.breedManual ? {} : { 'result.breed': '待识别' }),
                  'result.recognizedBreed': '',
                  'result.breedPending': false,
                  'result.notCat': false,
                  'result.hint': '品种识别失败，可点编辑改名后保存'
                })
              })
          })
          .catch((e) => {
            console.warn('[camera] rembg error', e)
            applyResult({
              ok: false,
              code: (e && e.code) || 'MATTING_FAILED',
              message: (e && e.message) || '处理失败，请重试',
              timing: [`总耗时: ${Date.now() - totalStart}ms`]
            })
          })
        return
      }

      const run = (async () => {
        // 贴纸模式：极速/精抠都先腾讯取框再裁（极速无框时粗抠会糊）
        const mode = resolveMode()
        const mattingOpts = { canvas: this.mattingCanvas }
        const timing = []
        const totalStart = Date.now()
        if (mode === 'quality' || mode === 'lite') {
          try {
            const tDetect = Date.now()
            const box = await api.detectPetBox({
              filePath: tempPath,
              canvas: this.mattingCanvas
            })
            timing.push(
              `0.检测框: ${Date.now() - tDetect}ms${box && box.location ? '' : '(无框)'}`
            )
            if (box && box.location) {
              mattingOpts.location = box.location
              mattingOpts.detectWidth = box.detectWidth
              mattingOpts.detectHeight = box.detectHeight
            }
          } catch (e) {
            console.warn('[camera] detectPetBox skip', e)
            timing.push('0.检测框: 失败')
          }
        }
        const sticker = await makeStickerWithCloudMatting(tempPath, mattingOpts)
        if (sticker && Array.isArray(sticker.timing)) timing.push(...sticker.timing)
        const hasTotal = timing.some((t) => /总耗时/.test(String(t)))
        if (!hasTotal) timing.push(`总耗时: ${Date.now() - totalStart}ms`)

        const modeNow = resolveMode()
        if (
          sticker &&
          !sticker.ok &&
          (modeNow === 'rembg' || modeNow === 'quality') &&
          (sticker.code === 'REMBG_UNREACHABLE' || sticker.code === 'TIMEOUT')
        ) {
          return {
            ok: false,
            code: sticker.code || 'MATTING_FAILED',
            message:
              sticker.message ||
              '本机 rembg 失败，请确认已启动 7000 与 7001 代理',
            timing
          }
        }
        if (sticker && sticker.ok && sticker.cutoutPath) {
          return {
            ok: true,
            breed: '待识别',
            confidence: 0,
            mattingFailed: sticker.cutoutPath === tempPath,
            cutoutPath: sticker.cutoutPath,
            originalPath: tempPath,
            needsRefine: !!sticker.needsRefine,
            refine: sticker.refine,
            provider: sticker.provider || 'matting',
            hint:
              sticker.hint ||
              (sticker.cutoutPath === tempPath ? '抠图未完成，已用原图预览' : ''),
            timing
          }
        }
        if (sticker && sticker.ok && sticker.cutoutPath === tempPath) {
          console.warn('[camera] cutout equals original, treat as fail', sticker)
        }
        console.warn('[camera] matting incomplete', sticker)
        return {
          ok: true,
          breed: '待识别',
          confidence: 0,
          mattingFailed: true,
          cutoutPath: (sticker && sticker.cutoutPath) || tempPath,
          originalPath: tempPath,
          provider: (sticker && sticker.provider) || 'matting',
          hint: (sticker && sticker.message) || '抠图未完成，已用原图预览',
          timing
        }
      })()

      Promise.resolve()
        .then(() => run)
        .then(applyResult)
        .catch((e) => {
          console.warn('[camera] process error', e)
          applyResult({
            ok: false,
            code: (e && e.code) || 'MATTING_FAILED',
            message: (e && e.message) || '处理失败，请重试',
            timing: [`总耗时: ${Date.now() - (this.mattingStartedAt || Date.now())}ms`]
          })
        })
    }, 50)
  },

  /**
   * 后台精修：不阻塞界面。完成后把预览换成精修贴纸；失败则退回快模型结果。
   * this._refinePromise 供保存时等待。
   */
  startRefine(token, refine, quickCutoutPath) {
    const started = Date.now()
    this._quickCutout = quickCutoutPath || ''
    this._refinePromise = Promise.resolve()
      .then(() => refine())
      .catch((e) => ({ ok: false, message: (e && e.message) || '精细抠图失败' }))
      .then((r) => {
        if (token !== this.recognizeToken || !this.data.result) return
        const steps = (this.data.timingSteps || []).slice()
        if (r && r.ok && r.cutoutPath) {
          steps.push({ text: `后台精修(${r.model || 'refine'}): ${Date.now() - started}ms` })
          this.setData({
            timingSteps: steps,
            'result.cutoutPath': r.cutoutPath,
            'result.mattingFailed': false,
            'result.refining': false,
            'result.popSeq': ((this.data.result && this.data.result.popSeq) || 0) + 1
          })
        } else {
          steps.push({ text: `后台精修失败: ${(r && r.message) || ''}` })
          this.setData({
            timingSteps: steps,
            'result.cutoutPath': quickCutoutPath || this.data.tempPath,
            'result.refining': false,
            'result.popSeq': ((this.data.result && this.data.result.popSeq) || 0) + 1,
            'result.hint': '精细抠图失败，已用快速结果'
          })
        }
      })
      .finally(() => {
        if (token === this.recognizeToken) this._refinePromise = null
      })
  },

  /** 保存前：精修还没完就等它（最多 30s，超时用当前预览） */
  async waitRefineIfNeeded() {
    if (!this._refinePromise || !(this.data.result && this.data.result.refining)) return
    wx.showLoading({ title: '精细抠图中…', mask: true })
    await Promise.race([this._refinePromise, new Promise((r) => setTimeout(r, 30000))])
    wx.hideLoading()
    if (this.data.result && this.data.result.refining) {
      // 超时仍未完成：用快模型结果保存，别把原图当贴纸存下
      this.setData({
        'result.refining': false,
        'result.cutoutPath': this._quickCutout || this.data.result.cutoutPath
      })
    }
  },

  onRetake() {
    if (this._saving) return
    this._refinePromise = null
    this._catMatch = null
    this._breedPending = false
    this._notCat = false
    if (this._breedUnlockTimer) {
      clearTimeout(this._breedUnlockTimer)
      this._breedUnlockTimer = null
    }
    this.recognizeToken += 1
    this.clearRecognizeTimer()
    this.clearElapsedTimer()
    this.setData({
      state: 'ready',
      tempPath: '',
      result: null,
      note: '',
      placeText: '',
      geo: null,
      showNoteModal: false,
      showPlaceModal: false,
      checkingMatches: false,
      catMatches: [],
      timingElapsedText: '',
      timingSteps: [],
      timingTotalText: ''
    })
  },

  onRetryRecognize() {
    if (!this.data.tempPath) {
      this.onRetake()
      return
    }
    this.startRecognize(this.data.tempPath)
  },

  onBackHome() {
    nav.switchTab(this, '/pages/home/home')
  },

  _startCatMatch(token, quickCutout, meta = {}) {
    if (this._catMatch && this._catMatch.token === token) return this._catMatch.promise
    // 不要读 this.data.result：finishRecognize 的 setData 可能还没落地，会空引用把预览卡住
    const r = this.data.result || {}
    const original = meta.originalPath || r.originalPath || this.data.tempPath
    const mattingFailed =
      meta.mattingFailed != null ? !!meta.mattingFailed : !!r.mattingFailed
    const cutout = quickCutout || r.cutoutPath || ''
    const promise = findCatMatches(
      {
        original,
        cutout: !mattingFailed && cutout && cutout !== original ? cutout : ''
      },
      {
        canvas: this.identityCanvas,
        page: this,
        isCurrent: () => token === this.recognizeToken
      }
    ).catch((err) => {
      console.warn('[camera] cat matching failed', err)
      return { identity: null, matches: [] }
    })
    this._catMatch = { token, promise, identity: null }
    return promise
  },

  async onSaveStart() {
    const { state, result, checkingMatches, catMatches, showNoteModal, showPlaceModal } = this.data
    if (state !== 'preview' || !result || this._saving || checkingMatches || catMatches.length || showNoteModal || showPlaceModal) return
    // 识别未完成 / 明确非猫：禁止入库（实例标记防 setData 竞态）
    if (this._breedPending || result.breedPending || result.breed === '识别中…') {
      wx.showToast({ title: '还在识别，稍等一下', icon: 'none' })
      return
    }
    if (this._notCat || result.notCat) {
      wx.showToast({ title: '未识别为猫，不能保存', icon: 'none' })
      return
    }
    const token = this.recognizeToken
    // 第一只猫：图鉴是空的，查重、备注、地点都跳过，点一下就收下
    if (await this._isFirstCat()) {
      if (token !== this.recognizeToken) return
      this._firstCat = true
      this.setData({ checkingMatches: true, firstSaving: true })
      await this._grabIdentityQuietly(token, 1500)
      if (token !== this.recognizeToken) return
      this.setData({ checkingMatches: false, firstSaving: false })
      this.persistCard()
      return
    }
    this.setData({ checkingMatches: true })
    const { identity, matches } = await this._startCatMatch(token)
    if (token !== this.recognizeToken) return
    this._catMatch.identity = identity
    const exact = matches.find((match) => match.exact)
    if (exact) {
      wx.redirectTo({
        url: '/pages/card-detail/card-detail?id=' + encodeURIComponent(exact.id),
        fail: () => {
          if (token !== this.recognizeToken) return
          this.setData({ checkingMatches: false })
          wx.showToast({ title: '猫卡打开失败，请重试', icon: 'none' })
        }
      })
      return
    }
    this.setData({ checkingMatches: false, catMatches: matches })
    if (!matches.length) this.onAddNewCat()
  },

  async _isFirstCat() {
    if (onboarding.cachedCardCount() > 0) return false
    try {
      const { cards } = await api.listCards({})
      return !(cards && cards.length)
    } catch (e) {
      return true
    }
  },

  /** 第一只猫不等查重，但照片特征后台算好了就顺手存上，方便以后认出「又是它」 */
  _grabIdentityQuietly(token, waitMs) {
    const pending = this._startCatMatch(token)
    if (!pending) return Promise.resolve()
    const done = pending.then(({ identity }) => {
      if (this._catMatch && this._catMatch.token === token) this._catMatch.identity = identity
    })
    return Promise.race([done, new Promise((resolve) => setTimeout(resolve, waitMs))])
  },

  onCloseCatMatches() {
    if (!this._saving) this.setData({ catMatches: [] })
  },

  onAddNewCat() {
    if (!this._saving) this.setData({ catMatches: [], showNoteModal: true, note: '' })
  },

  async onSaveCatMemory(e) {
    const cardId = e.currentTarget.dataset.id
    const r = this.data.result
    if (this._saving || !r || !this.data.catMatches.some((match) => match.id === cardId)) return
    this._saving = true
    this.setData({ saving: true })
    try {
      await api.createMemory({
        cardId,
        imagePath: r.originalPath || this.data.tempPath,
        photoIdentity: this._catMatch && this._catMatch.identity,
        // 拍照页确认「是它」= 真实再遇见一次
        encounter: true
      })
    } catch (err) {
      this._saving = false
      if (this.__mxhUnloaded) return
      this.setData({ saving: false })
      wx.showToast({ title: (err && err.message) || '保存失败，请重试', icon: 'none' })
      return
    }
    this._saving = false
    if (this.__mxhUnloaded) return
    this.setData({ saving: false, catMatches: [] })
    wx.showToast({ title: '又见到它了，亲密度大涨', icon: 'none' })
    nav.redirectTo(this, '/pages/card-detail/card-detail?id=' + encodeURIComponent(cardId))
  },

  onNoteInput(e) {
    this.setData({ note: e.detail.value })
  },

  onNoteSkip() {
    this.openPlaceStep(this.data.note || '')
  },

  onNoteSave(e) {
    this.openPlaceStep((e && e.detail && e.detail.value) || '')
  },

  openPlaceStep(note) {
    this.setData({
      showNoteModal: false,
      note: note || '',
      showPlaceModal: true,
      placeText: '',
      geo: null,
      locating: true,
      locationHint: copy.tips.locating,
      showLocationAuth: false
    })
    this.ensureGeo()
  },

  /**
   * 定位时机：
   * - silent（保存时）：只有用户之前同意过才静默取，没问过 / 拒绝过都不弹框
   * - 打开地点弹窗：没问过就申请（用户此刻知道要记地点）；拒绝过不再自动打扰
   * - explicit（用户点了「用我现在的位置」）：拒绝过就引导去设置
   */
  async ensureGeo({ silent = false, explicit = false } = {}) {
    const token = this.recognizeToken
    const state = await getLocationAuthState()
    if (token !== this.recognizeToken) return false
    if ((silent && state !== 'granted') || (state === 'denied' && !explicit)) {
      if (state === 'denied' && !silent) this.setData({ locating: false, locationHint: copy.tips.locationDenied })
      return false
    }
    if (state === 'denied') {
      const opened = await openLocationSetting()
      if (!opened || token !== this.recognizeToken) return false
    }
    this.setData({ locating: true, locationHint: copy.tips.locating })
    const loc = await getCurrentPosition()
    if (token !== this.recognizeToken) return false
    if (!loc) {
      this.setData({
        locating: false,
        geo: null,
        locationHint: copy.tips.locationRequired,
        showLocationAuth: false
      })
      return false
    }
    const geo = blurCoordinate(loc.latitude, loc.longitude)
    const customPlace = (this.data.placeText || '').trim()
    this.setData({
      geo,
      locating: false,
      locationHint: copy.tips.locationReady,
      // 没填地点就留空（输入框会显示占位提示），别把提示语当地名存下来
      placeText: customPlace === copy.tips.locationReady ? '' : customPlace,
      showLocationAuth: false
    })
    return true
  },

  onPlaceInput(e) {
    this.setData({ placeText: e.detail.value })
  },

  onPlaceCancel() {
    this.setData({ showPlaceModal: false, locating: false })
  },

  async onPlaceDone(e) {
    if (!this.data.showPlaceModal || this._saving) return
    const placeText = ((e && e.detail && e.detail.value) || this.data.placeText || '').trim()
    this.setData({ placeText })
    // 定位可选：拿不到也照样保存，之后在足迹页补
    this.persistCard()
  },

  /** 地点弹窗的「记下地点」：用当前位置，或在地图上自己选（选点不需要定位授权） */
  onUseLocation() {
    wx.showActionSheet({
      itemList: ['用我现在的位置', '在地图上选'],
      success: async (res) => {
        if (res.tapIndex === 0) {
          const ok = await this.ensureGeo({ explicit: true })
          if (ok) wx.showToast({ title: copy.tips.locationReady, icon: 'none' })
          return
        }
        const token = this.recognizeToken
        const picked = await chooseMeetPlace(this.data.geo)
        if (!picked || token !== this.recognizeToken) return
        const customPlace = (this.data.placeText || '').trim()
        this.setData({
          geo: blurCoordinate(picked.latitude, picked.longitude),
          locating: false,
          locationHint: copy.tips.placePicked,
          placeText: customPlace || picked.name.slice(0, 30)
        })
      }
    })
  },

  onEditBreed() {
    if (this.data.state !== 'preview' || !this.data.result) return
    this.setData({ showBreedPicker: true })
  },

  onBreedCancel() {
    this.setData({ showBreedPicker: false })
  },

  onPickBreed(e) {
    const breed = ((e && e.currentTarget && e.currentTarget.dataset.breed) || '').trim()
    if (!breed || !this.data.result) return
    // 手选品种只改展示名；若识别已判定非猫，仍不能靠选品种绕过保存
    this.setData({
      showBreedPicker: false,
      'result.breed': breed,
      'result.confidence': 100,
      'result.breedManual': true,
      'result.hint': this._notCat || this.data.result.notCat
        ? '未识别为猫，换一张猫的照片再保存'
        : '已手动选择品种'
    })
  },

  async persistCard() {
    // 同步锁：setData 是异步的，且下面要 await 定位，两次快速点击都会穿过 data.saving
    if (this._saving || this.data.saving || !this.data.result) return
    if (this._breedPending || this._notCat || this.data.result.notCat || this.data.result.breedPending) {
      wx.showToast({ title: '未识别为猫，不能保存', icon: 'none' })
      return
    }
    this._saving = true
    const token = this.recognizeToken
    // 定位可选：试一次，拿不到就不带坐标保存，足迹页「未标注地点」里可以再补
    if (!isValidGeo(this.data.geo)) await this.ensureGeo({ silent: true })
    if (token !== this.recognizeToken) {
      this._saving = false
      return
    }
    const savedWithoutGeo = !isValidGeo(this.data.geo)

    this.setData({ saving: true, showPlaceModal: false })
    await this.waitRefineIfNeeded()
    if (token !== this.recognizeToken) return
    wx.showLoading({ title: '保存中', mask: true })

    const r = this.data.result
    // 识别还没回来就保存：别把占位文案「识别中…」当品种永久存下来
    const breedPending = r.breed === '识别中…'
    try {
      const { card } = await api.createCard({
        breed: breedPending ? '待识别' : r.breed,
        recognizedBreed: breedPending ? '' : r.recognizedBreed,
        breedManual: !!r.breedManual,
        confidence: r.confidence,
        mattingFailed: r.mattingFailed,
        cutoutPath: r.cutoutPath,
        originalPath: r.originalPath,
        shotAt: Date.now(),
        note: this.data.note,
        placeText: this.data.placeText,
        geo: this.data.geo,
        photoIdentity: this._catMatch && this._catMatch.identity,
        fromAlbum: !!this._fromAlbum
      })
      wx.hideLoading()
      this.setData({ saving: false })
      if (savedWithoutGeo) wx.showToast({ title: copy.tips.savedWithoutGeo, icon: 'none' })
      const first = this._firstCat ? '&first=1' : ''
      this._firstCat = false
      nav.redirectTo(this, `/pages/card-detail/card-detail?id=${card._id}${first}`)
    } catch (err) {
      this._saving = false
      wx.hideLoading()
      this.setData({ saving: false })
      wx.showToast({ title: (err && err.message) || '保存失败，请重试', icon: 'none' })
    }
  }
})
