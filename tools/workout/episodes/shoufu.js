// 第 1 期：坐着收腹 50 次
// 谱面写法：字母是动作，数字是占几拍。
//   q2 = 收一下：第 1 拍收紧，第 2 拍放松（方块压线时收，过线就放）
//   h4 = 收住：收紧 3 拍，最后 1 拍放松
//   q  = 只占 1 拍的快收（收腹太快会难受，这一期不用）
//   -  = 空 1 拍
// repeat 是这一小段重复几遍；bpm 不写就用整期的速度；cue 是这一小段开始前弹出来的提示。
var EP = {
  file: '坐着收腹50次',
  series: '工位偷练 · 核心篇',
  title: '坐着收腹 50 次',
  sub: '肚脐找后背，坐直别憋气',
  hook: '表面在回消息 · 其实在练核心',
  tip: '轻轻收，五六分力就够 · 肩膀放松',
  caption: '收腹：坐直不塌腰，练的是核心',
  brand: '电子中药', // 水印（右下角的黑底标签），留空就不显示
  accent: '#2456E6',
  figure: 'belly',
  lanes: ['收一下', '收住'],
  lineHint: '方块压线就收紧 · 过了线就放松',
  doing: { q: '收紧肚子', h: '收住别放', rest: '放松', over: '放松坐好' },
  keys: ['收', '放'],
  bpm: 100,
  levels: [
    { name: '一收一放', rhythm: '一拍收 一拍放', parts: [
      { pattern: 'q2', repeat: 8, cue: '肚脐找后背！' },
      { pattern: 'q2', repeat: 8, cue: '别憋气，收的时候呼气' }
    ] },
    { name: '收住三拍', rhythm: '两收一住', parts: [
      { pattern: 'q2 q2 h4', repeat: 2, cue: '收两下，再收住三拍' },
      { pattern: 'h4 q2 q2', repeat: 2, cue: '换！先收住三拍，再收两下' }
    ] },
    { name: '提速冲刺', rhythm: '越来越快', parts: [
      { bpm: 116, pattern: 'q2', repeat: 11, cue: '提速！跟紧方块' },
      { bpm: 116, pattern: 'h4', cue: '收住别松！' },
      { bpm: 132, pattern: 'q2', repeat: 10, cue: '最后十个！' }
    ] }
  ],
  done: { big: '50 / 50 今日已练完', sub: '微微发紧就对了，别用蛮力', pill: '评论区扣「已收」' },
  summary: '今日跟练 · 坐着收腹 50 次',
  notice: ['跟练只是日常活动参考，不能替代治疗', '孕期、腹部术后、刚吃饱先别练，肚子疼就停']
}
