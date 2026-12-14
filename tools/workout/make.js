#!/usr/bin/env node
/*
 * 工位跟练视频（下落方块 + 计数 + 小人，1080×1920 竖屏，带节拍音）。
 *
 *   node tools/workout/make.js shoufu              出成片和封面 → video-drafts/工位跟练/<名字>.mp4、封面/<名字>.jpg
 *   node tools/workout/make.js shoufu 预览 0,n12,60% 只截画面 → tools/video/build/workout/stills/（秒数、n12 = 第 12 个动作、60% = 全片的 60%）
 *   node tools/workout/make.js shoufu 封面          只出封面图
 *
 * 每一期的文案、谱面、配乐在 tools/workout/episodes/<期名>.js；画面在 page.html，小人在 figures.js，声音在 music.js。
 * 需要：Node、Chrome（和 tools/video 用的是同一套本地服务和 MP4 封装）。
 */
const fs = require('fs')
const path = require('path')
process.env.CHROME_PROFILE = process.env.CHROME_PROFILE || '_workout' // 自己用一个浏览器配置目录，不和 tools/video 同时跑时抢
const { runPage, BUILD, REPO } = require('../video/server')
const { synth } = require('./voice')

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
  const outDir = path.join(REPO, 'video-drafts', '工位跟练')
  fs.mkdirSync(path.join(outDir, '封面'), { recursive: true })
  const info = () => JSON.parse(fs.readFileSync(path.join(BUILD, 'workout', ep + '.json'), 'utf8'))
  await runPage(page, `ep=${ep}&mode=cover`)
  fs.copyFileSync(path.join(BUILD, 'workout', 'cover', ep + '.jpg'), path.join(outDir, '封面', info().file + '.jpg'))
  if (cmd === '封面') { console.log(`  → video-drafts/工位跟练/封面/${info().file}.jpg`); return }
  // 女声播报：先让页面列出这一期要念的词，合成成 WAV，渲染时再混进去
  if (process.env.WORKOUT_VOICE !== 'off') {
    const vdir = path.join(BUILD, 'workout', 'voice')
    await runPage(page, `ep=${ep}&mode=voice`)
    fs.writeFileSync(path.join(vdir, ep + '.json'), JSON.stringify(synth(JSON.parse(fs.readFileSync(path.join(vdir, ep + '.cues.json'), 'utf8')), vdir)))
  }
  if (cmd === '试听') { await runPage(page, `ep=${ep}&mode=audio`, { timeout: 300 }); return }
  await runPage(page, `ep=${ep}&mode=video${process.env.WORKOUT_VOICE === 'off' ? '&voice=0' : ''}`, { timeout: 1800 })
  fs.copyFileSync(path.join(BUILD, 'workout', ep + '.mp4'), path.join(outDir, info().file + '.mp4'))
  console.log(`  → video-drafts/工位跟练/${info().file}.mp4（${info().total.toFixed(1)} 秒，用时 ${Math.round((Date.now() - t0) / 1000)} 秒）`)
})().catch((e) => { console.error('✗ ' + e.message); process.exit(1) })
