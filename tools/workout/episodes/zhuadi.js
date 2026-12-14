var EP = {
  file: '脚趾抓地50次',
  series: '工位偷练 · 腿脚柜',
  title: '脚趾抓地 50 次',
  hook: '鞋里的小动作 · 谁也看不见',
  tip: '像要用脚趾抓起一条毛巾，脚心拱起来',
  caption: '抓地：脚趾往脚心收，脚底醒一醒',
  brand: '电子中药',
  accent: '#C2255C',
  rx: { no: '第 04 味', name: '十趾抓地汤', cure: '脚底冰凉、鞋里无聊', usage: '开会时温服，鞋里进行', side: '脚心发酸、袜子起皱', taboo: '脚抽筋就松开，掰一掰脚趾' },
  figure: { type: 'feet' },
  lanes: ['左脚', '右脚'],
  tokens: { l: { lanes: [0], doing: '左脚抓' }, r: { lanes: [1], doing: '右脚抓' }, b: { lanes: [0, 1], doing: '双脚一起抓' } },
  rest: '松开', over: '脚趾松开',
  lineHint: '方块压线就抓紧 · 过了线就松开',
  keys: { mode: 'lanes', labels: ['左', '右'] },
  bpm: 96,
  music: { key: -3, prog: 'C Em F G', drums: 'lofi', bass: 'root', lead: 'kalimba', swing: 0.2 },
  levels: [
    { name: '左右轮流', rhythm: '一拍抓 一拍松', parts: [
      { pattern: 'l2 r2', repeat: 4, cue: '脚趾抓地！左、右' },
      { pattern: 'l2 r2', repeat: 4, cue: '抓的时候脚心拱起来' } ] },
    { name: '双脚一起', rhythm: '双双 左右', parts: [
      { pattern: 'b2 b2 l2 r2', repeat: 4, cue: '两只脚一起抓！' } ] },
    { name: '提速冲刺', rhythm: '左 右 一起', parts: [
      { bpm: 110, pattern: 'l2 r2 b2', repeat: 6, cue: '提速！左、右、一起' } ] }
  ],
  done: { sub: '脚底发热就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '脚抽筋就松开歇一歇，脚上有伤先别练']
}
