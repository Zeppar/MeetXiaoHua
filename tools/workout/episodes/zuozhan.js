var EP = {
  file: '椅子坐站20次',
  series: '工位偷练 · 腿脚柜',
  title: '椅子坐站 20 次',
  hook: '屁股长在椅子上？ · 起来 20 次',
  tip: '不用手撑，膝盖对着脚尖，坐下要慢',
  caption: '坐站：从椅子上站起再坐下，最朴素的练腿',
  brand: '电子中药',
  accent: '#D9480F',
  rx: { no: '第 12 味', name: '起立丸', cure: '屁股长在椅子上', usage: '每坐一小时一丸，起猛了慢一点', side: '全办公室以为你要发言', taboo: '带轮子的椅子先抵住；膝盖疼、头晕就停' },
  figure: { type: 'sitstand' },
  lanes: ['站起来', '悬停'],
  // u：一半时间站着，一半时间坐回去；v：屁股离开椅子停住
  tokens: { u: { lanes: [0], half: true, doing: '站起来' }, v: { lanes: [1], doing: '离座停住', label: '悬停' } },
  rest: '慢慢坐下', over: '坐稳歇会儿',
  attack: 0.5, release: 0.55, // 起身和坐下都要慢
  lineHint: '方块压线就起身 · 过了线慢慢坐下',
  keys: { mode: 'onoff', labels: ['起', '坐'] },
  bpm: 88,
  music: { key: -1, prog: 'Am G F G', drums: 'half', bass: 'root', lead: 'stab' },
  levels: [
    { name: '起立坐下', rhythm: '两拍起 两拍坐', parts: [
      { pattern: 'u4', repeat: 6, cue: '站起来！不用手撑' } ] },
    { name: '离座悬停', rhythm: '起一次 停一次', parts: [
      { pattern: 'u4 v4', repeat: 3, cue: '加一个：屁股离座，停三拍' } ] },
    { name: '连续起立', rhythm: '一拍起 一拍坐', parts: [
      { bpm: 94, pattern: 'u4', repeat: 2, cue: '最后一关，先慢两个' },
      { bpm: 94, pattern: 'u2', repeat: 6, cue: '一拍起一拍坐，连着六个！' } ] }
  ],
  done: { sub: '大腿发热、有点喘就对了' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '椅子要稳、别用带轮子的；膝盖疼、头晕就停']
}
