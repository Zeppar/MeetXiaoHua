var EP = {
  file: '坐着勾脚100下',
  series: '工位偷练 · 腿脚柜',
  title: '坐着勾脚 100 下',
  hook: '摸鱼的时候 · 顺手勾个脚',
  tip: '脚跟踩住不动，脚尖勾到小腿前面发紧',
  caption: '勾脚：脚跟不动，脚尖往上勾',
  brand: '电子中药',
  accent: '#0CA678',
  rx: { no: '第 05 味', name: '勾勾乐颗粒', cure: '小腿发紧、坐到腿不想动', usage: '一日三次，摸鱼时冲服', side: '小腿前面发酸、拖鞋飞出去', taboo: '抽筋就停；脚踝有伤先别练' },
  figure: { type: 'side', mode: 'toe' },
  lanes: ['左脚', '右脚'],
  tokens: { l: { lanes: [0], doing: '勾左脚' }, r: { lanes: [1], doing: '勾右脚' }, b: { lanes: [0, 1], doing: '双脚一起勾' } },
  rest: '放下', over: '双脚踩稳', unit: '下',
  lineHint: '方块压线就勾脚 · 哪边亮勾哪边',
  keys: { mode: 'lanes', labels: ['左', '右'] },
  bpm: 100,
  music: { key: 4, prog: 'F G Em Am', drums: 'four', bass: 'eighth', lead: 'stab' },
  levels: [
    { name: '左右交替', rhythm: '一拍一下', parts: [
      { pattern: 'l r', repeat: 8, cue: '左、右，脚尖往上勾' },
      { pattern: 'l r', repeat: 8, cue: '脚跟踩住别动' } ] },
    { name: '同边两下', rhythm: '左左 右右', parts: [
      { bpm: 106, pattern: 'l l r r', repeat: 8, cue: '换！左左、右右' } ] },
    { name: '双脚冲刺', rhythm: '左右左右 双双', parts: [
      { bpm: 116, pattern: 'l r l r b2 b2', repeat: 6, cue: '提速！左右左右，再一起勾住' } ] }
  ],
  done: { sub: '小腿前面发酸就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '抽筋、脚踝不舒服就停']
}
