/**
 * 小屋分身（卡通模式）：按真猫照片「拼」一只小屋画风的猫。
 *
 * 部件分开拼接：头（5 种）× 身体姿势（3 种）× 尾巴（3 种）× 眼睛（2 种）× 花色（9 种），
 * 线条、配色规则和小屋插画（assets/art/cat-sit.svg）一致。
 * 选哪个部件全在本机按照片算，不调任何外部接口：
 *   - 颜色：贴纸像素聚类出主色 / 浅色 / 深色（和以前一样）
 *   - 花色：再看颜色「长在哪」——深色集中在脸上 → 重点色；橘 + 黑 + 白 → 三花；黑身白胸 → 奶牛
 *   - 姿势：贴纸轮廓的宽高比和饱满度 → 坐着 / 揣手 / 侧躺
 *   - 头型：先看品种（英短圆脸、暹罗尖脸、布偶长毛、折耳），认不出再按猫卡 id 固定挑一个
 *   - 尾巴、眼睛：按猫卡 id 固定挑，同一只猫每次都一样，不同猫各有不同
 * 旧猫卡只有颜色没有部件时，按颜色算一个固定组合，照样不重样。
 *
 * scripts/cat_avatar.py 是早期的离线预览脚本，只做单模板上色；规则以这里为准。
 * 图鉴、详情、记忆、分享里永远用真猫贴纸；只有小屋按用户选的模式显示。
 */

const INK = '#2b2622'
const PINK = '#f2a7b5'
const NOSE = '#e0607e'
const IRIS_BLUE = '#7fb2e5'
const HEX = /^#[0-9a-f]{6}$/
const PATTERNS = ['tabby', 'solid', 'solid-dark', 'tabby+white', 'solid+white', 'solid-dark+white', 'tuxedo', 'calico', 'point']
const HEADS = ['round', 'chubby', 'slim', 'fluffy', 'fold']
const POSES = ['sit', 'loaf', 'lie']
const TAILS = ['curl', 'up', 'wrap']
const EYES = ['smile', 'open']
/** 毛色数据版本：低于它的旧猫卡会在小屋里重新从照片算一次部件 */
const COAT_VERSION = 2

/** 小屋显示模式：cartoon 卡通分身（默认）/ photo 真猫贴纸 */
const ROOM_STYLES = ['cartoon', 'photo']
function normalizeRoomStyle(v) {
  return ROOM_STYLES.indexOf(v) >= 0 ? v : 'cartoon'
}

function pick(list, v) {
  return list.indexOf(v) >= 0 ? v : ''
}

function normalizeCoat(raw) {
  if (!raw || typeof raw !== 'object') return null
  const body = String(raw.body || '').toLowerCase()
  const belly = String(raw.belly || '').toLowerCase()
  const stripe = String(raw.stripe || '').toLowerCase()
  if (!HEX.test(body) || !HEX.test(belly) || !HEX.test(stripe)) return null
  const coat = { body, belly, stripe, pattern: PATTERNS.indexOf(raw.pattern) >= 0 ? raw.pattern : 'solid' }
  const patch = String(raw.patch || '').toLowerCase()
  if (HEX.test(patch)) coat.patch = patch
  const parts = { head: pick(HEADS, raw.head), pose: pick(POSES, raw.pose), tail: pick(TAILS, raw.tail), eyes: pick(EYES, raw.eyes) }
  Object.keys(parts).forEach((k) => { if (parts[k]) coat[k] = parts[k] })
  if (Number(raw.v) > 0) coat.v = Math.floor(Number(raw.v))
  if (raw.custom) coat.custom = 1
  return coat
}

/** 这只猫现在用的头 / 姿势 / 尾巴 / 眼睛（没存部件的旧毛色按颜色哈希补齐，和小屋里画出来的一致） */
function partsOf(coat) {
  const c = normalizeCoat(coat)
  return c ? resolveParts(c) : null
}

/** 重算毛色时，保留用户在「换个样子」里手选的头 / 姿势 / 尾巴 / 眼睛 */
function keepCustomParts(oldCoat, fresh) {
  const old = normalizeCoat(oldCoat)
  if (!fresh || !old || !old.custom) return fresh
  const out = Object.assign({}, fresh, { custom: 1 })
  ;['head', 'pose', 'tail', 'eyes'].forEach((k) => { if (old[k]) out[k] = old[k] })
  return out
}

