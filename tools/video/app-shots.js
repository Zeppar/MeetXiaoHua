const fs = require('fs')
// 用小程序的真实页面代码（wxml / wxss / js）加示例数据，渲染出视频里要用的 App 截图（HTML，由 make.js 交给 Chrome 截图）
// 想改猫的名字、毛色、遇见次数：往下找「后山的猫」那一段
const MP = require('path').resolve(__dirname, '../../miniprogram'); const OUT = require('path').resolve(__dirname, 'build/html')
require('fs').mkdirSync(OUT, { recursive: true })
global.wx = { arrayBufferToBase64: (b) => Buffer.from(new Uint8Array(b)).toString('base64'), getStorageSync: () => '' }
const cat = require(MP + '/utils/cat-avatar.js')
function parse(src) {
  src = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<wxs[\s\S]*?<\/wxs>/g, '')
  const root = { kids: [] }; const st = [root]; const re = /<(\/?)([\w-]+)((?:\s+[\w:@-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g; let m
  while ((m = re.exec(src))) {
    if (m[5] !== undefined) { if (m[5].trim()) st[st.length - 1].kids.push({ text: m[5].trim() }) }
    else if (m[1]) st.pop()
    else { const a = {}; (m[3].match(/[\w:@-]+(?:="[^"]*")?/g) || []).forEach((x) => { const i = x.indexOf('='); a[i < 0 ? x : x.slice(0, i)] = i < 0 ? '' : x.slice(i + 2, -1) }); const n = { tag: m[2], a, kids: [] }; st[st.length - 1].kids.push(n); if (!m[4]) st.push(n) }
  }
  return root.kids
}
const ev = (e, c) => { try { return new Function('c', `with(c){return (${e})}`)(new Proxy(c, { has: () => true, get: (t, k) => (k === Symbol.unscopables ? undefined : t[k]) })) } catch (x) { return '' } }
const tx = (s, c) => { const one = /^\{\{([\s\S]*)\}\}$/.exec(s); if (one && one[1].indexOf('}}') < 0) return ev(one[1], c); return String(s).replace(/\{\{([\s\S]*?)\}\}/g, (_, e) => { const v = ev(e, c); return v == null ? '' : v }) }
function draw(kids, c) {
  let h = ''; let taken = false
  kids.forEach((n) => {
    if (n.text !== undefined) { h += tx(n.text, c); return }
    if ('wx:for' in n.a) { const it = n.a['wx:for-item'] || 'item'; const r = { ...n, a: { ...n.a } }; delete r.a['wx:for'];(tx(n.a['wx:for'], c) || []).forEach((v, i) => { h += draw([r], { ...c, [it]: v, index: i }) }); return }
    if ('wx:if' in n.a) { taken = !!tx(n.a['wx:if'], c); if (!taken) return }
    else if ('wx:elif' in n.a) { if (taken) return; taken = !!tx(n.a['wx:elif'], c); if (!taken) return }
    else if ('wx:else' in n.a) { if (taken) return }
    if (n.tag === 'block') { h += draw(n.kids, c); return }
    if (n.tag === 'cat-loading') return
    if (COMPONENTS[n.tag]) {
      const def = COMPONENTS[n.tag]; const props = {}
      Object.keys(def.properties || {}).forEach((k) => { const p = def.properties[k]; props[k] = p && typeof p === 'object' && 'value' in p ? p.value : '' })
      Object.assign(props, def.data || {})
      Object.keys(n.a).forEach((k) => { if (/^(bind|catch|wx:|class$|style$|data-)/.test(k)) return; props[k.replace(/-(\w)/g, (_, c2) => c2.toUpperCase())] = n.a[k] === '' ? true : tx(n.a[k], c) })
      if (def.derive) Object.assign(props, def.derive(props))
      h += `<div class="${tx(n.a.class || '', c)} cmp-${n.tag}" style="${tx(n.a.style || '', c)}">${draw(parse(fs.readFileSync(MP + '/components/' + n.tag + '/' + n.tag + '.wxml', 'utf8')), props)}</div>`
      return
    }
    const cls = tx(n.a.class || '', c); const sty = tx(n.a.style || '', c)
    if (n.tag === 'image') { let s = tx(n.a.src, c) || ''; if (s[0] === '/') s = 'file:///' + MP + s; h += `<img class="${cls}" style="${sty}" src="${s}">` } else h += `<${n.tag} class="${cls}" style="${sty}">${draw(n.kids, c)}</${n.tag}>`
  })
  return h
}
const css = (f) => fs.readFileSync(MP + '/' + f, 'utf8').replace(/(-?[\d.]+)rpx/g, (_, n) => n / 2 + 'px').replace(/(^|[}\s,])page\s*\{/g, '$1body{').replace(/@import[^;]*;/g, '')
const html = (pg, data) => `<!doctype html><meta charset=utf-8><style>view,empty-state{display:block}text{display:inline}img{object-fit:contain;display:inline-block}button{border:0;display:flex;align-items:center;justify-content:center}body{margin:0;width:375px;box-sizing:border-box}*{--x:0}${css('app.wxss')}${css(pg + '.wxss')}${Object.keys(COMPONENTS).map((k) => css('components/' + k + '/' + k + '.wxss')).join('')} *{animation:none!important}</style><body>${draw(parse(fs.readFileSync(MP + '/' + pg + '.wxml', 'utf8')), data)}`


const path = require('path')
const COMPONENTS = {}
let captured = null
global.Component = (def) => { captured = def }
const realST = setTimeout
const sleep = (ms) => new Promise((r) => realST(r, ms))
const noop = () => {}
const store = { mxh_privacy_agreed: true }
const wxBase = {
  arrayBufferToBase64: (b) => Buffer.from(new Uint8Array(b)).toString('base64'),
  getStorageSync: (k) => (k in store ? store[k] : ''), setStorageSync: (k, v) => { store[k] = v }, removeStorageSync: noop,
  getSystemInfoSync: () => ({ platform: 'ios', statusBarHeight: 44, windowWidth: 375, windowHeight: 812, screenWidth: 375, pixelRatio: 2, safeArea: { bottom: 812, top: 44 } }),
  getWindowInfo: () => ({ statusBarHeight: 44, windowWidth: 375, windowHeight: 812, screenWidth: 375, pixelRatio: 2, safeArea: { bottom: 812, top: 44 } }),
  getDeviceInfo: () => ({ platform: 'ios' }), getAppBaseInfo: () => ({ SDKVersion: '3.0.0' }),
  getMenuButtonBoundingClientRect: () => ({ top: 48, bottom: 80, height: 32, left: 280, right: 367, width: 87 }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
  getSetting: (o) => { o && o.success && o.success({ authSetting: {} }); o && o.complete && o.complete(); return Promise.resolve({ authSetting: {} }) },
  env: { USER_DATA_PATH: 'wxfile://usr' }, cloud: { callFunction: async () => ({ result: {} }) },
  createSelectorQuery: () => { const q = { in: () => q, select: () => q, selectAll: () => q, boundingClientRect: () => q, fields: () => q, node: () => q, exec: (cb) => cb && cb([null]) }; return q },
  nextTick: (fn) => fn && fn()
}
global.wx = new Proxy(wxBase, { get: (t, k) => (k in t ? t[k] : noop) })
global.getApp = () => ({ globalData: { cloudReady: true, privacyAgreed: true, user: {} } })
global.getCurrentPages = () => []
;['card-thumb', 'empty-state', 'text-modal', 'outing-postcard'].forEach((name) => {
  captured = null
  try { require(path.join(MP, 'components', name, name + '.js')) } catch (e) { console.log('cmp fail', name, e.message) }
  COMPONENTS[name] = captured || {}
})
try {
  const fmt = require(path.join(MP, 'utils/outing-postcard.js'))
  COMPONENTS['outing-postcard'].derive = (p) => (p.postcard || {})
} catch (e) { /* ignore */ }

// ---------- 模拟数据 ----------
// cat 已在上面引入
const coats = [
  { body: '#f2a24f', belly: '#fff0d9', stripe: '#cf7427', pattern: 'tabby', head: 'chubby', pose: 'sit', tail: 'curl', eyes: 'open' },
  { body: '#3a3430', belly: '#fbf7f0', stripe: '#28231f', pattern: 'tuxedo', head: 'round', pose: 'loaf', tail: 'wrap', eyes: 'smile' },
  { body: '#fbf6ee', belly: '#ffffff', stripe: '#3a322c', patch: '#ec9a4c', pattern: 'calico', head: 'fluffy', pose: 'lie', tail: 'up', eyes: 'open' },
  { body: '#9a9a9a', belly: '#e8e8e8', stripe: '#6e6e6e', pattern: 'tabby', head: 'round', pose: 'sit', tail: 'curl', eyes: 'open' }
]
const now = Date.now(); const D = 86400e3
const names = ['小橘', '奶牛', '三花', '灰灰', '', '煤球', '年糕']
const cards = names.map((name, i) => ({
  _id: 'c' + i, name, breed: ['橘猫', '奶牛猫', '三花猫', '狸花猫', '中华田园猫', '黑猫', '白猫'][i], coat: coats[i % 4],
  cutoutPath: cat.avatarUri(coats[i % 4]), cutoutFileId: '', shotAt: now - i * 3 * D, createdAt: now - i * 3 * D,
  placeText: ['小区花坛', '便利店门口', '', '地铁站 C 口', '学校后门', '', '公园长椅'][i], geo: i % 2 ? { lat: 31.2 + i * 0.01, lng: 121.4 } : null,
  note: i === 0 ? '第一次见面就蹭了我的裤腿，尾巴翘得老高。' : '', intimacy: [62, 30, 12, 8, 8, 45, 20][i], memoryCount: [4, 1, 0, 0, 0, 2, 0][i],
  encounterCount: [5, 2, 1, 1, 1, 3, 1][i], lastSeenAt: now - i * D, mattingFailed: i === 4, memorial: i === 5, memorialAt: i === 5 ? now - 30 * D : 0, fromAlbum: i === 5,
  photoIdentities: [], recordStats: {}
}))
const user = { _openid: 'me', nickName: '猫友', displayCardId: 'c0', roomMateIds: ['c1', 'c2'], roomBackgroundId: 'default', roomStyle: 'cartoon',
  settings: { allowMyCatOut: true, allowVisitors: true, showDistance: true }, stats: { cardCount: 7, breedCount: 6, memoryCount: 7 }, outing: { status: 'idle' } }
const memories = [
  { _id: 'm1', cardId: 'c0', text: '今天它在晒太阳，眯着眼睛不理我。', createdAt: now - 20 * D, happenedAt: now - 20 * D },
  { _id: 'm2', cardId: 'c0', text: '', encounter: true, createdAt: now - 9 * D, happenedAt: now - 9 * D },
  { _id: 'm3', cardId: 'c0', text: '带了猫条，终于肯让我摸头了。', createdAt: now - 2 * D, happenedAt: now - 2 * D }]
const released = [
  { _id: 'r1', cardId: 'x1', name: '豆包', breed: '橘猫', cutoutPath: cat.avatarUri(coats[0]), releasedAt: now - 2 * 3600e3, status: 'leaving', statusTone: 'leaving', statusLabel: '准备出发', canRecall: true, recallUntil: now + 22 * 3600e3 },
  { _id: 'r2', cardId: 'x2', name: '芝麻', breed: '黑猫', cutoutPath: cat.avatarUri(coats[1]), releasedAt: now - 5 * D, status: 'visiting', statusTone: 'visiting', statusLabel: '正在别人家串门', visitCount: 3 },
  { _id: 'r3', cardId: 'x3', name: '', breed: '三花猫', cutoutPath: cat.avatarUri(coats[2]), releasedAt: now - 20 * D, status: 'adopted', statusTone: 'adopted', statusLabel: '卡片已被收下', adoptedAt: now - 3 * D }]
const friend = (i) => ({ cardId: 'f' + i, name: ['团子', '可乐', '花卷'][i], breed: '橘猫', image: cat.avatarUri(coats[(i + 1) % 4]), coat: coats[(i + 1) % 4], ownerName: '邻居' })
const outingLogs = [0, 1, 2].map((i) => ({ _id: 'o' + i, cardId: 'c0', catName: '小橘', outcome: ['met', 'alone', 'pet'][i], direction: i === 1 ? 'inbound' : 'outbound', startAt: now - (i + 1) * D, endAt: now - (i + 1) * D + 3 * 3600e3, createdAt: now - (i + 1) * D, friend: i === 0 ? friend(0) : null, distanceKm: 2.3, text: '它出门逛了一圈。', pet: i === 2 }))
const catFriends = [0, 1, 2].map((i) => ({ _id: 'cf' + i, myCardId: 'c0', friendCardId: 'f' + i, friend: friend(i), meetCount: 3 - i, firstMetAt: now - 30 * D, lastMetAt: now - i * 4 * D, moments: [] }))
const apiMock = {
  setCloudEnabled: noop,
  login: async () => ({ user, openid: 'me' }), getProfile: async () => ({ user }), updateProfile: async () => ({ user }),
  listCards: async (p) => ({ cards: OPTS.empty ? [] : cards }), getCard: async (id) => ({ card: cards.find((c) => c._id === id) || cards[0] }),
  listMemories: async () => ({ memories }), listMyReleased: async () => ({ list: OPTS.empty ? [] : released }),
  getRoomState: async () => ({ user, displayCard: cards[0], myCatStatus: 'home', outingPhase: 'home', outingCardId: '', visitor: null, leftTrace: null, unreadBadge: 0, unreadReport: null, care: {}, careBars: [], furniture: null }),
  listOutingLogs: async () => ({ logs: OPTS.empty ? [] : outingLogs }), listVisitLogs: async () => ({ logs: OPTS.empty ? [] : outingLogs }),
  listCatFriends: async () => ({ friends: OPTS.empty ? [] : catFriends }), breedFilters: async () => ({ filters: [] }),
  countAcquaintances: async () => ({ count: 2 }), funnelStats: async () => ({}), listBreedReviews: async () => ({ list: [] }),
  filtersFromCards: (list) => [], backfillMissingCardGeo: async () => ({ updated: 0 }), syncPending: async () => ({}),
  canEmbedCatPhoto: () => false, noteLocalEmbedAvailability: noop
}
const stub = (rel, exports) => { const p = require.resolve(path.join(MP, rel)); require.cache[p] = { id: p, filename: p, loaded: true, exports } }
stub('services/api.js', new Proxy(apiMock, { get: (t, k) => (k in t ? t[k] : async () => ({})) }))
stub('utils/track.js', { track: noop, setLaunch: noop, firstChannel: () => '', flush: noop })
let OPTS = {}


// ================= 介绍页截图 =================
// 拍照变贴纸那一镜用的真猫贴纸（项目里那张狸花猫图做的），换成小花的照片抠图后放到同一个位置即可
const STICKER = 'file:///' + path.resolve(__dirname, 'assets/sticker-xiaohua.png').replace(/\\/g, '/')
const TABBY = { body: '#a38a70', belly: '#efe4d4', stripe: '#5f4a3a', pattern: 'tabby', head: 'round', pose: 'sit', tail: 'curl', eyes: 'open' }
const ORANGE = coats[0]
const av = (c) => cat.avatarUri(c)
// 主角：小花（真猫贴纸 + 狸花分身）
Object.assign(cards[0], { name: '小花', breed: '狸花猫', coat: TABBY, cutoutPath: STICKER, placeText: '小区花坛', intimacy: 62, encounterCount: 5, memoryCount: 4, note: '第一次见面就蹭了我的裤腿，尾巴翘得老高。' })
Object.assign(cards[3], { name: '小橘', breed: '橘猫', coat: ORANGE, cutoutPath: av(ORANGE) })
Object.assign(cards[4], { name: '汤圆', breed: '白猫', coat: { body: '#fbf6ee', belly: '#ffffff', stripe: '#d8cfc2', pattern: 'solid', head: 'chubby', pose: 'loaf' }, mattingFailed: false })
cards[4].cutoutPath = av(cards[4].coat)
Object.assign(cards[5], { coat: { body: '#2e2a28', belly: '#3a3532', stripe: '#1f1c1a', pattern: 'solid-dark', head: 'round', pose: 'sit' } }); cards[5].cutoutPath = av(cards[5].coat)
released[0].cutoutPath = av(ORANGE)

const fmt = { km: (s) => ((/([0-9]+(\.[0-9]+)?)/.exec(s || '') || [])[1] || ''), clean: (s) => s || '' }
const tabCss = `.tabscope{${css('custom-tab-bar/index.wxss')}}`
const CHROME_CSS = `
html{height:812px;overflow:hidden}body{height:812px;overflow:hidden;position:relative;transform:translateZ(0)}
.sb{position:fixed;top:0;left:0;right:0;height:44px;z-index:5000;display:flex;align-items:center;justify-content:space-between;padding:0 28px 0 34px;font:600 15px -apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:#2b2622;pointer-events:none;box-sizing:border-box}
.sb i{display:inline-block;width:24px;height:11px;border:1.5px solid #2b2622;border-radius:3.5px;position:relative;opacity:.85}.sb i::before{content:'';position:absolute;inset:1.5px;right:5px;background:#2b2622;border-radius:1.5px}
.capsule{position:fixed;top:48px;right:7px;width:87px;height:32px;border-radius:16px;border:1px solid rgba(0,0,0,.1);background:rgba(255,255,255,.72);z-index:5000;display:flex;align-items:center;justify-content:space-evenly;box-sizing:border-box}
.capsule b{display:block;width:16px;height:4px;background:radial-gradient(circle,#2b2622 1.6px,transparent 1.9px) 0 0/5.3px 4px}.capsule s{display:block;width:1px;height:16px;background:rgba(0,0,0,.14)}.capsule u{display:block;width:14px;height:14px;border:2px solid #2b2622;border-radius:50%;box-sizing:border-box}
.nbar{position:fixed;top:0;left:0;right:0;height:88px;background:#FBF7F0;z-index:4000}.nbar .t{position:absolute;left:0;right:0;top:44px;line-height:44px;text-align:center;font:600 17px -apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:#2b2622}
.nbar .bk{position:absolute;left:18px;top:59px;width:10px;height:10px;border-left:2.4px solid #2b2622;border-bottom:2.4px solid #2b2622;transform:rotate(45deg)}
scroll-view{display:block}swiper,swiper-item{display:block}navigator{display:block}`
function frame(pg, inner, { nav, tab, extraCss = '', bodyStyle = '', scroll = 0 } = {}) {
  if (scroll) inner = `<div style="margin-top:-${scroll}px">${inner}</div>`
  const pageCss = pg ? css(pg + '.wxss') : ''
  return `<!doctype html><meta charset=utf-8><style>view,empty-state{display:block}text{display:inline}img{object-fit:contain;display:inline-block}button{border:0;display:flex;align-items:center;justify-content:center}body{margin:0;width:375px;box-sizing:border-box}*{--x:0}${css('app.wxss')}${pageCss}${Object.keys(COMPONENTS).map((k) => css('components/' + k + '/' + k + '.wxss')).join('')}${css('components/pet-scene/pet-scene.wxss')}${tabCss}${CHROME_CSS}${extraCss} *{animation:none!important}</style>
<body style="${nav ? 'padding-top:88px;' : ''}${bodyStyle}"><div class="sb"><span>9:41</span><i></i></div><div class="capsule"><b></b><s></s><u></u></div>${nav ? `<div class="nbar">${tab === undefined ? '<div class="bk"></div>' : ''}<div class="t">${nav}</div></div>` : ''}${inner}${tab !== undefined ? `<div class="tabscope">${draw(parse(fs.readFileSync(MP + '/custom-tab-bar/index.wxml', 'utf8')), { selected: tab, hidden: false })}</div>` : ''}</body>`
}
const wxml = (pg, data) => draw(parse(fs.readFileSync(MP + '/' + pg + '.wxml', 'utf8')), data)
const titleOf = (pg) => { try { return JSON.parse(fs.readFileSync(MP + '/' + pg + '.json', 'utf8')).navigationBarTitleText || '遇见小花猫' } catch (e) { return '遇见小花猫' } }
const save = (name, htmlText) => { fs.writeFileSync(OUT + '/' + name + '.html', htmlText); console.log('wrote', name) }

async function runPage(pg, { query = {}, empty = false, patch = null } = {}) {
  OPTS = { empty }
  let def = null
  global.Page = (p) => { def = p }
  delete require.cache[require.resolve(path.join(MP, pg + '.js'))]
  require(path.join(MP, pg + '.js'))
  const page = Object.create(def)
  page.data = JSON.parse(JSON.stringify(def.data || {}))
  page.setData = function (d, cb) { Object.keys(d).forEach((k) => { if (/[.\[]/.test(k)) { try { new Function('o', 'v', 'o.' + k + '=v')(this.data, d[k]) } catch (e) {} } else this.data[k] = d[k] }); cb && cb() }
  page.getTabBar = () => ({ setData: noop }); page.selectComponent = () => null; page.createSelectorQuery = wxBase.createSelectorQuery
  for (const h of ['onLoad', 'onShow', 'onReady']) { try { if (page[h]) await page[h](h === 'onLoad' ? query : undefined) } catch (e) { console.log(pg, h, e.message) } }
  await sleep(350)
  if (patch) Object.assign(page.data, typeof patch === 'function' ? patch(page.data) : patch)
  page.data.pageLoading = false
  return page.data
}

// —— 小屋数据（手工拼，和页面字段一致） ——
const { BACKGROUNDS } = require(MP + '/constants/backgrounds.js')
const care = require(MP + '/services/care-engine.js')
const { formatOutingPostcard } = require(MP + '/utils/outing-postcard.js')
const furniture = [{ id: 'f0', kind: 'window', placed: true, x: 22, y: 18, w: 30, h: 24, z: 1 }, { id: 'f1', kind: 'cushion', placed: true, x: 30, y: 78, w: 30, h: 16, z: 3 }, { id: 'f2', kind: 'bowl', placed: true, x: 74, y: 84, w: 16, h: 10, z: 3 }]
const roomBase = {
  ready: true, hasDisplay: true, displayBreed: '小花', displayCardId: 'c0', careCardId: 'c0', intimacyText: '信赖 62', intimacyValue: 62,
  statusBar: 44, navHeight: 32, navBarHeight: 88, navPad: 92, roomStyle: 'cartoon', backgrounds: BACKGROUNDS.map((b) => ({ ...b, unlocked: true })), furniture,
  catX: 50, catY: 62, displayImage: av(TABBY), currentBgId: 'default', sceneOutdoor: true, memoryCount: 4, fmt, ringActions: care.ACTION_LIST,
  roomMates: [{ id: 'c1', name: '奶牛', x: 22, y: 62, image: av(coats[1]) }, { id: 'c2', name: '三花', x: 76, y: 60, image: av(coats[2]) }],
  petScene: { show: false }, roomEvent: '它在猫窝里踩了半天奶。'
}
const roomHtml = (data) => frame('pages/room/room', wxml('pages/room/room', data), { tab: 2, bodyStyle: 'display:flex;flex-direction:column;' })
const postcardOut = formatOutingPostcard({ behaviorIndex: 7, outcome: 'friend', friend: { cardId: 'f9', name: '团子', breed: '橘猫', coat: ORANGE, encounters: 1 } }, { catImage: av(TABBY) })
const postcardIn = formatOutingPostcard({ behaviorIndex: 2, outcome: 'postcard', pet: true }, { catImage: av(coats[2]), inbound: true })

// —— 撸猫（组件是整屏的，直接按它的结构拼） ——
function petHtml(coat, st) {
  const u = cat.topViewUris(coat)
  return `<div class="ps"><div class="ps-top" style="padding-top:52px"><div class="ps-back">‹ 回小屋</div><div class="ps-title ellipsis">撸撸${st.name}</div><div class="ps-back ps-ghost">‹ 回小屋</div></div>
<div class="ps-meter"><span class="ps-meter-k">呼噜</span><div class="ps-track"><div class="ps-fill" style="width:${st.p}%"></div></div><img class="ps-meter-paw" src="file:///${MP}/assets/icons/paw-fill.svg"></div>
<div class="ps-stage"><div class="ps-cushion"><div class="ps-sun"></div></div><div class="ps-shadow"></div><img class="ps-cat" src="${u[st.mood]}">
<div class="ps-bubble hand">${st.bubble}</div>${st.hearts.map(([x, y, o]) => `<div class="ps-heart" style="left:${x}px;top:${y}px;opacity:${o}">♥</div>`).join('')}</div>
<div class="ps-hint hand">用手指顺着毛慢慢摸，找找它最喜欢哪里</div></div>`
}

// —— 足迹地图：原生地图渲染不了，底图用一张手绘示意 ——
const pin = (x, y, src, big) => `<g transform="translate(${x} ${y})"><ellipse cx="0" cy="${big ? 34 : 24}" rx="${big ? 16 : 11}" ry="4" fill="rgba(90,60,30,.18)"/><image href="${src}" x="${big ? -34 : -22}" y="${big ? -34 : -22}" width="${big ? 68 : 44}" height="${big ? 68 : 44}"/></g>`
const mapArt = () => {
  const m = (n) => 'file:///' + MP + '/assets/illus/map-cat-' + n + '.png'
  return `<svg style="position:absolute;inset:0;width:375px;height:812px" viewBox="0 0 375 812" xmlns="http://www.w3.org/2000/svg">
<rect width="375" height="812" fill="#f6efe2"/>
<path d="M-20 250 C80 230 120 330 210 318 C290 308 330 250 400 262 L400 330 C330 320 300 372 214 384 C120 396 70 300 -20 318 Z" fill="#cfe3f7"/>
<path d="M40 470 h120 a18 18 0 0 1 18 18 v96 a18 18 0 0 1 -18 18 h-120 a18 18 0 0 1 -18 -18 v-96 a18 18 0 0 1 18 -18z" fill="#dcefe2"/>
<path d="M230 120 h90 a14 14 0 0 1 14 14 v60 a14 14 0 0 1 -14 14 h-90 a14 14 0 0 1 -14 -14 v-60 a14 14 0 0 1 14 -14z" fill="#dcefe2"/>
<g stroke="#fffdf9" stroke-linecap="round" fill="none"><path d="M-10 430 H390" stroke-width="20"/><path d="M196 -10 V830" stroke-width="20"/><path d="M-10 640 C100 620 260 680 390 650" stroke-width="14"/><path d="M60 -10 C70 120 40 200 64 240" stroke-width="12"/><path d="M300 400 V830" stroke-width="12"/><path d="M-10 150 H196" stroke-width="10"/><path d="M196 560 H300" stroke-width="10"/><path d="M110 430 V640" stroke-width="8"/></g>
<g fill="#eadfcb"><rect x="222" y="452" width="62" height="44" rx="8"/><rect x="222" y="506" width="62" height="40" rx="8"/><rect x="316" y="452" width="50" height="70" rx="8"/><rect x="84" y="170" width="94" height="52" rx="8"/><rect x="10" y="170" width="40" height="52" rx="8"/><rect x="216" y="666" width="70" height="60" rx="8"/><rect x="316" y="580" width="50" height="50" rx="8"/><rect x="20" y="664" width="76" height="70" rx="8"/><rect x="120" y="668" width="60" height="50" rx="8"/><rect x="86" y="30" width="94" height="100" rx="8"/></g>
<g fill="#7cc6a4" opacity=".75"><circle cx="62" cy="500" r="12"/><circle cx="92" cy="560" r="14"/><circle cx="140" cy="512" r="10"/><circle cx="250" cy="150" r="12"/><circle cx="300" cy="176" r="10"/></g>
<g font-family="PingFang SC,Microsoft YaHei,sans-serif" font-size="11" fill="#a09382"><text x="58" y="540">街心公园</text><text x="246" y="286" fill="#7fa3cc">小河</text><text x="206" y="424" >梧桐路</text></g>
${pin(96, 520, m(1))}${pin(262, 168, m(2))}${pin(322, 610, m(3))}${pin(60, 210, m(1))}
<circle cx="214" cy="470" r="34" fill="rgba(240,138,75,.16)" stroke="#f08a4b" stroke-width="2" stroke-dasharray="5 4"/>
<g transform="translate(214 470)"><circle r="27" fill="#fffdf9" stroke="#2b2622" stroke-width="2.4"/><clipPath id="c"><circle r="23"/></clipPath><image href="${STICKER}" x="-30" y="-27" width="60" height="55" clip-path="url(#c)"/></g>
</svg>`
}


// ================= 后山的猫：视频用截图 =================
// 每只猫：名字、品种、毛色（body 身体 / belly 肚子 / stripe 花纹，pattern 花色，head 头型，pose 姿势，tail 尾巴，eyes 眼睛）
const HILL = {
  lao: { body: '#8f8172', belly: '#f3ede4', stripe: '#4f443a', pattern: 'tabby+white', head: 'round', pose: 'sit', tail: 'curl', eyes: 'open' },
  zhi: { body: '#fbf6ee', belly: '#ffffff', stripe: '#3a322c', patch: '#3a322c', pattern: 'calico', head: 'round', pose: 'loaf', tail: 'wrap', eyes: 'open' },
  hei: { body: '#2e2a28', belly: '#fbf7f0', stripe: '#1f1c1a', pattern: 'tuxedo', head: 'chubby', pose: 'sit', tail: 'up', eyes: 'smile' },
  bai: { body: '#fbf6ee', belly: '#ffffff', stripe: '#d8cfc2', pattern: 'solid', head: 'fluffy', pose: 'lie', tail: 'curl', eyes: 'smile' },
  hua: { ...TABBY, eyes: 'smile' },
  xxb: { body: '#fbf6ee', belly: '#ffffff', stripe: '#e2d9cc', pattern: 'solid', head: 'round', pose: 'sit', tail: 'up', eyes: 'open' },
  xxh: { body: '#2e2a28', belly: '#3a3532', stripe: '#1f1c1a', pattern: 'solid-dark', head: 'round', pose: 'sit', tail: 'curl', eyes: 'open' },
  riben: { body: '#2b2725', belly: '#fbf7f0', stripe: '#1f1c1a', pattern: 'tuxedo', head: 'chubby', pose: 'loaf', tail: 'wrap', eyes: 'open' }
}
// 大黄狗、老母鸡不是猫，卡通形象用手画的 SVG（和全家福里一样）
const svgUri = (f) => 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(__dirname, 'assets', f)).toString('base64')
const now2 = Date.now(); const DAY = 86400e3
const mk = (id, name, breed, coat, i, extra) => ({ _id: id, _openid: 'me', name, breed, coat, cutoutPath: av(coat), shotAt: now2 - (200 - i * 30) * DAY, createdAt: now2 - (200 - i * 30) * DAY,
  placeText: '后山', geo: null, note: '', intimacy: [70, 40, 45, 55, 60, 20, 20, 15, 12, 10][i], memoryCount: 0, encounterCount: [60, 30, 40, 45, 25, 8, 8, 12, 9, 15][i], lastSeenAt: now2 - i * DAY,
  mattingFailed: false, memorial: false, memorialAt: 0, fromAlbum: false, photoIdentities: [], recordStats: {}, ...extra })
cards.length = 0
cards.push(mk('c0', '大老猫', '狸花猫', HILL.lao, 0), mk('c1', '小痣', '中华田园猫', HILL.zhi, 1), mk('c2', '小黑', '奶牛猫', HILL.hei, 2),
  mk('c3', '小白', '白猫', HILL.bai, 3), mk('c4', '小花', '狸花猫', HILL.hua, 4, { memorial: true, memorialAt: now2 - 40 * DAY }),
  mk('c5', '小小白', '白猫', HILL.xxb, 5), mk('c6', '小小黑', '黑猫', HILL.xxh, 6), mk('c7', '日本猫', '奶牛猫', HILL.riben, 7),
  mk('c8', '大黄狗', '大黄狗', HILL.lao, 8, { cutoutPath: svgUri('dog.svg') }), mk('c9', '老母鸡', '老母鸡', HILL.lao, 9, { cutoutPath: svgUri('hen.svg') }))
Object.assign(user, { displayCardId: 'c0', roomMateIds: ['c3', 'c4'], stats: { cardCount: 10, breedCount: 7, memoryCount: 0 } })

const hideChrome = '.sb,.capsule{display:none!important}'
;(async () => {
  save('home', frame('pages/home/home', wxml('pages/home/home', await runPage('pages/home/home')), { tab: 0 }))
  const cam = await runPage('pages/camera/camera', { patch: { state: 'preview', stampDate: '06.18', result: { cutoutPath: STICKER, popSeq: 0, breed: '狸花猫', hint: '认出来了：这是一只狸花猫' } } })
  save('camera', frame('pages/camera/camera', wxml('pages/camera/camera', cam), { nav: titleOf('pages/camera/camera') }))
  const alb = await runPage('pages/album/album')
  save('album', frame('pages/album/album', wxml('pages/album/album', alb), { tab: 1 }))
  save('album-tall', frame('pages/album/album', wxml('pages/album/album', alb), { extraCss: 'html,body{height:auto!important;overflow:visible!important}' + hideChrome }))
  // 名字卡：只留分享页里那张卡片，黑底，之后裁边
  const share = (id, name, coat, n, days, breed) => frame('pages/share-card/share-card', wxml('pages/share-card/share-card', { ready: true, dateLabel: '', displayName: name,
    share: { isOwner: true, image: av(coat), encounterCount: n, knownDays: days, breed, kind: 'card' } }), { extraCss: hideChrome + '.from,.cta,.card-stamp{display:none!important}html,body{background:#000!important}body{padding:40px 0!important}' })
  save('name-lao', share('c0', '大老猫', HILL.lao, 60, 200, '狸花猫'))
  save('name-zhi', share('c1', '小痣', HILL.zhi, 30, 170, '中华田园猫'))
  save('name-hei', share('c2', '小黑', HILL.hei, 40, 170, '奶牛猫'))
  save('name-bai', share('c3', '小白', HILL.bai, 45, 170, '白猫'))
  // 小屋：0 → 3 只依次出现
  const mates = [{ id: 'c3', name: '小白', x: 22, y: 64, image: av(HILL.bai) }, { id: 'c4', name: '小花', x: 76, y: 60, image: av(HILL.hua) }]
  const room = (n) => roomHtml({ ...roomBase, displayBreed: '大老猫', displayCardId: 'c0', careCardId: 'c0', intimacyText: '亲近 70', intimacyValue: 70, displayImage: av(HILL.lao),
    roomMates: n >= 2 ? mates.slice(0, n - 1) : [], roomEvent: '', showRing: false, memoryCount: 0 }).replace('</style>', (n === 0 ? '.cat-main{visibility:hidden!important}' : '') + '.room-event{display:none}</style>')
  for (let n = 0; n <= 3; n++) save('room-' + n, room(n))
  // 出门回来的明信片：大老猫出去玩，认识了日本猫
  const pc = formatOutingPostcard({ behaviorIndex: 7, outcome: 'friend', friend: { cardId: 'f-jp', name: '日本猫', breed: '三花猫', coat: coats[2], encounters: 1 } }, { catImage: av(HILL.lao) })
  save('postcard', roomHtml({ ...roomBase, displayBreed: '大老猫', displayCardId: 'c0', careCardId: 'c0', intimacyText: '亲近 70', intimacyValue: 70, displayImage: av(HILL.lao),
    roomMates: mates, roomEvent: '', showRing: false, showReport: true, report: { title: pc.copy.title, distanceLine: '大老猫去了一趟「1.2 千米外的小屋」', postcard: pc } }))
  process.exit(0)
})()
