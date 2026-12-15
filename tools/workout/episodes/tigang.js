var EP = {
  file: '坐着提肛30次',
  series: '工位偷练 · 腰腹柜',
  title: '坐着提肛 30 次',
  hook: '表面风平浪静 · 内里暗暗使劲',
  call: '想偷偷练又怕被发现的，跟着练',
  tip: '像憋住尿那样往上提，屁股大腿都别夹',
  caption: '提肛：盆底往上提再放松，全程面无表情',
  brand: '电子中药',
  accent: '#087F5B',
  rx: { no: '第 13 味', name: '暗劲丹', cure: '表面平静、内心想动', usage: '全程面无表情，一次约 1 分钟', side: '无人察觉，这正是精髓', taboo: '别憋气、别夹屁股；盆底术后、产后先问医生' },
  figure: { type: 'side', mode: 'pelvic' },
  lanes: ['提一下', '提住'],
  tokens: { q: { lanes: [0], doing: '往上提' }, h: { lanes: [1], doing: '提住别放', label: '提住' } },
  rest: '放松', over: '放松坐好',
  lineHint: '方块压线就往上提 · 过了线就放松',
  keys: { mode: 'onoff', labels: ['提', '放'] },
  bpm: 92,
  music: { key: 5, prog: 'Cmaj7 Fmaj7 Am7 G', drums: 'lofi', bass: 'long', lead: 'ep', bed: true, swing: 0.15 },
  levels: [
    { name: '一提一放', rhythm: '一拍提 一拍放', parts: [
      { pattern: 'q2', repeat: 5, cue: '往上提！像憋住尿' },
      { pattern: 'q2', repeat: 5, cue: '正常呼吸，别憋气' } ] },
    { name: '提住三拍', rhythm: '两提一住', parts: [
      { pattern: 'q2 q2 h4', repeat: 2, cue: '提两下，再提住三拍' },
      { pattern: 'h4 q2 q2', repeat: 2, cue: '换！先提住三拍，再提两下' } ] },
    { name: '提住更久', rhythm: '提住七拍', parts: [
      { pattern: 'q2 q2 h8', repeat: 2, cue: '提两下，再提住七拍' },
      { pattern: 'q2', repeat: 2, cue: '最后两个！' } ] }
  ],
  done: { sub: '没人发现，就是练对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '盆底术后、产后、排尿疼痛先问医生，不舒服就停']
}
