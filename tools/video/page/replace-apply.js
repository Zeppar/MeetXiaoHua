// 换图：video-drafts/补拍/ 里按镜号命名的文件（镜2.jpg、镜49.mp4、镜12-1.jpg、镜12-2.jpg……）
// 会替换掉这一镜原来的画面；这一镜的字幕、调色、飘雪、音效等设置都保留。
// 文件列表由 make.js 扫描后写进 build/replace.js（REPLACE = { 镜号: [文件名, ...] }）
function videoUrl(file) { return file.startsWith('补拍/') ? '/video-drafts/' + encodeURIComponent('补拍') + '/' + encodeURIComponent(file.slice(3)) : '/video-drafts/Cats/' + encodeURIComponent(file) }
function frameDir(file) { return file.replace(/\.[^.]+$/, '').replace(/\//g, '_') }
;(function () {
  if (typeof REPLACE === 'undefined') return
  for (const shot of SHOTS) {
    const files = REPLACE[shot[0]]
    if (!files || !files.length) continue
    const items = files.map((f) => /\.(mp4|mov|m4v)$/i.test(f) ? vid('补拍/' + f) : photo('补拍/' + f))
    shot[1] = items.length === 1 ? items[0] : items
    if (shot[3] && shot[3].w && shot[3].w.length !== items.length) delete shot[3].w
  }
})()
