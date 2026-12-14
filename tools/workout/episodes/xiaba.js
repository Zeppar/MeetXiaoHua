var EP = {
  file: '收下巴30次',
  series: '工位偷练 · 肩颈柜',
  title: '收下巴 30 次',
  hook: '脖子比屏幕先到？ · 收回来',
  tip: '眼睛平视，下巴水平往后收，不低头不仰头',
  caption: '收下巴：头往后平移，不是低头',
  brand: '电子中药',
  accent: '#5F3DC4',
  rx: { no: '第 09 味', name: '探头归位丹', cure: '脖子比屏幕先到', usage: '对着屏幕缓缓服下，一次约 1 分钟', side: '出现双下巴（暂时的）', taboo: '颈部疼、头晕、手麻就停，动作要慢' },
  figure: { type: 'side', mode: 'chin' },
  lanes: ['收一下', '收住'],
  tokens: { q: { lanes: [0], doing: '下巴往后收' }, h: { lanes: [1], doing: '收住别动', label: '收住' } },
  rest: '放松', over: '脖子放松',
  lineHint: '方块压线就往后收 · 过了线就放松',
  keys: { mode: 'onoff', labels: ['收', '放'] },
  bpm: 84,
  music: { key: -4, prog: 'Cmaj7 Am7 Dm7 G7', drums: 'bossa', bass: 'root', lead: 'glass' },
  levels: [
    { name: '一收一放', rhythm: '一拍收 一拍放', parts: [
      { pattern: 'q2', repeat: 5, cue: '下巴水平往后收！' },
      { pattern: 'q2', repeat: 5, cue: '眼睛平视，别低头' } ] },
    { name: '收住三拍', rhythm: '两收一住', parts: [
      { pattern: 'q2 q2 h4', repeat: 2, cue: '收两下，再收住三拍' },
      { pattern: 'h4 q2 q2', repeat: 2, cue: '换！先收住三拍，再收两下' } ] },
    { name: '多收一会', rhythm: '连着收住', parts: [
      { bpm: 90, pattern: 'q2', repeat: 4, cue: '稍快一点，幅度不变' },
      { bpm: 90, pattern: 'h4', repeat: 4, cue: '收住三拍，连着四次' } ] }
  ],
  done: { sub: '后颈有点酸就对了，别用蛮力' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '颈部疼痛、头晕、手麻先别练，动作要慢，不舒服就停']
}
