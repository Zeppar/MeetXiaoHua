/*
 * 女声播报：把一期里要念的词合成成一段段音频，渲染页再按时间点混进配乐里。
 *
 * 两种声音来源（环境变量 WORKOUT_TTS 选）：
 *   edge   微软在线神经语音，默认晓伊（zh-CN-XiaoyiNeural，活泼的年轻女声）。要先 pip install edge-tts，合成时联网，只会把要念的词发出去
 *   local  Windows 自带的中文女声（Microsoft Huihui），不联网，声音比较机械
 * 换别的声音：WORKOUT_VOICE=zh-CN-XiaoxiaoNeural（晓晓，更温柔）之类。也可以把自己录的 / 剪映导出的音频，
 * 按 tools/video/build/workout/voice/<期名>.json 里的文件名放进 clips/ 覆盖掉。
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { spawnSync } = require('child_process')

const ENGINE = process.env.WORKOUT_TTS || 'edge'
const VOICE = process.env.WORKOUT_VOICE || (ENGINE === 'edge' ? 'zh-CN-XiaoyiNeural' : 'Microsoft Huihui Desktop')
const RATE = process.env.WORKOUT_VOICE_RATE || (ENGINE === 'edge' ? '+10%' : '2') // edge：百分比；local：-10 到 10

function edge(todo) {
  for (const c of todo) {
    const r = spawnSync('python', ['-m', 'edge_tts', '--voice', VOICE, '--rate=' + RATE, '--text', c.text, '--write-media', c.file], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error('在线女声合成失败（装了 edge-tts 吗？能联网吗？）：' + (r.stderr || '').trim().split('\n').pop())
  }
}
function local(todo, dir) {
  const list = path.join(dir, '_todo.json')
  fs.writeFileSync(list, JSON.stringify({ voice: VOICE, rate: +RATE, clips: todo }), 'utf8')
  const ps = [
    'Add-Type -AssemblyName System.Speech',
    `$j = Get-Content -Raw -Encoding UTF8 '${list.replace(/'/g, "''")}' | ConvertFrom-Json`,
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    '$s.SelectVoice($j.voice); $s.Rate = $j.rate',
    'foreach ($c in $j.clips) { $s.SetOutputToWaveFile($c.file); $s.Speak($c.text) }',
    '$s.SetOutputToNull(); $s.Dispose()'
  ].join('; ')
  spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' })
  fs.unlinkSync(list)
}

/** texts：要念的词；dir：存放目录。返回 { 词: 'clips/xxxx.mp3' }，合成过的不会重复合成 */
function synth(texts, dir) {
  const clips = path.join(dir, 'clips')
  fs.mkdirSync(clips, { recursive: true })
  const map = {}; const todo = []
  for (const text of [...new Set(texts)]) {
    const name = crypto.createHash('md5').update(VOICE + '|' + RATE + '|' + text).digest('hex').slice(0, 12) + (ENGINE === 'edge' ? '.mp3' : '.wav')
    map[text] = 'clips/' + name
    if (!fs.existsSync(path.join(clips, name))) todo.push({ text, file: path.join(clips, name) })
  }
  if (todo.length) (ENGINE === 'edge' ? edge : local)(todo, dir)
  const missing = todo.filter((c) => !fs.existsSync(c.file) || fs.statSync(c.file).size < 1000)
  if (missing.length) throw new Error('女声合成失败：' + missing.map((c) => c.text).join('、'))
  return map
}
module.exports = { synth, VOICE, ENGINE }
