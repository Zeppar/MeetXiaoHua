var EP = {
  file: '坐着耸肩50次',
  series: '工位偷练 · 肩颈柜',
  title: '坐着耸肩 50 次',
  hook: '肩上的担子 · 一下一下卸掉',
  tip: '肩膀找耳朵，放下时呼气，越松越好',
  caption: '耸肩：肩膀抬起再放下，像照镜子一样跟',
  brand: '电子中药',
  accent: '#E67700',
  rx: { no: '第 08 味', name: '卸担子散', cure: '肩上担子重、背锅后遗症', usage: '领导走后服用，一次约 1 分钟', side: '肩膀发热、看起来像在说「不知道」', taboo: '肩颈疼、手麻就停；头别跟着甩' },
  figure: { type: 'shrug' },
  lanes: ['左肩', '右肩'],
  tokens: { l: { lanes: [0], doing: '耸左肩' }, r: { lanes: [1], doing: '耸右肩' }, b: { lanes: [0, 1], doing: '两边一起耸', label: '耸住' } },
  rest: '放下', over: '肩膀放松',
  lineHint: '方块压线就耸肩 · 过了线就放下',
  keys: { mode: 'lanes', labels: ['左', '右'] },
  bpm: 100,
  music: { key: 3, prog: 'C Am Dm G', drums: 'shuffle', bass: 'walk', lead: 'pizz', swing: 0.3 },
  levels: [
    { name: '两边一起', rhythm: '一拍耸 一拍放', parts: [
      { pattern: 'b2', repeat: 7, cue: '肩膀找耳朵！' },
      { pattern: 'b2', repeat: 7, cue: '放下的时候呼气' } ] },
    { name: '左右轮流', rhythm: '左一下 右一下', parts: [
      { pattern: 'l2 r2', repeat: 9, cue: '换！左肩、右肩轮流' } ] },
    { name: '耸住三拍', rhythm: '左右 双双', parts: [
      { bpm: 112, pattern: 'l2 r2 b2 b2', repeat: 4, cue: '提速！左、右、一起、一起' },
      { bpm: 112, pattern: 'b4', repeat: 2, cue: '耸住别放！' } ] }
  ],
  done: { sub: '肩膀热乎乎的就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '肩颈疼痛、手麻先别练，不舒服就停']
}
