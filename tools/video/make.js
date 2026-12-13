#!/usr/bin/env node
/*
 * 一键生成视频样片和剪映素材包。
 *
 *   node tools/video/make.js            全部重新生成（约 5~8 分钟）
 *   node tools/video/make.js 样片        只改了台词 / 时长 / 画面时用：重算时间轴、配乐、样片
 *   node tools/video/make.js 截图        只重新截小程序的图（改了猫的名字毛色、或小程序界面变了）
 *   node tools/video/make.js 素材包      只重新出剪映素材包
 *   node tools/video/make.js 预览 120   截出第 120 秒的一帧，看排版（多个时间用逗号隔开）
 *
 * 换图：把照片或视频按镜号命名（镜2.jpg、镜49.mp4；一镜放几张就叫 镜12-1.jpg、镜12-2.jpg），
 * 放进 video-drafts/补拍/，再运行 node tools/video/make.js 样片。
 *
 * 需要：Node、Python（numpy、scipy、Pillow）、Chrome。生成的东西在 tools/video/build/，
 * 最后的样片和素材包放到 video-drafts/。
 */
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { runPage, screenshot, BUILD, REPO } = require('./server')

const OUT = path.join(REPO, 'video-drafts')

function python(args) {
  for (const exe of ['python', 'python3', 'py']) {
    const r = spawnSync(exe, args, { stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    if (!r.error) { if (r.status !== 0) throw new Error('python 出错：' + args.join(' ')); return }
  }
  throw new Error('没找到 Python')
}
const timeline = () => JSON.parse(fs.readFileSync(path.join(BUILD, 'timeline.json'), 'utf8'))
const rm = (p) => fs.rmSync(p, { recursive: true, force: true })

function scanReplace() {
  const dir = path.join(REPO, 'video-drafts', '补拍')
  const map = {}
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, 'zh', { numeric: true }))) {
      const m = /^镜([0-9a-zA-Z]+)(?:-\d+)?\.(jpe?g|png|webp|heic|mp4|mov|m4v)$/i.exec(f)
      if (m) (map[m[1]] = map[m[1]] || []).push(f)
    }
  }
  return map
}

const STEPS = {
  async 头像() {
    console.log('▶ 生成卡通形象')
    const r = spawnSync(process.execPath, [path.join(__dirname, 'avatars.js')], { stdio: 'inherit' })
    if (r.status !== 0) throw new Error('avatars.js 出错')
    if (!fs.existsSync(path.join(BUILD, 'family-bg.jpg'))) python([path.join(__dirname, 'stylize.py')])
  },
  async 换图() {
    const map = scanReplace()
    fs.mkdirSync(BUILD, { recursive: true })
    fs.writeFileSync(path.join(BUILD, 'replace.js'), 'var REPLACE = ' + JSON.stringify(map, null, 1) + '\n')
    const n = Object.keys(map).length
    console.log(n ? `▶ 补拍目录里换掉了 ${n} 个镜头：` + Object.keys(map).map((k) => '镜' + k).join('、') : '▶ 补拍目录里还没有素材，全部用占位画面')
  },
  async 抽帧() {
    console.log('▶ 抽取视频帧（第一次比较慢，之后只抽新加的）')
    const old = process.env.USE_GPU; process.env.USE_GPU = '1'
    try { await runPage('frames.html', '', { timeout: 1800 }) } finally { if (old === undefined) delete process.env.USE_GPU; else process.env.USE_GPU = old }
  },
  async 截图() {
    console.log('▶ 渲染小程序截图')
    rm(path.join(BUILD, 'html'))
    const r = spawnSync(process.execPath, [path.join(__dirname, 'app-shots.js')], { stdio: ['ignore', 'ignore', 'inherit'] })
    if (r.status !== 0) throw new Error('app-shots.js 出错')
    const shots = path.join(BUILD, 'shots')
    rm(shots); fs.mkdirSync(shots, { recursive: true })
    for (const f of fs.readdirSync(path.join(BUILD, 'html'))) {
      const name = f.replace(/\.html$/, '')
      screenshot(path.join(BUILD, 'html', f), path.join(shots, name + '.png'), 375, name === 'album-tall' ? 2600 : 812)
    }
    python([path.join(__dirname, 'crop.py'), shots])
  },
  async 时间轴() {
    console.log('▶ 计算时间轴')
    await runPage('video.html', '')
  },
  async 配乐() {
    console.log('▶ 生成配乐')
    python([path.join(__dirname, 'music.py'), path.join(BUILD, 'timeline.json'), path.join(BUILD, 'music.wav')])
  },
  async 环境音() {
    console.log('▶ 生成风声雨声')
    await runPage('video.html', 'mode=ambience')
  },
  async 编码样片() {
    console.log('▶ 编码样片（带字幕、配乐）')
    await runPage('video.html', 'mode=video&music=1&out=sample.mp4', { timeout: 7200 })
    const name = timeline().name
    fs.mkdirSync(OUT, { recursive: true })
    fs.copyFileSync(path.join(BUILD, 'sample.mp4'), path.join(OUT, name + '-样片.mp4'))
    console.log('  → video-drafts/' + name + '-样片.mp4')
  },
  async 分镜片段() {
    console.log('▶ 编码每个镜头的片段')
    rm(path.join(BUILD, 'clips'))
    await runPage('video.html', 'mode=clips&kbps=1200', { timeout: 7200 })  // 素材包里的片段码率低一些，控制仓库体积
  },
  async 音频() {
    console.log('▶ 配乐、环境音转成 m4a')
    await runPage('m4a.html', '')
  },
  async 打包() {
    console.log('▶ 整理剪映素材包')
    const doc = timeline()
    const dir = path.join(OUT, doc.name + '-剪映素材')
    rm(dir); fs.mkdirSync(path.join(dir, '01_画面'), { recursive: true })
    for (const f of fs.readdirSync(path.join(BUILD, 'clips'))) fs.copyFileSync(path.join(BUILD, 'clips', f), path.join(dir, '01_画面', f))
    fs.copyFileSync(path.join(BUILD, 'music.m4a'), path.join(dir, '02_配乐.m4a'))
    fs.copyFileSync(path.join(BUILD, 'ambience.m4a'), path.join(dir, '03_环境音.m4a'))
    const crlf = (s) => s.replace(/\r?\n/g, '\r\n')
    fs.writeFileSync(path.join(dir, '04_字幕.srt'), crlf(srt(doc)), 'utf8')
    fs.writeFileSync(path.join(dir, '05_口播稿.txt'), '﻿' + crlf(script(doc)), 'utf8')
    fs.writeFileSync(path.join(dir, '00_怎么导入剪映.txt'), '﻿' + crlf(fs.readFileSync(path.join(__dirname, '导入剪映说明.txt'), 'utf8').replace(/\{name\}/g, doc.name)), 'utf8')
    console.log('  → video-drafts/' + doc.name + '-剪映素材/')
  }
}

