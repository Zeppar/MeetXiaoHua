var EP = {
  file: '坐着夹背40次',
  series: '工位偷练 · 肩颈柜',
  title: '坐着夹背 40 次',
  hook: '表面在看屏幕 · 其实在开背',
  tip: '想象后背中间夹住一支笔，肩膀别耸',
  caption: '夹背：肩胛骨向后、向中间收',
  brand: '电子中药',
  accent: '#0F8B8D',
  rx: { no: '第 02 味', name: '抬头挺胸膏', cure: '含胸驼背、越坐越矮', usage: '每坐一小时一贴，一次约 1 分钟', side: '后背发热、突然坐得很直', taboo: '肩膀别耸、别憋气；肩背疼就停' },
  figure: { type: 'back', mode: 'blade' },
  lanes: ['夹一下', '夹住'],
  tokens: { q: { lanes: [0], doing: '夹紧后背' }, h: { lanes: [1], doing: '夹住别放', label: '夹住' } },
  rest: '放松', over: '肩膀放松',
  lineHint: '方块压线就夹紧 · 过了线就放松',
  keys: { mode: 'onoff', labels: ['夹', '放'] },
  bpm: 92,
  music: { key: 2, prog: 'Am F C G', drums: 'half', bass: 'long', lead: 'ep', arp: { lead: 'bell', div: 2, v: 0.07, from: 1 } },
  levels: [
    { name: '一夹一放', rhythm: '一拍夹 一拍放', parts: [
      { pattern: 'q2', repeat: 6, cue: '肩胛骨往中间夹！' },
      { pattern: 'q2', repeat: 6, cue: '肩膀沉下去，别耸肩' } ] },
    { name: '夹住三拍', rhythm: '两夹一住', parts: [
      { pattern: 'q2 q2 h4', repeat: 2, cue: '夹两下，再夹住三拍' },
      { pattern: 'h4 q2 q2', repeat: 2, cue: '换！先夹住三拍，再夹两下' } ] },
    { name: '提速收尾', rhythm: '稍快一点', parts: [
      { bpm: 104, pattern: 'q2', repeat: 8, cue: '提速！跟紧方块' },
      { bpm: 104, pattern: 'h4', repeat: 2, cue: '夹住别松！' },
      { bpm: 104, pattern: 'q2', repeat: 6, cue: '最后六个！' } ] }
  ],
  done: { sub: '后背微微发热就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '肩背疼痛、近期受过伤先别练，不舒服就停']
}
