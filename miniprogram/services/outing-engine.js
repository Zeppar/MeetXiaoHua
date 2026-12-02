/**
 * 出门状态机纯逻辑（本地与云函数共用同一套规则思想）
 * 状态：home → out → visiting → returned(home + unreadReport)
 */
const {
  DURATIONS,
  randBetween,
  pickBehavior,
  randomDistanceKm,
  formatDistanceLabel,
  COPY
} = require('../constants/outing')
const { pickCardImage } = require('../utils/card-media')
const { territoryOf } = require('../utils/encounters')
const { pickOutcome } = require('../utils/cat-friends')

function defaultSettings() {
  return {
    allowMyCatOut: true,
    allowVisitors: true,
    showDistance: true
  }
}

function defaultOuting() {
  return {
    status: 'idle', // idle | home | out | visiting
    cardId: '',
    homeSince: 0,
    homeDuration: 0,
    leftAt: 0,
    travelDuration: 0,
    visitArriveAt: 0,
    visitDuration: 0,
    visitId: '',
    hostKey: '',
    distanceKm: 0,
    behaviorIndex: -1,
    behaviorText: '',
    lastBehaviorIndex: -1,
    pet: false,
    fed: false,
    unreadReport: null,
    lastAutoReportDay: ''
  }
}

/**
 * 兜底：行程时间缺失或比现在还晚（旧数据、手机时间调过），按默认 4 小时算，免得猫一直回不来。
 * 开始时间多往前推 1 分钟，保证这次就能往下走。
 */
function repairAwayTimes(outing) {
  if (!isAway(outing)) return
  const [start, duration] = outing.status === 'out'
    ? ['leftAt', 'travelDuration']
    : ['visitArriveAt', 'visitDuration']
  const now = Date.now()
  if (!(outing[duration] > 0)) outing[duration] = 4 * 60 * 60 * 1000
  if (!(outing[start] > 0) || outing[start] > now + 60 * 1000) outing[start] = now - outing[duration] - 60 * 1000
}

function ensureUserOutingFields(user) {
  if (!user.settings) user.settings = defaultSettings()
  ;['allowMyCatOut', 'allowVisitors', 'showDistance'].forEach((k) => {
    if (user.settings[k] === undefined) user.settings[k] = true
  })
  if (!user.outing) user.outing = defaultOuting()
  repairAwayTimes(user.outing)
  if (!user.fedDate) user.fedDate = ''
  return user
}

function isAway(outing) {
  return !!outing && (outing.status === 'out' || outing.status === 'visiting')
}

