var EP = {
  file: '坐着踏步100下',
  series: '工位偷练 · 腿脚柜',
  title: '坐着踏步 100 下',
  hook: '吃完别瘫着 · 坐着走 100 步',
  tip: '膝盖抬到舒服的高度就行',
  caption: '踏步：坐着交替抬膝，让腿动起来',
  brand: '电子中药',
  accent: '#E8590C',
  rx: { no: '第 01 味', name: '饭后百步散', cure: '吃完就瘫、饭后犯困', usage: '饭后一次，一次约 1 分钟', side: '桌子微震、同事以为你在抖腿', taboo: '刚吃撑先缓缓；膝盖、髋不舒服就停' },
  figure: { type: 'side', mode: 'knee' },
  lanes: ['左腿', '右腿'],
  tokens: { l: { lanes: [0], doing: '抬左膝' }, r: { lanes: [1], doing: '抬右膝' } },
  rest: '放下', over: '双脚踩稳', unit: '下',
  lineHint: '方块压线就抬膝 · 哪边亮抬哪边',
  keys: { mode: 'lanes', labels: ['左', '右'] },
  bpm: 100,
  music: { key: -5, prog: 'C F C G', drums: 'march', bass: 'octave', lead: 'square' },
  levels: [
    { name: '左右交替', rhythm: '一拍一步', parts: [
      { pattern: 'l r', repeat: 8, cue: '左、右、左、右，跟着走' },
      { pattern: 'l r', repeat: 8, cue: '坐直，膝盖抬高一点' } ] },
    { name: '同边两步', rhythm: '左左 右右', parts: [
      { bpm: 108, pattern: 'l l r r', repeat: 8, cue: '换！左左、右右' } ] },
    { name: '快走冲刺', rhythm: '越走越快', parts: [
      { bpm: 116, pattern: 'l r', repeat: 10, cue: '提速！快走起来' },
      { bpm: 126, pattern: 'l r', repeat: 8, cue: '最后 16 步！' } ] }
  ],
  done: { sub: '腿热起来就对了，喝口水' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '膝盖、髋部不舒服就停，刚吃饱先缓一缓']
}
