var EP = {
  file: '坐着夹臀40次',
  series: '工位偷练 · 腰腹柜',
  title: '坐着夹臀 40 次',
  hook: '人坐着不动 · 屁股在加班',
  tip: '夹紧时人会悄悄高一点，大腿放松',
  caption: '夹臀：臀部夹紧再放松，坐麻了就来',
  brand: '电子中药',
  accent: '#D6336C',
  rx: { no: '第 07 味', name: '坐得住丸', cure: '屁股坐麻、臀部失忆', usage: '每坐一小时一丸，左右交替服用', side: '坐着忽高忽低、椅子吱呀响', taboo: '腰、尾骨疼就停；别憋气' },
  figure: { type: 'back', mode: 'glute' },
  lanes: ['左臀', '右臀'],
  tokens: { l: { lanes: [0], doing: '夹左边' }, r: { lanes: [1], doing: '夹右边' }, b: { lanes: [0, 1], doing: '两边一起夹', label: '夹住' } },
  rest: '放松', over: '放松坐好',
  lineHint: '方块压线就夹紧 · 过了线就放松',
  keys: { mode: 'lanes', labels: ['左', '右'] },
  bpm: 96,
  music: { key: -2, prog: 'Am Dm G C', drums: 'back', bass: 'walk', lead: 'organ' },
  levels: [
    { name: '两边一起', rhythm: '一拍夹 一拍放', parts: [
      { pattern: 'b2', repeat: 6, cue: '两边一起夹紧！' },
      { pattern: 'b2', repeat: 6, cue: '别憋气，大腿放松' } ] },
    { name: '左右轮流', rhythm: '左一下 右一下', parts: [
      { pattern: 'l2 r2', repeat: 6, cue: '换！左边、右边轮流夹' } ] },
    { name: '夹住三拍', rhythm: '左 右 夹住', parts: [
      { bpm: 108, pattern: 'l2 r2 b4', repeat: 5, cue: '提速！左、右，再一起夹住' },
      { bpm: 108, pattern: 'b2', repeat: 1, cue: '最后一个！' } ] }
  ],
  done: { sub: '屁股发酸发热就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '腰、尾骨、髋部疼痛先别练，不舒服就停']
}
