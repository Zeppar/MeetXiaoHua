var EP = {
  file: '坐着踮脚100下',
  series: '工位偷练 · 腿脚柜',
  title: '坐着踮脚 100 下',
  hook: '桌面上在开会 · 桌面下在踮脚',
  tip: '脚尖踩住，脚跟抬到最高再轻轻放下',
  caption: '踮脚：坐着抬脚跟，小腿动起来',
  brand: '电子中药',
  accent: '#7B4FD6',
  rx: { no: '第 03 味', name: '脚踏实地丸', cure: '久坐腿沉、画饼听多了脚发飘', usage: '每坐一小时一丸，桌下服用', side: '小腿发酸、鞋跟哒哒响', taboo: '小腿抽筋就停下来，勾脚拉一拉' },
  figure: { type: 'side', mode: 'heel' },
  lanes: ['左脚', '右脚'],
  tokens: { l: { lanes: [0], doing: '踮左脚' }, r: { lanes: [1], doing: '踮右脚' }, b: { lanes: [0, 1], doing: '双脚一起踮' } },
  rest: '放下', over: '双脚踩稳', unit: '下',
  lineHint: '方块压线就踮脚 · 两边都亮就一起',
  keys: { mode: 'lanes', labels: ['左', '右'] },
  bpm: 104,
  music: { key: 5, prog: 'C Am F G', drums: 'disco', bass: 'offbeat', lead: 'marimba' },
  levels: [
    { name: '左右交替', rhythm: '一拍一下', parts: [
      { pattern: 'l r', repeat: 8, cue: '左、右，脚跟抬起来' },
      { pattern: 'l r', repeat: 8, cue: '脚尖别离地，抬高一点' } ] },
    { name: '双脚加入', rhythm: '双双 左右', parts: [
      { pattern: 'b b l r', repeat: 8, cue: '两边一起来！双、双、左、右' } ] },
    { name: '提速冲刺', rhythm: '越来越快', parts: [
      { bpm: 118, pattern: 'l r b b', repeat: 5, cue: '提速！左、右、双、双' },
      { bpm: 128, pattern: 'l r b b', repeat: 4, cue: '最后 16 下！' } ] }
  ],
  done: { sub: '小腿微微发酸就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '小腿抽筋、脚踝不舒服就停']
}
