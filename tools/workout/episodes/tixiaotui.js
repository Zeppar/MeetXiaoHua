var EP = {
  file: '坐着踢小腿40次',
  series: '工位偷练 · 腿脚柜',
  title: '坐着踢小腿 40 次',
  hook: '桌子底下 · 偷偷练大腿',
  tip: '小腿往前踢直，大腿前面发紧，慢慢放下别甩',
  caption: '踢小腿：膝盖伸直再放下，大腿前侧发力',
  brand: '电子中药',
  accent: '#1971C2',
  rx: { no: '第 11 味', name: '桌下踢踢片', cure: '坐久了腿发软、起身像生锈', usage: '每日一次，桌下服用，别踢到同事', side: '大腿前面发酸、踢到主机箱', taboo: '膝盖疼就停；别猛踢、别把膝盖锁死' },
  figure: { type: 'side', mode: 'kick' },
  lanes: ['左腿', '右腿'],
  tokens: { l: { lanes: [0], doing: '左腿踢直', label: '停住' }, r: { lanes: [1], doing: '右腿踢直', label: '停住' } },
  rest: '放下', over: '双脚踩稳',
  lineHint: '方块压线就踢直 · 过了线慢慢放下',
  keys: { mode: 'lanes', labels: ['左', '右'] },
  bpm: 100,
  music: { key: 6, prog: 'C G F G', drums: 'back', bass: 'eighth', lead: 'bell' },
  levels: [
    { name: '左右轮流', rhythm: '一拍踢 一拍放', parts: [
      { pattern: 'l2 r2', repeat: 3, cue: '小腿踢直！左、右' },
      { pattern: 'l2 r2', repeat: 3, cue: '放下要慢，别甩' } ] },
    { name: '踢直停住', rhythm: '停住三拍', parts: [
      { pattern: 'l2 r2 l4 r4', repeat: 3, cue: '各踢一下，再踢直停三拍' } ] },
    { name: '提速冲刺', rhythm: '越来越快', parts: [
      { bpm: 114, pattern: 'l2 r2', repeat: 4, cue: '提速！跟紧方块' },
      { bpm: 124, pattern: 'l2 r2', repeat: 4, cue: '最后八个！' } ] }
  ],
  done: { sub: '大腿前面发酸就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '膝盖疼痛、近期受过伤先别练，不舒服就停']
}
