/**
 * 一次性订阅：用户点「它回来时提醒我」时弹微信授权，同意了就告诉云函数存一条待发提醒。
 * 必须在点击回调里同步调用（中间不能 await），否则微信会报「只能由用户点击触发」。
 */
const TEMPLATES = require('../constants/subscribe')
const api = require('../services/api')
const { track } = require('./track')

function configuredKinds(kinds) {
  return (kinds || []).filter((k) => TEMPLATES[k])
}

function canAsk(kinds) {
  return typeof wx.requestSubscribeMessage === 'function' && configuredKinds(kinds).length > 0
}

/** 返回 Promise<string[]>：用户同意了的 kind */
function askReminders(kinds) {
  const list = configuredKinds(kinds)
  if (!canAsk(list)) return Promise.resolve([])
  return new Promise((resolve) => {
    wx.requestSubscribeMessage({
      tmplIds: list.map((k) => TEMPLATES[k]),
      success: (res) => {
        const accepted = list.filter((k) => res[TEMPLATES[k]] === 'accept')
        list.forEach((k) => track('subscribe', { kind: k, accepted: accepted.indexOf(k) >= 0 }))
        if (!accepted.length) return resolve([])
        api.subscribeReminder(accepted).catch(() => null).then(() => resolve(accepted))
      },
      fail: () => resolve([])
    })
  })
}

module.exports = { askReminders, canAsk }
