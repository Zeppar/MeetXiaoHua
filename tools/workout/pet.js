#!/usr/bin/env node
/*
 * 《小花跟练 · 桌宠版》演示视频：画面是电脑桌面，小花蹲在任务栏上，到点弹出来带练。
 *
 *   node tools/workout/pet.js             出成片 → video-drafts/工位跟练/小花跟练-桌宠版.mp4
 *   node tools/workout/pet.js 预览 0,3,20  只截这几秒的画面 → tools/video/build/workout-pet/stills/
 *
 * 文案、谱面、画面、声音都在 tools/workout/pet.html（自成一体，不依赖 page.html）。
 */
const fs = require('fs')
const path = require('path')
process.env.CHROME_PROFILE = process.env.CHROME_PROFILE || '-pet' // 单独的 Chrome 配置目录，不和别的出片任务抢
const { runPage, BUILD, REPO } = require('../video/server')

;(async () => {
  const [cmd = '成片', arg] = process.argv.slice(2)
  const page = '../../workout/pet.html'
  const t0 = Date.now()
  if (cmd === '预览') {
    await runPage(page, `mode=stills&t=${arg || '0'}`)
    console.log('  → tools/video/build/workout-pet/stills/')
    return
  }
  await runPage(page, 'mode=video', { timeout: 1800 })
  const info = JSON.parse(fs.readFileSync(path.join(BUILD, 'workout-pet', 'pet.json'), 'utf8'))
  const outDir = path.join(REPO, 'video-drafts', '工位跟练')
  fs.mkdirSync(outDir, { recursive: true })
  fs.copyFileSync(path.join(BUILD, 'workout-pet', 'pet.mp4'), path.join(outDir, info.file + '.mp4'))
  console.log(`  → video-drafts/工位跟练/${info.file}.mp4（${info.total.toFixed(1)} 秒，用时 ${Math.round((Date.now() - t0) / 1000)} 秒）`)
})().catch((e) => { console.error('✗ ' + e.message); process.exit(1) })