function todayKey(now = Date.now()) {
  const d = new Date(now)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

function buildReport(outing, card, showDistance, log) {
  const distLabel = formatDistanceLabel(outing.distanceKm, showDistance)
  let interactLine = COPY.reportIdle
  if (outing.pet && outing.fed) interactLine = `${COPY.reportPet}${COPY.reportFed}`
  else if (outing.pet) interactLine = COPY.reportPet
  else if (outing.fed) interactLine = COPY.reportFed

  return {
    title: log.outcome === 'friend' ? '它带回了朋友的消息' : log.outcome === 'stroll' ? '它溜达回来啦' : COPY.reportTitle,
    outcome: log.outcome,
    distanceLine: card.name ? `${card.name}去了一趟「${distLabel}」` : COPY.reportDistance(card.breed || '小猫', distLabel),
    behaviorLine: outing.behaviorText || '',
    interactLine,
    territory: territoryOf(card),
    cardId: card._id || '',
    behaviorIndex: log.behaviorIndex,
    catImage: log.catImage,
    friend: log.friend,
    pet: log.pet,
    fed: log.fed,
    simulated: log.simulated,
    createdAt: log.returnedAt
  }
}

/**
 * 推进主人侧出门状态
 * @returns {{ changed: boolean, events: string[] }}
 */
function tickOwnerOuting(ctx) {
  const {
    user,
    now = Date.now(),
    getDisplayCard,
    getOutingCard,
    createVisitToHost,
    getVisit,
    onReturnHome
  } = ctx
  ensureUserOutingFields(user)
  const events = []
  let changed = false
  const settings = user.settings
  const outing = user.outing
  const displayCard = getDisplayCard()
  const active = isAway(outing)
  const tripCard = active ? getOutingCard(outing.cardId) : displayCard

  // 关闭出门只阻止新行程，已经出门的猫继续完成行程。
  if (!tripCard || (!active && !settings.allowMyCatOut)) {
    if (outing.status === 'out' || outing.status === 'visiting' || outing.status === 'home') {
      // 若正在外出，中止但不生成报告
      if (outing.status === 'out' || outing.status === 'visiting') {
        Object.assign(outing, {
          status: 'idle',
          cardId: '',
          visitId: '',
          hostKey: ''
        })
        changed = true
        events.push('abort_out')
      } else if (outing.status === 'home' && outing.cardId !== (displayCard && displayCard._id)) {
        outing.status = 'idle'
        outing.cardId = ''
        changed = true
      }
    }
    return { changed, events }
  }

  const cardId = tripCard._id

  // 展示位切换：重新开始在家计时
  if (outing.cardId && outing.cardId !== cardId && (outing.status === 'home' || outing.status === 'idle')) {
    outing.cardId = cardId
    outing.status = 'home'
    outing.homeSince = now
    outing.homeDuration = randBetween(DURATIONS.homeMin, DURATIONS.homeMax)
    changed = true
    events.push('reset_home_switch')
  }

  // 启动在家
  if (outing.status === 'idle' || !outing.cardId) {
    outing.status = 'home'
    outing.cardId = cardId
    outing.homeSince = now
    outing.homeDuration = randBetween(DURATIONS.homeMin, DURATIONS.homeMax)
    changed = true
    events.push('start_home')
  }

  // home → out
  // 纪念的猫不出门：安静待在小屋里
  if (outing.status === 'home' && tripCard.memorial && now - outing.homeSince >= outing.homeDuration) {
    outing.homeSince = now
    outing.homeDuration = 30 * 24 * 60 * 60 * 1000
    changed = true
  }
  if (outing.status === 'home' && !tripCard.memorial && now - outing.homeSince >= outing.homeDuration) {
    outing.status = 'out'
    // 用本该出门的时间，错过的阶段能一次补完
    outing.leftAt = Math.min(now, outing.homeSince + outing.homeDuration)
    outing.travelDuration = randBetween(DURATIONS.travelMin, DURATIONS.travelMax)
    outing.pet = false
    outing.fed = false
    outing.visitId = ''
    outing.hostKey = ''
    changed = true
    events.push('leave_home')
  }

  // out → visiting
  if (outing.status === 'out' && now - outing.leftAt >= outing.travelDuration) {
    const picked = pickBehavior(outing.lastBehaviorIndex)
    const arriveAt = Math.min(now, outing.leftAt + outing.travelDuration)
    outing.behaviorIndex = picked.index
    outing.behaviorText = picked.text
    outing.lastBehaviorIndex = picked.index
    outing.distanceKm = randomDistanceKm()
    outing.visitArriveAt = arriveAt
    outing.visitDuration = randBetween(DURATIONS.visitMin, DURATIONS.visitMax)
    outing.status = 'visiting'

    const visit = createVisitToHost({
      guestCard: tripCard,
      ownerOpenId: user._openid,
      behaviorText: outing.behaviorText,
      behaviorIndex: picked.index,
      distanceKm: outing.distanceKm,
      arriveAt,
      leaveAt: arriveAt + outing.visitDuration
    })
    outing.visitId = visit && visit._id
    outing.hostKey = visit && visit.hostKey
    changed = true
    events.push('arrive_visit')
  }

  // visiting → return home + report
  if (outing.status === 'visiting' && now - outing.visitArriveAt >= outing.visitDuration) {
    const visit = getVisit && getVisit(outing.visitId)
    const log = {
      cardId: outing.cardId,
      visitId: outing.visitId || '',
      distanceKm: outing.distanceKm,
      behaviorText: outing.behaviorText,
      behaviorIndex: Number.isInteger(outing.behaviorIndex) ? outing.behaviorIndex : -1,
      catImage: pickCardImage(tripCard),
      friend: (visit && visit.friend) || null,
      outcome: (visit && visit.outcome) || pickOutcome(visit && visit.friend),
      simulated: !!(visit && String(visit.hostOpenId || '').startsWith('mock_host_')),
      pet: !!outing.pet || !!(visit && visit.petByHost),
      fed: !!outing.fed || !!(visit && visit.fedByHost),
      returnedAt: Math.min(now, outing.visitArriveAt + outing.visitDuration),
      leftAt: outing.leftAt
    }
    outing.unreadReport = buildReport({ ...outing, pet: log.pet, fed: log.fed }, tripCard, settings.showDistance, log)
    if (onReturnHome) onReturnHome(log)
    outing.status = displayCard ? 'home' : 'idle'
    outing.cardId = displayCard ? displayCard._id : ''
    outing.homeSince = now
    outing.homeDuration = randBetween(DURATIONS.homeMin, DURATIONS.homeMax)
    outing.visitId = ''
    outing.hostKey = ''
    changed = true
    events.push('return_home')
  }

  return { changed, events }
}

function applyOwnerInteractionFromVisit(user, visit) {
  ensureUserOutingFields(user)
  if (!user.outing || user.outing.visitId !== visit._id) return
  if (visit.petByHost) user.outing.pet = true
  if (visit.fedByHost) user.outing.fed = true
}

function shouldAutoShowReport(user, now = Date.now()) {
  ensureUserOutingFields(user)
  if (!user.outing.unreadReport) return false
  const day = todayKey(now)
  if (user.outing.lastAutoReportDay === day) return false
  return true
}

function markReportShown(user, { auto = false } = {}) {
  ensureUserOutingFields(user)
  user.outing.unreadReport = null
  if (auto) user.outing.lastAutoReportDay = todayKey()
}

module.exports = {
  defaultSettings,
  defaultOuting,
  ensureUserOutingFields,
  isAway,
  todayKey,
  buildReport,
  tickOwnerOuting,
  applyOwnerInteractionFromVisit,
  shouldAutoShowReport,
  markReportShown,
  COPY,
  formatDistanceLabel
}
