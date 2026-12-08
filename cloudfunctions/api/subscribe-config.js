/**
 * 订阅消息（一次性）：猫回家 / 有猫来串门时提醒用户回来看看。
 *
 * 配置步骤：
 * 1. 小程序后台 → 功能 → 订阅消息 → 公共模板库，选两个一次性模板，例如
 *    - 「它回来了」：搜「状态提醒」「活动进度提醒」这一类，需要 名称 + 内容 + 时间 三个字段
 *    - 「有猫来串门」：搜「访客提醒」「到访提醒」这一类，同样 名称 + 内容 + 时间
 * 2. 把模板 ID 填到云函数环境变量 SUBSCRIBE_TPL_CAT_HOME / SUBSCRIBE_TPL_VISITOR，
 *    并把同样的 ID 填到 miniprogram/constants/subscribe.js（小程序要用它弹授权）
 * 3. 打开模板详情看关键词（thing1、time3 这类），改下面 fields 里的字段名对上
 * 4. 体验版测试时把 SUBSCRIBE_STATE 设成 trial，开发版 developer，上线后删掉（默认 formal）
 */
function cut(text, max) {
  const s = String(text || '').trim()
  return s.length <= max ? s : s.slice(0, max - 1) + '…'
}

/** 订阅消息的 time 字段要「2026年12月8日 14:30」这种格式；云函数是 UTC，换成北京时间 */
function formatTime(at) {
  const d = new Date(at + 8 * 60 * 60 * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

function local() {
  return require('./recognize-config').loadLocalSecrets()
}

const KINDS = {
  /** 它回来了（同时带回明信片） */
  cat_home: {
    templateId: () => process.env.SUBSCRIBE_TPL_CAT_HOME || local().SUBSCRIBE_TPL_CAT_HOME || '',
    page: 'pages/room/room',
    fields: ({ catName, line, at }) => ({
      thing1: { value: cut(catName, 20) },
      thing2: { value: cut(line, 20) },
      time3: { value: formatTime(at) }
    })
  },
  /** 有猫来你的小屋串门 */
  visitor: {
    templateId: () => process.env.SUBSCRIBE_TPL_VISITOR || local().SUBSCRIBE_TPL_VISITOR || '',
    page: 'pages/room/room',
    fields: ({ catName, line, at }) => ({
      thing1: { value: cut(catName, 20) },
      thing2: { value: cut(line, 20) },
      time3: { value: formatTime(at) }
    })
  }
}

function miniprogramState() {
  const v = String(process.env.SUBSCRIBE_STATE || local().SUBSCRIBE_STATE || 'formal')
  return ['developer', 'trial', 'formal'].indexOf(v) >= 0 ? v : 'formal'
}

module.exports = { KINDS, miniprogramState, formatTime }
