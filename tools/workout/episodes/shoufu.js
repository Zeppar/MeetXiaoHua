var EP = {
  file: '坐着收腹50次',
  series: '工位偷练 · 腰腹柜',
  title: '坐着收腹 50 次',
  hook: '表面在回消息 · 其实在练核心',
  tip: '轻轻收，五六分力就够 · 肩膀放松',
  caption: '收腹：肚脐找后背，坐直别憋气',
  brand: '电子中药', // 水印（右下角的黑底标签），留空就不显示
  accent: '#2456E6',
  // 药方：开场那张处方笺和结尾用。药名是自己编的，「主治」只写打工人状态，不写病名和功效
  rx: { no: '第 06 味', name: '小腹平平丸', cure: '坐下就塌腰、裤腰越来越紧', usage: '每日一次，一次约 1 分钟，五六分力', side: '肚子微微发紧、同事投来疑惑目光', taboo: '孕期、腹部术后、刚吃饱先别练，疼就停' },
  figure: { type: 'side', mode: 'belly' },
  lanes: ['收一下', '收住'],
  // 谱面里的字母：后面的数字是占几拍。占 2 拍以上的，最后 1 拍是放松
  tokens: { q: { lanes: [0], doing: '收紧肚子' }, h: { lanes: [1], doing: '收住别放', label: '收住' } },
  rest: '放松', over: '放松坐好',
  lineHint: '方块压线就收紧 · 过了线就放松',
  keys: { mode: 'onoff', labels: ['收', '放'] },
  bpm: 100,
  music: { key: 0, prog: 'C G Am F', drums: 'four', bass: 'octave', lead: 'pluck' },
  levels: [
    { name: '一收一放', rhythm: '一拍收 一拍放', parts: [
      { pattern: 'q2', repeat: 8, cue: '肚脐找后背！' },
      { pattern: 'q2', repeat: 8, cue: '别憋气，收的时候呼气' } ] },
    { name: '收住三拍', rhythm: '两收一住', parts: [
      { pattern: 'q2 q2 h4', repeat: 2, cue: '收两下，再收住三拍' },
      { pattern: 'h4 q2 q2', repeat: 2, cue: '换！先收住三拍，再收两下' } ] },
    { name: '提速冲刺', rhythm: '越来越快', parts: [
      { bpm: 116, pattern: 'q2', repeat: 11, cue: '提速！跟紧方块' },
      { bpm: 116, pattern: 'h4', cue: '收住别松！' },
      { bpm: 132, pattern: 'q2', repeat: 10, cue: '最后十个！' } ] }
  ],
  done: { sub: '微微发紧就对了，别用蛮力' },
  notice: ['跟练只是日常活动参考，不能替代治疗', '孕期、腹部术后、刚吃饱先别练，肚子疼就停']
}
