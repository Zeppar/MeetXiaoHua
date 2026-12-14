var EP = {
  file: '坐着夹腿50次',
  series: '工位偷练 · 腰腹柜',
  title: '坐着夹腿 50 次',
  hook: '二郎腿放下来 · 换成这个',
  tip: '两个膝盖往中间夹，真夹个文件夹更有感觉',
  caption: '夹腿：膝盖往中间夹，大腿内侧发力',
  brand: '电子中药',
  accent: '#2B8A3E',
  rx: { no: '第 10 味', name: '并腿丹', cure: '二郎腿上瘾、坐姿越来越野', usage: '夹住文件夹服用，一次约 1 分钟', side: '大腿内侧发酸、文件夹被夹皱', taboo: '髋、膝盖疼就停；别憋气' },
  figure: { type: 'knees' },
  lanes: ['夹一下', '夹住'],
  tokens: { q: { lanes: [0], doing: '膝盖夹紧' }, h: { lanes: [1], doing: '夹住别放', label: '夹住' } },
  rest: '放松', over: '放松坐好',
  lineHint: '方块压线就夹紧 · 过了线就放松',
  keys: { mode: 'onoff', labels: ['夹', '放'] },
  bpm: 96,
  music: { key: 1, prog: 'Dm G C Am', drums: 'break', bass: 'octave', lead: 'koto' },
  levels: [
    { name: '一夹一放', rhythm: '一拍夹 一拍放', parts: [
      { pattern: 'q2', repeat: 8, cue: '膝盖往中间夹！' },
      { pattern: 'q2', repeat: 8, cue: '坐直，别憋气' } ] },
    { name: '夹住三拍', rhythm: '两夹一住', parts: [
      { pattern: 'q2 q2 h4', repeat: 2, cue: '夹两下，再夹住三拍' },
      { pattern: 'h4 q2 q2', repeat: 2, cue: '换！先夹住三拍，再夹两下' } ] },
    { name: '提速冲刺', rhythm: '越来越快', parts: [
      { bpm: 112, pattern: 'q2', repeat: 12, cue: '提速！跟紧方块' },
      { bpm: 112, pattern: 'h4', repeat: 2, cue: '夹住别松！' },
      { bpm: 124, pattern: 'q2', repeat: 8, cue: '最后八个！' } ] }
  ],
  done: { sub: '大腿内侧发酸就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '髋部、膝盖疼痛先别练，不舒服就停']
}