/** 已按当前规则算过部件（不用再从照片重算） */
function isCoatCurrent(raw) {
  const c = normalizeCoat(raw)
  return !!(c && c.v >= COAT_VERSION)
}

function hashStr(s) {
  let h = 2166136261
  const str = String(s || '')
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 没存部件的旧毛色：按颜色固定挑一套，同色同样子 */
function resolveParts(c) {
  const h = hashStr(c.body + c.belly + c.stripe + c.pattern)
  return {
    head: c.head || ['round', 'round', 'chubby', 'slim', 'fluffy'][h % 5],
    pose: c.pose || ['sit', 'sit', 'loaf', 'lie'][(h >>> 5) % 4],
    tail: c.tail || TAILS[(h >>> 9) % 3],
    eyes: c.eyes || EYES[(h >>> 13) % 2]
  }
}

// ---------- 部件 ----------

const f = (n) => Number(n.toFixed(1))

/**
 * 身体姿势（viewBox 0 0 140 140，地面 y≈134）
 * head：头中心与缩放；calico：三花身上两块斑（橘、黑）的位置
 */
const BODIES = {
  sit: {
    body: 'M38 132 C34 98 48 76 70 76 C92 76 106 98 102 132 Z',
    belly: 'M54 132 C52 108 60 94 70 94 C80 94 88 108 86 132 Z',
    stripes: 'M43 96 l9 4 M41 108 l9 3 M97 96 l-9 4 M99 108 l-9 3',
    paws: [[56, 131, 9, 6], [84, 131, 9, 6]],
    head: [70, 58, 1],
    calico: [[52, 100, 9, 11], [91, 112, 8, 10]],
    tails: {
      curl: 'M96 122 C122 122 128 92 110 84',
      up: 'M98 118 C124 110 126 76 114 64',
      wrap: 'M100 126 C112 138 74 140 50 134'
    }
  },
  loaf: {
    body: 'M24 132 C20 102 42 86 72 86 C102 86 122 102 118 132 Z',
    belly: 'M46 132 C46 120 52 114 60 114 C68 114 74 120 74 132 Z',
    stripes: 'M86 92 l3 8 M98 96 l2 8 M108 104 l1 8',
    paws: [[50, 132, 7, 4], [68, 132, 7, 4]],
    head: [60, 74, 0.95],
    calico: [[94, 108, 14, 10], [100, 124, 9, 6]],
    tails: {
      curl: 'M114 128 C130 126 132 108 120 102',
      up: 'M116 118 C134 110 134 84 124 76',
      wrap: 'M116 130 C104 138 76 138 58 134'
    }
  },
  lie: {
    body: 'M34 134 C30 112 48 102 74 102 C104 102 130 108 130 124 C130 132 122 134 114 134 Z',
    belly: 'M54 134 C56 125 68 121 82 123 C96 125 104 130 104 134 Z',
    stripes: 'M86 104 l2 8 M100 106 l2 8 M114 110 l1 7',
    paws: [[24, 132, 9, 5], [38, 133, 9, 5]],
    head: [42, 90, 0.82],
    calico: [[96, 114, 12, 7], [118, 120, 7, 6]],
    tails: {
      curl: 'M126 126 C138 128 138 110 130 104',
      up: 'M126 118 C138 108 136 86 128 80',
      wrap: 'M124 132 C130 136 136 132 137 124'
    }
  }
}

/** 头型（以头中心为原点）：脸的半径、左耳 / 左耳内侧路径（右边镜像） */
const HEAD_SHAPES = {
  round: { rx: 32, ry: 27, ear: 'M-26 -8 L-30 -40 L-6 -22 Z', inner: 'M-24 -14 L-26 -32 L-13 -21 Z' },
  chubby: {
    rx: 35, ry: 28,
    ear: 'M-28 -6 Q-32 -36 -26 -36 Q-18 -34 -8 -23 Z',
    inner: 'M-25 -11 Q-28 -30 -25 -30 Q-20 -28 -13 -22 Z'
  },
  slim: { rx: 27, ry: 26, ear: 'M-20 -12 L-30 -50 L-3 -24 Z', inner: 'M-18 -17 L-26 -42 L-9 -24 Z' },
  fluffy: { rx: 33, ry: 28, ear: 'M-26 -8 L-30 -40 L-6 -22 Z', inner: 'M-24 -14 L-26 -32 L-13 -21 Z', tuft: true, ruff: true },
  fold: { rx: 33, ry: 28, ear: 'M-28 -12 Q-30 -32 -11 -26 Q-15 -17 -28 -12 Z', inner: '' }
}

/** 头后面一圈长毛：从两腮到下巴做一串毛茸茸的波浪 */
function ruffPath(r, n) {
  const a0 = -Math.PI * 0.12
  const a1 = Math.PI * 1.12
  const pt = (a, rr) => [Math.cos(a) * rr, Math.sin(a) * rr * 0.86]
  let d = `M${pt(a0, r).map(f).join(' ')}`
  for (let i = 1; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n
    const am = a - (a1 - a0) / n / 2
    const c = pt(am, r + 8)
    const p = pt(a, r)
    d += ` Q${f(c[0])} ${f(c[1])} ${f(p[0])} ${f(p[1])}`
  }
  return `${d} L0 0 Z`
}

function headSvg(c, parts, pal) {
  const s = HEAD_SHAPES[parts.head] || HEAD_SHAPES.round
  const { rx, ry } = s
  const out = []
  if (s.ruff) out.push(`<path d="${ruffPath(rx + 3, 12)}" fill="${pal.fur}"/>`)
  // 耳朵：右耳是左耳的镜像
  const earFill = [pal.earL, pal.earR]
  ;[1, -1].forEach((dir, i) => {
    const g = dir < 0 ? '<g transform="scale(-1 1)">' : '<g>'
    let e = `${g}<path d="${s.ear}" fill="${earFill[i]}"/>`
    if (s.inner) e += `<path d="${s.inner}" fill="${PINK}" stroke="none"/>`
    if (s.tuft) e += '<path d="M-29 -38 l-3 -6 M-27 -36 l1 -7" stroke-width="2"/>'
    out.push(e + '</g>')
  })
  out.push(`<ellipse cx="0" cy="0" rx="${rx}" ry="${ry}" fill="${pal.fur}"/>`)
  // 脸上的花色（都画在脸内，不用 clipPath，兼容老机型）
  if (c.pattern === 'calico') {
    out.push(`<ellipse cx="-14" cy="-11" rx="12" ry="9" fill="${pal.patch}" stroke="none"/>`)
    out.push(`<ellipse cx="17" cy="-13" rx="9" ry="7" fill="${pal.dark}" stroke="none"/>`)
  }
  if (c.pattern === 'point') out.push(`<ellipse cx="0" cy="7" rx="${f(rx * 0.55)}" ry="${f(ry * 0.6)}" fill="${pal.dark}" stroke="none"/>`)
  if (c.pattern === 'tuxedo') out.push(`<path d="M0 -${ry - 9} C-5 -6 -15 6 -15 ${ry - 9} L15 ${ry - 9} C15 6 5 -6 0 -${ry - 9} Z" fill="${pal.light}" stroke="none"/>`)
  if (pal.tabby) {
    out.push(`<path d="M0 -${ry - 1} v9 M-8 -${ry - 3} l2 7 M8 -${ry - 3} l-2 7" stroke="${pal.dark}" stroke-width="3"/>`)
    out.push(`<path d="M-${rx - 3} -2 l6 2 M${rx - 3} -2 l-6 2" stroke="${pal.dark}" stroke-width="2.6"/>`)
  }
  if (c.pattern !== 'point') out.push(`<ellipse cx="0" cy="10" rx="${f(rx * 0.56)}" ry="13" fill="${pal.light}" stroke="none"/>`)
  // 眼睛
  if (parts.eyes === 'open') {
    const iris = c.pattern === 'point' ? IRIS_BLUE : INK
    ;[-11, 11].forEach((x) => {
      out.push(`<ellipse cx="${x}" cy="-1" rx="3.6" ry="4.4" fill="${iris}" stroke="${INK}" stroke-width="1.6"/>`)
      if (iris !== INK) out.push(`<ellipse cx="${x}" cy="-1" rx="1.4" ry="2.8" fill="${INK}" stroke="none"/>`)
      out.push(`<circle cx="${x + 1.2}" cy="-2.6" r="1.2" fill="#ffffff" stroke="none"/>`)
    })
  } else if (parts.eyes === 'grump') {
    // 撸猫时摸到不让碰的地方：> < 眼（只在撸猫场景临时用，不会存进毛色）
    out.push('<path d="M-16 -4 l8 4 l-8 3 M16 -4 l-8 4 l8 3" stroke-width="2.6"/>')
  } else {
    out.push('<path d="M-15 0 q4 -5 8 0 M7 0 q4 -5 8 0"/>')
  }
  out.push(`<path d="M-3 7 h6 l-3 3.4 z" fill="${NOSE}" stroke-width="2.2"/>`)
  out.push('<path d="M0 10.4 q-3 4 -7 2 M0 10.4 q3 4 7 2" stroke-width="2.4"/>')
  const w = rx - 8
  out.push(`<path d="M-${w} 8 l-12 -2 M-${w} 13 l-12 2 M${w} 8 l12 -2 M${w} 13 l12 2" stroke-width="2"/>`)
  if (s.tuft) out.push(`<path d="M-${rx} 4 l-5 3 l5 3 M${rx} 4 l5 3 l-5 3" stroke-width="2"/>`)
  out.push(`<circle cx="-${f(rx * 0.56)}" cy="10" r="4.5" fill="${PINK}" stroke="none" opacity="0.8"/>`)
  out.push(`<circle cx="${f(rx * 0.56)}" cy="10" r="4.5" fill="${PINK}" stroke="none" opacity="0.8"/>`)
  return out.join('')
}

function tailSvg(d, color) {
  return `<path d="${d}" stroke="${INK}" stroke-width="12"/><path d="${d}" stroke="${color}" stroke-width="6"/>`
}

/** 各部位用什么颜色 */
function palette(c) {
  const p = c.pattern
  const point = p === 'point'
  const calico = p === 'calico'
  return {
    fur: c.body,
    light: c.belly,
    dark: c.stripe,
    patch: c.patch || c.stripe,
    tabby: p === 'tabby' || p === 'tabby+white',
    earL: point ? c.stripe : calico ? (c.patch || c.stripe) : c.body,
    earR: point || calico ? c.stripe : c.body,
    paw: point ? c.stripe : c.belly,
    tail: point ? c.stripe : calico ? (c.patch || c.stripe) : c.body
  }
}

function avatarSvg(coat) {
  const c = normalizeCoat(coat)
  if (!c) return ''
  const parts = resolveParts(c)
  const pal = palette(c)
  const b = BODIES[parts.pose] || BODIES.sit
  const tail = b.tails[parts.tail] || b.tails.curl
  const out = []
  if (parts.tail !== 'wrap') out.push(tailSvg(tail, pal.tail))
  out.push(`<path d="${b.body}" fill="${pal.fur}"/>`)
  if (c.pattern === 'calico') {
    out.push(`<ellipse cx="${b.calico[0][0]}" cy="${b.calico[0][1]}" rx="${b.calico[0][2]}" ry="${b.calico[0][3]}" fill="${pal.patch}" stroke="none"/>`)
    out.push(`<ellipse cx="${b.calico[1][0]}" cy="${b.calico[1][1]}" rx="${b.calico[1][2]}" ry="${b.calico[1][3]}" fill="${pal.dark}" stroke="none"/>`)
  }
  out.push(`<path d="${b.belly}" fill="${pal.light}" stroke="none"/>`)
  if (pal.tabby) out.push(`<path d="${b.stripes}" stroke="${pal.dark}" stroke-width="3"/>`)
  if (parts.tail === 'wrap') out.push(tailSvg(tail, pal.tail))
  b.paws.forEach(([x, y, rx, ry]) => out.push(`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${pal.paw}"/>`))
  const [hx, hy, hs] = b.head
  out.push(`<g transform="translate(${hx} ${hy}) scale(${hs})">${headSvg(c, parts, pal)}</g>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 140" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${out.join('')}</svg>`
}

// ---------- 撸猫：俯视趴姿 ----------

/** 俯视图画布（头朝上趴着，抬头看你） */
const TOP_VIEW = { w: 200, h: 280 }
const TOP_BODY = 'M100 88 C142 88 157 132 155 178 C153 224 131 248 100 248 C69 248 47 224 45 178 C43 132 58 88 100 88 Z'
const TOP_TAILS = {
  curl: 'M100 240 C100 272 152 276 160 246',
  up: 'M100 240 C96 256 106 262 100 274',
  wrap: 'M104 242 C150 262 176 226 160 190'
}
/**
 * 能摸到的部位（画布坐标的椭圆 [cx, cy, rx, ry]）。
 * 先命中的算数，所以爪子、尾巴排在身体前面。跟上面的画法对着改。
 */
const TOP_ZONES = [
  { id: 'paws', shapes: [[56, 98, 17, 20], [144, 98, 17, 20], [50, 224, 18, 22], [150, 224, 18, 22]] },
  { id: 'tail', shapes: [] }, // 跟着尾巴样子走，见 TOP_TAIL_ZONES
  { id: 'head', shapes: [[100, 62, 48, 50]] },
  { id: 'back', shapes: [[100, 150, 56, 48]] },
  { id: 'rump', shapes: [[100, 218, 50, 32]] }
]
const TOP_TAIL_ZONES = {
  curl: [[100, 262, 16, 16], [136, 264, 28, 16]],
  up: [[100, 262, 15, 20]],
  wrap: [[112, 252, 18, 14], [158, 226, 20, 38]]
}

/** 这只猫的可摸部位（尾巴区域按它的尾巴样子取） */
function topZones(coat) {
  const c = normalizeCoat(coat)
  const tail = (c && resolveParts(c).tail) || 'curl'
  return TOP_ZONES.map((z) => (z.id === 'tail' ? { id: 'tail', shapes: TOP_TAIL_ZONES[tail] || TOP_TAIL_ZONES.curl } : z))
}

/** 画布坐标落在哪个部位；摸空了返回 ''。zones 用 topZones(coat) 的结果 */
function topZoneAt(x, y, zones) {
  const list = zones || topZones(null)
  for (let i = 0; i < list.length; i++) {
    const z = list[i]
    for (let j = 0; j < z.shapes.length; j++) {
      const [cx, cy, rx, ry] = z.shapes[j]
      const dx = (x - cx) / rx
      const dy = (y - cy) / ry
      if (dx * dx + dy * dy <= 1) return z.id
    }
  }
  return ''
}

/** mood：idle 睁眼 / happy 眯眼 / grump 不乐意 */
function topViewSvg(coat, mood) {
  const c = normalizeCoat(coat)
  if (!c) return ''
  const parts = { ...resolveParts(c), eyes: mood === 'happy' ? 'smile' : mood === 'grump' ? 'grump' : 'open' }
  const pal = palette(c)
  const white = c.pattern.indexOf('+white') > 0 || c.pattern === 'tuxedo'
  const tail = TOP_TAILS[parts.tail] || TOP_TAILS.curl
  const out = []
  out.push(`<path d="${tail}" stroke="${INK}" stroke-width="18"/><path d="${tail}" stroke="${pal.tail}" stroke-width="11.5"/>`)
  // 后腿从身体两侧摊出来一点
  ;[[50, 224, 26], [150, 224, -26]].forEach(([x, y, r]) => {
    out.push(`<ellipse cx="${x}" cy="${y}" rx="14" ry="19" transform="rotate(${r} ${x} ${y})" fill="${pal.fur}"/>`)
    out.push(`<ellipse cx="${x + (r > 0 ? -3 : 3)}" cy="${y + 9}" rx="8" ry="6.5" transform="rotate(${r} ${x} ${y})" fill="${pal.paw}" stroke-width="2.4"/>`)
  })
  out.push(`<path d="${TOP_BODY}" fill="${pal.fur}"/>`)
  if (c.pattern === 'calico') {
    out.push(`<ellipse cx="78" cy="146" rx="20" ry="17" fill="${pal.patch}" stroke="none"/>`)
    out.push(`<ellipse cx="124" cy="190" rx="17" ry="22" fill="${pal.dark}" stroke="none"/>`)
    out.push(`<ellipse cx="84" cy="222" rx="14" ry="10" fill="${pal.patch}" stroke="none"/>`)
  }
  if (pal.tabby) {
    out.push(`<path d="M74 134 q26 -12 52 0 M64 162 q36 -14 72 0 M64 192 q36 -13 72 0 M76 220 q24 -9 48 0" stroke="${pal.dark}" stroke-width="5"/>`)
  }
  if (c.pattern === 'point') out.push(`<ellipse cx="100" cy="226" rx="24" ry="14" fill="${pal.dark}" stroke="none" opacity="0.55"/>`)
  // 带白的猫：肩上一圈白围脖（大半压在头下面）
  if (white) out.push(`<ellipse cx="100" cy="108" rx="34" ry="17" fill="${pal.light}" stroke="none"/>`)
  // 前爪从脸两边伸出来
  ;[[56, 98, -18], [144, 98, 18]].forEach(([x, y, r]) => {
    out.push(`<ellipse cx="${x}" cy="${y}" rx="12" ry="16" transform="rotate(${r} ${x} ${y})" fill="${pal.paw}"/>`)
    out.push(`<path d="M${x - 4} ${y - 12} v5 M${x + 4} ${y - 12} v5" stroke-width="2" transform="rotate(${r} ${x} ${y})"/>`)
  })
  out.push(`<g transform="translate(100 66) scale(1.22)">${headSvg(c, parts, pal)}</g>`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TOP_VIEW.w} ${TOP_VIEW.h}" fill="none" stroke="${INK}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${out.join('')}</svg>`
}

function svgUri(svg) {
  if (!svg) return ''
  if (_uriCache[svg]) return _uriCache[svg]
  const bytes = new Uint8Array(svg.length)
  for (let i = 0; i < svg.length; i++) bytes[i] = svg.charCodeAt(i) & 0xff
  const uri = 'data:image/svg+xml;base64,' + wx.arrayBufferToBase64(bytes.buffer)
  _uriCache[svg] = uri
  return uri
}

/** 撸猫场景用的三张图：平时 / 舒服 / 不乐意 */
function topViewUris(coat) {
  return {
    idle: svgUri(topViewSvg(coat, 'idle')),
    happy: svgUri(topViewSvg(coat, 'happy')),
    grump: svgUri(topViewSvg(coat, 'grump'))
  }
}

const _uriCache = {}
/** 生成可直接给 <image src> 用的 data URI（SVG 全是 ASCII，可直接转 base64） */
function avatarUri(coat) {
  const svg = avatarSvg(coat)
  if (!svg) return ''
  if (_uriCache[svg]) return _uriCache[svg]
  const bytes = new Uint8Array(svg.length)
  for (let i = 0; i < svg.length; i++) bytes[i] = svg.charCodeAt(i) & 0xff
  const uri = 'data:image/svg+xml;base64,' + wx.arrayBufferToBase64(bytes.buffer)
  _uriCache[svg] = uri
  return uri
}

// ---------- 从真猫贴纸里读毛色和部件 ----------

function hex(rgb) {
  return '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
}

function lum(rgb) {
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]
}

function rgbToHls(r, g, b) {
  r /= 255; g /= 255; b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, l, 0]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) h = ((b - r) / d + 2) / 6
  else h = ((r - g) / d + 4) / 6
  return [h, l, s]
}

function hlsToRgb(h, l, s) {
  if (!s) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const fn = (t) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return [fn(h + 1 / 3) * 255, fn(h) * 255, fn(h - 1 / 3) * 255]
}

/** 往插画色靠：略提饱和度，可整体提亮 */
function tune(rgb, sat = 1.15, light = 0) {
  const [h, l0, s0] = rgbToHls(rgb[0], rgb[1], rgb[2])
  const s = Math.min(1, s0 * sat)
  const l = Math.min(0.96, l0 + light * (1 - l0))
  return hlsToRgb(h, l, s)
}

/** 简单 k-means：初始中心按亮度分位取，保证深 / 中 / 浅都有；ys 给了就顺带算每类在身上的平均高度 */
function kmeans(pixels, k = 5, rounds = 8, ys = null) {
  const sorted = pixels.slice().sort((a, b) => lum(a) - lum(b))
  let centers = Array.from({ length: k }, (_, i) => sorted[Math.floor(((i + 0.5) / k) * sorted.length)].slice())
  const assign = new Array(pixels.length).fill(0)
  for (let r = 0; r < rounds; r++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    for (let i = 0; i < pixels.length; i++) {
      const p = pixels[i]
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < k; c++) {
        const d = (p[0] - centers[c][0]) ** 2 + (p[1] - centers[c][1]) ** 2 + (p[2] - centers[c][2]) ** 2
        if (d < bestD) { bestD = d; best = c }
      }
      assign[i] = best
      const s = sums[best]
      s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++
    }
    centers = centers.map((c, i) => (sums[i][3] ? [sums[i][0] / sums[i][3], sums[i][1] / sums[i][3], sums[i][2] / sums[i][3]] : c))
  }
  const counts = new Array(k).fill(0)
  const ySum = new Array(k).fill(0)
  assign.forEach((a, i) => { counts[a]++; if (ys) ySum[a] += ys[i] })
  return centers.map((rgb, i) => ({ rgb, share: counts[i] / pixels.length, lum: lum(rgb), cy: counts[i] ? ySum[i] / counts[i] : 0.5 }))
}

/** 掩码往里收 n 像素：去掉贴纸外圈白边，免得白边被当成白肚皮 */
function erode(mask, size, n) {
  let cur = mask
  for (let r = 0; r < n; r++) {
    const next = new Uint8Array(size * size)
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x
        next[i] = cur[i] && cur[i - 1] && cur[i + 1] && cur[i - size] && cur[i + size] ? 1 : 0
      }
    }
    cur = next
  }
  return cur
}

function headFromBreed(breed) {
  const b = String(breed || '')
  if (/折耳/.test(b)) return 'fold'
  if (/布偶|缅因|波斯|金吉拉|挪威|西伯利亚|喜马拉雅|长毛|伯曼|索马里/.test(b)) return 'fluffy'
  if (/英短|英国短毛|蓝猫|美短|美国短毛|加菲|异国|苏格兰|银渐层|金渐层/.test(b)) return 'chubby'
  if (/暹罗|东方|阿比西尼亚|德文|斯芬克斯|无毛|孟加拉|豹猫/.test(b)) return 'slim'
  return ''
}

/**
 * RGBA 像素数组（正方形，默认 64×64）→ 毛色 + 部件
 * opts.breed：品种名，帮着挑头型 / 认重点色；opts.seed：猫卡 id，固定尾巴、眼睛等随机部件
 */
function coatFromPixels(data, opts = {}) {
  const size = Math.round(Math.sqrt(data.length / 4))
  const solid = new Uint8Array(size * size)
  let x0 = size; let y0 = size; let x1 = -1; let y1 = -1; let area = 0
  for (let i = 0; i < size * size; i++) {
    if (data[i * 4 + 3] > 200) {
      solid[i] = 1
      area++
      const x = i % size
      const y = (i - x) / size
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (area < 50) return null
  let inner = erode(solid, size, 2)
  let innerCount = inner.reduce((a, v) => a + v, 0)
  if (innerCount < 50) { inner = solid; innerCount = area }
  const bw = x1 - x0 + 1
  const bh = y1 - y0 + 1
  // 整块不透明的方图（没抠出来的原图）：看不出猫的轮廓和毛色，不做卡通
  if (area >= bw * bh * 0.97 && (bw >= size - 2 || bh >= size - 2)) return null
  const pixels = []
  const ys = []
  for (let i = 0; i < size * size; i++) {
    if (!inner[i]) continue
    pixels.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]])
    ys.push((Math.floor(i / size) - y0) / bh)
  }
  const clusters = kmeans(pixels, 5, 8, ys).filter((c) => c.share > 0.03).sort((a, b) => a.lum - b.lum)
  if (!clusters.length) return null
  const dark = clusters[0]
  const light = clusters[clusters.length - 1]
  const body = clusters.reduce((a, b) => (b.share > a.share ? b : a))
  const breed = String(opts.breed || '')
  const isOrange = (c) => {
    const [h, , s] = rgbToHls(c.rgb[0], c.rgb[1], c.rgb[2])
    return h >= 0.02 && h <= 0.13 && s >= 0.3 && c.lum > 80 && c.lum < 215
  }
  const orangeC = clusters.find((c) => isOrange(c) && c.share > 0.07)
  const darkC = clusters.find((c) => c.lum < 85 && c.share > 0.07)
  const whiteC = clusters.find((c) => c.lum > 180 && c.share > 0.1)
  const pointLike = body.lum > 150 && dark.lum < body.lum - 60 && dark.share >= 0.05 && dark.share <= 0.45 &&
    (dark.cy < 0.4 || /暹罗|重点色|布偶|喜马拉雅|伯曼/.test(breed))

  let base
  let stripe
  let belly
  let patch = ''
  let pattern
  if (orangeC && darkC && whiteC) {
    base = tune(whiteC.rgb, 0.9, 0.12)
    belly = tune(whiteC.rgb, 0.8, 0.35)
    stripe = tune(darkC.rgb, 1, 0.08)
    patch = hex(tune(orangeC.rgb, 1.15, 0.06))
    pattern = 'calico'
  } else if (pointLike) {
    base = tune(body.rgb, 0.9, 0.1)
    stripe = tune(dark.rgb, 1.05, 0.05)
    belly = tune(body.rgb, 0.7, 0.45)
    pattern = 'point'
  } else if (body.lum < 75 && light.lum > 175 && light.share > 0.12) {
    base = tune(body.rgb, 1.0, 0.12)
    stripe = base.map((v) => v * 0.7)
    belly = tune(light.rgb, 0.9, 0.15)
    pattern = 'tuxedo'
  } else {
    if (body.lum < 75) {
      base = tune(body.rgb, 1.0, 0.12)
      stripe = base.map((v) => v * 0.7)
      pattern = 'solid-dark'
    } else if (dark.lum < body.lum - 30 && dark.share > 0.06) {
      base = tune(body.rgb, 1.15, 0.08)
      stripe = tune(dark.rgb, 1.1)
      pattern = 'tabby'
    } else {
      base = tune(body.rgb, 1.15, 0.08)
      stripe = base.map((v) => v * 0.85)
      pattern = 'solid'
    }
    if (light.lum > 175 && light.share > 0.08 && light !== body) {
      belly = tune(light.rgb, 0.9, 0.15)
      pattern += '+white'
    } else {
      belly = tune(base, 0.7, 0.55)
    }
  }

  // 姿势：看轮廓。很宽 → 侧躺；不高又饱满 → 揣手；其余 → 坐着
  const aspect = bw / bh
  const fill = area / (bw * bh)
  const pose = aspect >= 1.45 ? 'lie' : aspect >= 0.95 && fill >= 0.6 ? 'loaf' : 'sit'
  const h = hashStr(opts.seed || hex(base) + hex(stripe) + pattern)
  const head = headFromBreed(breed) || ['round', 'round', 'chubby', 'slim'][h % 4]
  const coat = {
    body: hex(base),
    belly: hex(belly),
    stripe: hex(stripe),
    pattern,
    head,
    pose,
    tail: TAILS[(h >>> 6) % 3],
    eyes: EYES[(h >>> 11) % 2],
    v: COAT_VERSION
  }
  if (patch) coat.patch = patch
  return coat
}

function localPath(path) {
  if (!path) return Promise.resolve('')
  if (!/^cloud:\/\//.test(path)) return Promise.resolve(path)
  return new Promise((resolve) => {
    wx.cloud.downloadFile({ fileID: path, success: (r) => resolve(r.tempFilePath || ''), fail: () => resolve('') })
  })
}

/** 从猫卡的贴纸图读毛色和部件（离屏 canvas 64×64 取样，几十毫秒）；opts 同 coatFromPixels */
async function extractCoat(imagePath, opts = {}) {
  if (typeof wx.createOffscreenCanvas !== 'function') return null
  const path = await localPath(imagePath)
  if (!path) return null
  const size = 64
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: size, height: size })
  const ctx = canvas.getContext('2d')
  const img = await new Promise((resolve) => {
    const im = canvas.createImage()
    im.onload = () => resolve(im)
    im.onerror = () => resolve(null)
    im.src = path
  })
  if (!img || !img.width) return null
  const ratio = Math.min(size / img.width, size / img.height)
  const w = img.width * ratio
  const h = img.height * ratio
  ctx.clearRect(0, 0, size, size)
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
  return coatFromPixels(ctx.getImageData(0, 0, size, size).data, opts)
}

module.exports = {
  ROOM_STYLES,
  PATTERNS,
  HEADS,
  POSES,
  TAILS,
  EYES,
  COAT_VERSION,
  normalizeRoomStyle,
  normalizeCoat,
  isCoatCurrent,
  keepCustomParts,
  partsOf,
  avatarSvg,
  avatarUri,
  TOP_VIEW,
  topZones,
  topZoneAt,
  topViewSvg,
  topViewUris,
  coatFromPixels,
  extractCoat
}
