var EP = {
  file: '握拳100下',
  series: '工位偷练 · 手腕柜',
  title: '握拳 100 下',
  hook: '想打人但忍住了 · 那就握拳',
  tip: '握紧，再把五指用力撑到最大',
  caption: '握拳：握紧再张开，敲键盘的手歇一歇',
  brand: '电子中药',
  accent: '#AE3EC9',
  rx: { no: '第 15 味', name: '攥劲散', cure: '鼠标握太久、想打人但忍住了', usage: '双手离开键盘服用，一次约 1 分钟', side: '同事以为你要动手', taboo: '手腕、手指疼或发麻就停' },
  figure: { type: 'hands' },
  lanes: ['左手', '右手'],
  tokens: { l: { lanes: [0], doing: '握左手' }, r: { lanes: [1], doing: '握右手' }, b: { lanes: [0, 1], doing: '双手一起握' } },
  rest: '张开', over: '甩甩手', unit: '下',
  lineHint: '方块压线就握拳 · 过了线就张开',
  keys: { mode: 'lanes', labels: ['左', '右'] },
  bpm: 104,
  music: { key: 2, prog: 'Am C G D', drums: 'break', bass: 'eighth', lead: 'square' },
  levels: [
    { name: '左右交替', rhythm: '一拍一下', parts: [
      { pattern: 'l r', repeat: 8, cue: '左、右，握紧再张开' },
      { pattern: 'l r', repeat: 8, cue: '张开时五指撑到最大' } ] },
    { name: '双手加入', rhythm: '左左右右 双双', parts: [
      { pattern: 'l l r r', repeat: 4, cue: '换！左左、右右' },
      { pattern: 'b', repeat: 16, cue: '两只手一起握！' } ] },
    { name: '提速冲刺', rhythm: '越来越快', parts: [
      { bpm: 118, pattern: 'l r b b', repeat: 5, cue: '提速！左、右、双、双' },
      { bpm: 128, pattern: 'l r b b', repeat: 4, cue: '最后 16 下！' } ] }
  ],
  done: { sub: '小臂发酸就对了，甩甩手' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '手腕、手指疼痛或发麻先别练，不舒服就停']
}
