// 生成全家福和片尾用的卡通形象（SVG）：猫用小程序的卡通生成器，大黄狗和老母鸡用 assets 里手画的
const fs = require('fs')
const path = require('path')
global.wx = { arrayBufferToBase64: (b) => Buffer.from(new Uint8Array(b)).toString('base64'), getStorageSync: () => '' }
const cat = require(path.resolve(__dirname, '../../miniprogram/utils/cat-avatar.js'))
const OUT = path.join(__dirname, 'build', 'avatars')
fs.mkdirSync(OUT, { recursive: true })

// 毛色：和 app-shots.js 里「后山的猫」一致；小小白、小小黑、日本猫、大老猫的新朋友是新加的
const COATS = {
  lao: { body: '#8f8172', belly: '#f3ede4', stripe: '#4f443a', pattern: 'tabby+white', head: 'round', pose: 'sit', tail: 'curl', eyes: 'open' },
  zhi: { body: '#fbf6ee', belly: '#ffffff', stripe: '#3a322c', patch: '#3a322c', pattern: 'calico', head: 'round', pose: 'loaf', tail: 'wrap', eyes: 'open' },
  hei: { body: '#2e2a28', belly: '#fbf7f0', stripe: '#1f1c1a', pattern: 'tuxedo', head: 'chubby', pose: 'sit', tail: 'up', eyes: 'smile' },
  bai: { body: '#fbf6ee', belly: '#ffffff', stripe: '#d8cfc2', pattern: 'solid', head: 'fluffy', pose: 'lie', tail: 'curl', eyes: 'smile' },
  hua: { body: '#a38a70', belly: '#efe4d4', stripe: '#5f4a3a', pattern: 'tabby', head: 'round', pose: 'sit', tail: 'curl', eyes: 'smile' },
  xxb: { body: '#fbf6ee', belly: '#ffffff', stripe: '#e2d9cc', pattern: 'solid', head: 'round', pose: 'sit', tail: 'up', eyes: 'open' },
  xxh: { body: '#2e2a28', belly: '#3a3532', stripe: '#1f1c1a', pattern: 'solid-dark', head: 'round', pose: 'sit', tail: 'curl', eyes: 'open' },
  friend: { body: '#9c9389', belly: '#f6f2ea', stripe: '#5d554d', pattern: 'tabby+white', head: 'slim', pose: 'sit', tail: 'up', eyes: 'open' }, // 大老猫的新朋友
  riben: { body: '#2b2725', belly: '#fbf7f0', stripe: '#1f1c1a', pattern: 'tuxedo', head: 'chubby', pose: 'loaf', tail: 'wrap', eyes: 'open' }
}
for (const [k, coat] of Object.entries(COATS)) {
  let svg = cat.avatarSvg(coat)
  // 日本猫：鼻子下面那撮黑胡子
  if (k === 'riben') svg = svg.replace('</svg>', '<ellipse cx="60" cy="85.2" rx="7.2" ry="3" fill="#1f1c1a" stroke="none"/></svg>')
  fs.writeFileSync(path.join(OUT, 'avatar-' + k + '.svg'), svg)
}
fs.copyFileSync(path.join(__dirname, 'assets/dog.svg'), path.join(OUT, 'avatar-dog.svg'))
fs.copyFileSync(path.join(__dirname, 'assets/hen.svg'), path.join(OUT, 'avatar-hen.svg'))
console.log('  卡通形象 ' + fs.readdirSync(OUT).length + ' 个')
