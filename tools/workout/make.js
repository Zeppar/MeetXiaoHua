#!/usr/bin/env node
/*
 * 工位跟练视频（下落方块 + 计数 + 小人，1080×1920 竖屏，带节拍音）。
 *
 *   node tools/workout/make.js shoufu              出成片 → video-drafts/工位跟练/<名字>.mp4
 *   node tools/workout/make.js shoufu 预览 0,10,45  只截这几秒的画面 → tools/video/build/workout/stills/
 *
 * 每一期的文案和谱面在 tools/workout/episodes/<期名>.js，画面和声音在 tools/workout/page.html。
 * 需要：Node、Chrome（和 tools/video 用的是同一套本地服务和 MP4 封装）。
 */
const fs = require('fs')
const path = require('path')
const { runPage, BUILD, REPO } = require('../video/server')

;(async () => {
  const [ep = 'shoufu', cmd = '成片', arg] = process.argv.slice(2)
  if (!fs.existsSync(path.join(__dirname, 'episodes', ep + '.js'))) throw new Error('没有这一期：tools/workout/episodes/' + ep + '.js')
  const page = '../../workout/page.html'
  const t0 = Date.now()
  if (cmd === '预览') {
    await runPage(page, `ep=${ep}&mode=stills&t=${arg || '0'}`)
    console.log('  → tools/video/build/workout/stills/')
    return
  }
  await runPage(page, `ep=${ep}&mode=video`, { timeout: 1800 })
  const info = JSON.parse(fs.readFileSync(path.join(BUILD, 'workout', ep + '.json'), 'utf8'))
  const outDir = path.join(REPO, 'video-drafts', '工位跟练')
  fs.mkdirSync(outDir, { recursive: true })
  fs.copyFileSync(path.join(BUILD, 'workout', ep + '.mp4'), path.join(outDir, info.file + '.mp4'))
  console.log(`  → video-drafts/工位跟练/${info.file}.mp4（${info.total.toFixed(1)} 秒，用时 ${Math.round((Date.now() - t0) / 1000)} 秒）`)
})().catch((e) => { console.error('✗ ' + e.message); process.exit(1) })
