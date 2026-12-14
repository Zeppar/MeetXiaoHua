var EP = {
  file: '跟着方块呼吸8次',
  series: '工位偷练 · 安神柜',
  title: '跟着方块呼吸 8 次',
  hook: '方案改到第八版了？ · 先喘口气',
  tip: '鼻子吸、嘴巴慢慢呼，肩膀别动，只动肚子',
  caption: '腹式呼吸：吸气鼓肚子，呼气收回去',
  brand: '电子中药',
  accent: '#3F8F6B',
  rx: { no: '第 16 味', name: '心平气和饮', cure: '方案改到第八版、火气上头', usage: '吸四拍、呼六拍，一次约 80 秒', side: '突然不想回消息', taboo: '头晕、手麻就恢复正常呼吸，别硬憋' },
  figure: { type: 'side', mode: 'breath' },
  lanes: ['吸气', '呼气'],
  // full：整段都在做；ramp：肚子慢慢鼓起来 / 收回去 / 保持；呼气和停顿不计数
  tokens: {
    i: { lanes: [0], full: true, ramp: 'in', doing: '吸气 · 鼓肚子', label: '吸' },
    o: { lanes: [1], full: true, ramp: 'out', count: false, doing: '呼气 · 收肚子', label: '呼' },
    p: { lanes: [0], full: true, ramp: 'hold', count: false, doing: '停一下', label: '停' }
  },
  rest: '自然呼吸', over: '自然呼吸',
  lineHint: '左边压线就吸气 · 右边压线就呼气',
  keys: { mode: 'lanes', labels: ['吸', '呼'] },
  bpm: 66,
  music: { key: 0, prog: 'Cmaj7 Fmaj7', per: 8, drums: 'soft', bass: 'long', lead: 'flute', bed: true },
  levels: [
    { name: '吸四呼四', rhythm: '吸 4 拍 呼 4 拍', parts: [
      { pattern: 'i4 o4', repeat: 3, cue: '鼻子吸气，肚子鼓起来' } ] },
    { name: '呼得更长', rhythm: '吸 4 拍 呼 6 拍', parts: [
      { pattern: 'i4 o6', repeat: 3, cue: '呼气拉长到六拍' } ] },
    { name: '中间停一下', rhythm: '吸 4 停 2 呼 6', parts: [
      { pattern: 'i4 p2 o6', repeat: 2, cue: '吸满后停两拍，再慢慢呼' } ] }
  ],
  done: { sub: '肩膀松下来就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '头晕、手脚发麻就恢复正常呼吸，别硬憋']
}