function ts(x, srtStyle) {
  let ms = Math.round(x * 1000)
  const h = Math.floor(ms / 3600000); ms -= h * 3600000
  const m = Math.floor(ms / 60000); ms -= m * 60000
  const s = Math.floor(ms / 1000); ms -= s * 1000
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return srtStyle ? `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}` : `${h * 60 + m}:${p(s)}`
}
function srt(doc) {
  const out = []
  doc.shots.forEach((s) => s.lines.forEach((l) => out.push(`${out.length + 1}\n${ts(s.start + l.a, true)} --> ${ts(s.start + l.b, true)}\n${l.s.replace(/^#/, '')}\n`)))
  return out.join('\n')
}
function script(doc) {
  const chap = Object.fromEntries(doc.chapters)
  const out = [`《${doc.name}》口播稿`, `总长约 ${ts(doc.total)}。时间是按正常语速估的，以你录的声音为准。`, '「口播」是要念的，「字幕（不念）」只上字幕。']
  doc.shots.forEach((s, i) => {
    if (chap[s.id]) out.push('', `====== ${chap[s.id]} ======`)
    out.push('', `[${ts(s.start)}] 镜${s.id}（片段 ${String(i + 1).padStart(2, '0')}，约 ${s.dur.toFixed(1)} 秒）  画面：${s.desc}`)
    s.lines.forEach((l) => out.push(l.s.startsWith('#') ? '    字幕（不念）：' + l.s.slice(1) : '    口播：' + l.s))
  })
  return out.join('\n') + '\n'
}

const GROUPS = {
  全部: ['截图', '头像', '换图', '抽帧', '时间轴', '配乐', '环境音', '编码样片', '分镜片段', '音频', '打包'],
  样片: ['头像', '换图', '抽帧', '时间轴', '配乐', '编码样片'],
  截图: ['截图'],
  素材包: ['头像', '换图', '抽帧', '时间轴', '配乐', '环境音', '分镜片段', '音频', '打包']
}

;(async () => {
  const [cmd = '全部', arg] = process.argv.slice(2)
  const t0 = Date.now()
  if (cmd === '预览') {
    await STEPS.头像(); await STEPS.换图(); await STEPS.抽帧()
    await runPage('video.html', 'mode=stills&t=' + (arg || '0'))
    console.log('  → tools/video/build/stills/')
    return
  }
  const steps = GROUPS[cmd]
  if (!steps) { console.log('用法：node tools/video/make.js [全部|样片|截图|素材包|预览 秒数]'); process.exit(1) }
  if (!fs.existsSync(path.join(BUILD, 'shots')) && steps[0] !== '截图') steps.unshift('截图')
  for (const s of steps) await STEPS[s]()
  console.log(`完成，用时 ${Math.round((Date.now() - t0) / 1000)} 秒`)
})().catch((e) => { console.error('✗ ' + e.message); process.exit(1) })
