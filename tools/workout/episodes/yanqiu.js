var EP = {
  file: '转眼珠40下',
  series: '工位偷练 · 安神柜',
  title: '转眼珠 40 下',
  hook: '盯屏幕一上午了 · 让眼珠出去走走',
  tip: '头不动，只动眼珠；看到头停一下，别用力瞪',
  caption: '转眼珠：头别动，眼睛跟着方向走',
  brand: '电子中药',
  accent: '#1098AD',
  rx: { no: '第 14 味', name: '转眼珠滴露', cure: '盯屏过久、眼神涣散', usage: '每日数次，不用仰头，一次约 1 分钟', side: '看起来像在翻白眼', taboo: '眼睛疼、头晕就闭眼歇会儿；戴隐形的慢一点' },
  figure: { type: 'eyes' },
  lanes: ['左', '下', '上', '右'],
  // 小写：看过去再回中间；大写：一直看着，直接转到下一个方向
  tokens: {
    l: { lanes: [0], doing: '看左边' }, d: { lanes: [1], doing: '看下面' }, u: { lanes: [2], doing: '看上面' }, r: { lanes: [3], doing: '看右边' },
    L: { lanes: [0], full: true, doing: '看左边' }, D: { lanes: [1], full: true, doing: '看下面' }, U: { lanes: [2], full: true, doing: '看上面' }, R: { lanes: [3], full: true, doing: '看右边' }
  },
  rest: '看中间', over: '闭眼歇会儿', unit: '下',
  lineHint: '方块落到哪条 · 眼睛就看哪边',
  keys: { mode: 'lanes', labels: ['←', '↓', '↑', '→'] },
  bpm: 88,
  music: { key: -3, prog: 'C Em Am F', drums: 'soft', bass: 'long', lead: 'bell', bed: true, arp: { lead: 'glass', div: 2, v: 0.06 } },
  levels: [
    { name: '左右看', rhythm: '一拍看 一拍回', parts: [
      { pattern: 'l2 r2', repeat: 6, cue: '头别动，眼睛看左、看右' } ] },
    { name: '上下看', rhythm: '一拍看 一拍回', parts: [
      { pattern: 'u2 d2', repeat: 6, cue: '换！看上面、看下面' } ] },
    { name: '转圈圈', rhythm: '两拍换一个方向', parts: [
      { pattern: 'U2 R2 D2 L2', repeat: 2, cue: '转一圈：上、右、下、左' },
      { pattern: 'U2 L2 D2 R2', repeat: 2, cue: '反过来转！上、左、下、右' } ] }
  ],
  done: { sub: '闭眼歇十秒，再看看远处' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '眼睛疼、头晕就停；眼部术后、有眼病先问医生']
}
