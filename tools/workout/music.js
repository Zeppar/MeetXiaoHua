// 声音：全部程序合成。每一期在 EP.music 里选调、和弦、鼓、贝斯、主音色，所以每条视频听起来不一样。
//   key   移几个半音（0 是 C 调）      prog  和弦（按 C 调写，空格分开）   per   每个和弦几拍
//   drums four / back / half / march / disco / lofi / bossa / shuffle / break / soft
//   bass  octave / root / offbeat / walk / long / eighth
//   lead  pluck / bell / square / marimba / ep / stab / kalimba / organ / glass / flute / koto / pizz
//   arp   { lead, div, v }  背景琶音（可不写）      swing  后半拍往后拖多少（0–0.33）     bed  true 时每个和弦垫一层长音
const NOTE_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const QUALITY = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus4: [0, 5, 7] }
function parseChords(M) {
  return M.prog.trim().split(/\s+/).map((name) => {
    const m = /^([A-G])([#b]?)(.*)$/.exec(name); if (!m || !QUALITY[m[3]]) throw new Error('不认识的和弦：' + name)
    const root = NOTE_SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (M.key || 0)
    const fit = (f, lo) => { while (f < lo) f *= 2; while (f >= lo * 2) f /= 2; return f }
    const fr = (s) => 261.63 * Math.pow(2, s / 12)
    const tones = QUALITY[m[3]].map((s) => fit(fr(root + s), 415)).sort((a, b) => a - b) // 主音放在 415–830 Hz
    const low = QUALITY[m[3]].map((s) => fit(fr(root + s), 62)).sort((a, b) => a - b)
    return { bass: fit(fr(root), 62), tones, low }
  })
}

// 读 make.js 事先合成好的女声片段：掐掉头尾的静音，按时间点排好；撞在一起的留优先级高的
let VOICE_LOG = ''
async function loadVoice(ac) {
  if (Q.get('voice') === '0') return []
  const dir = '/tools/video/build/workout/voice/'
  const idx = await fetch(dir + (Q.get('ep') || 'shoufu') + '.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)
  if (!idx) return []
  const bufs = {}
  for (const [text, file] of Object.entries(idx)) {
    const buf = await ac.decodeAudioData(await (await fetch(dir + file)).arrayBuffer()); const d = buf.getChannelData(0)
    let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]))
    let a = 0; while (a < d.length && Math.abs(d[a]) < peak * 0.02) a++
    let b = d.length - 1; while (b > a && Math.abs(d[b]) < peak * 0.006) b-- // 尾音很轻，别掐掉
    let e = 0; for (let i = a; i <= b; i++) e += d[i] * d[i]
    const rms = Math.sqrt(e / (b - a + 1)) || 1
    // 每句拉到差不多一样响（按平均响度，不按峰值：有的字峰值尖、有的句子整体轻）
    bufs[text] = { buf, off: Math.max(0, a / buf.sampleRate - 0.01), dur: (b - a) / buf.sampleRate + 0.05, gain: Math.min(0.15 / rms, 1.5 / peak) }
  }
  const kept = []
  for (const c of voiceCues().sort((x, y) => x.pri - y.pri)) {
    const v = bufs[c.text]; if (!v) continue
    const start = Math.max(0.02, c.mode === 'end' ? c.t - v.dur : c.t)
    if (c.pri > 0 && kept.some((k) => start < k.start + k.dur + 0.12 && k.start < start + v.dur + 0.12)) continue // 倒计时和结束那句一定念
    kept.push({ ...v, text: c.text, start })
  }
  return kept.sort((x, y) => x.start - y.start)
}

async function renderAudio() {
  const M = Object.assign({ key: 0, prog: 'C G Am F', per: 4, drums: 'four', bass: 'octave', lead: 'pluck', swing: 0 }, EP.music || {})
  const CH = parseChords(M)
  const sr = 48000
  const ac = new OfflineAudioContext(2, Math.ceil(sr * TOTAL), sr)
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.12
  const out = ac.createGain(); out.gain.value = 0.85
  out.connect(comp); comp.connect(ac.destination)
  const master = ac.createGain(); master.connect(out) // 配乐这一路；女声播报时把它压低
  const noise = ac.createBuffer(1, sr, sr); { const d = noise.getChannelData(0); for (let i = 0; i < sr; i++) d[i] = Math.random() * 2 - 1 }
  const env = (node, t, v, dur, attack = 0.004) => { const gn = ac.createGain(); gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(v, t + attack); gn.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.01)); node.connect(gn); gn.connect(master); return gn }
  const sus = (node, t, v, dur, attack = 0.03, rel = 0.16) => { const gn = ac.createGain(); gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(v, t + attack); gn.gain.setValueAtTime(v, t + Math.max(dur, attack)); gn.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack) + rel); node.connect(gn); gn.connect(master) }
  const osc = (type, f, t, dur, detune = 0) => { const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune; o.start(t); o.stop(t + dur + 0.3); return o }
  const lowpass = (f, q = 0.7) => { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = f; fl.Q.value = q; return fl }
  const part = (o, v, dest) => { const gn = ac.createGain(); gn.gain.value = v; o.connect(gn); gn.connect(dest) }

  // ---- 鼓 ----
  const kick = (t, v) => { const o = osc('sine', 150, t, 0.3); o.frequency.exponentialRampToValueAtTime(46, t + 0.12); env(o, t, v, 0.26) }
  const nz = (t, v, dur, type, f, q = 0.8) => { const s = ac.createBufferSource(); s.buffer = noise; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl); s.start(t, Math.random() * 0.5, dur + 0.05); env(fl, t, v, dur, 0.002) }
  const hat = (t, v) => nz(t, v, 0.05, 'highpass', 7500)
  const ohat = (t, v) => nz(t, v, 0.2, 'highpass', 6500)
  const shaker = (t, v) => nz(t, v, 0.07, 'bandpass', 5200, 1.2)
  const snare = (t, v) => { nz(t, v, 0.14, 'bandpass', 1900, 0.7); const o = osc('triangle', 190, t, 0.1); env(o, t, v * 0.5, 0.09) }
  const clap = (t, v) => { for (const d of [0, 0.012, 0.026]) nz(t + d, v * 0.7, 0.09, 'bandpass', 1300, 1.1) }
  const rim = (t, v) => { const o = osc('triangle', 820, t, 0.04); env(o, t, v, 0.035, 0.001); nz(t, v * 0.3, 0.02, 'highpass', 3000) }
  const tick = (t, f, v) => { const o = osc('sine', f, t, 0.08); env(o, t, v, 0.07, 0.002) }
  const sweep = (t, dur, v) => { const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; const fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.Q.value = 1.4; fl.frequency.setValueAtTime(500, t); fl.frequency.exponentialRampToValueAtTime(7000, t + dur); s.connect(fl); s.start(t); s.stop(t + dur + 0.05)
    const gn = ac.createGain(); gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(v, t + dur); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04); fl.connect(gn); gn.connect(master) }
  const crash = (t, v) => nz(t, v, 0.9, 'highpass', 5000)

  // ---- 主音色：t 时刻、频率 f、音量 v、时长 dur ----
  const LEADS = {
    pluck(t, f, v, dur) { const lp = lowpass(5200); lp.frequency.setValueAtTime(5200, t); lp.frequency.exponentialRampToValueAtTime(1100, t + dur); osc('triangle', f, t, dur).connect(lp); part(osc('sine', f * 2, t, dur), 0.3, lp); env(lp, t, v, dur, 0.004) },
    bell(t, f, v, dur) { const m = ac.createGain(); m.gain.value = 1; osc('sine', f, t, dur * 2).connect(m); part(osc('sine', f * 2.76, t, dur), 0.28, m); part(osc('sine', f * 5.4, t, dur * 0.5), 0.1, m); env(m, t, v * 0.9, dur * 2.2, 0.002) },
    square(t, f, v, dur) { const lp = lowpass(2600); osc('square', f, t, dur).connect(lp); sus(lp, t, v * 0.42, dur * 0.55, 0.004, 0.05) },
    marimba(t, f, v, dur) { const m = ac.createGain(); osc('sine', f, t, dur).connect(m); env(m, t, v * 1.1, Math.max(0.22, dur), 0.002); const o = osc('sine', f * 4, t, 0.06); env(o, t, v * 0.5, 0.05, 0.001) },
    ep(t, f, v, dur) { const lp = lowpass(2400); osc('sine', f, t, dur * 1.6).connect(lp); part(osc('triangle', f, t, dur * 1.6, 7), 0.5, lp); part(osc('sine', f * 2, t, dur), 0.18, lp); env(lp, t, v, dur * 1.8, 0.006) },
    stab(t, f, v, dur) { const lp = lowpass(3800, 1.2); lp.frequency.setValueAtTime(3800, t); lp.frequency.exponentialRampToValueAtTime(700, t + dur); [-9, 0, 9].forEach((d) => osc('sawtooth', f, t, dur, d).connect(lp)); env(lp, t, v * 0.36, dur, 0.004) },
    kalimba(t, f, v, dur) { const m = ac.createGain(); osc('triangle', f, t, dur).connect(m); env(m, t, v * 1.05, Math.max(0.3, dur * 1.3), 0.002); const o = osc('sine', f * 3, t, 0.05); env(o, t, v * 0.4, 0.04, 0.001); nz(t, v * 0.12, 0.015, 'highpass', 4000) },
    organ(t, f, v, dur) { const m = ac.createGain(); osc('sine', f, t, dur).connect(m); part(osc('sine', f * 2, t, dur), 0.5, m); part(osc('sine', f * 3, t, dur), 0.25, m); sus(m, t, v * 0.62, dur * 0.6, 0.008, 0.06) },
    glass(t, f, v, dur) { const m = ac.createGain(); osc('sine', f * 2, t, dur * 2).connect(m); part(osc('sine', f, t, dur * 2), 0.6, m); part(osc('sine', f * 4.01, t, dur), 0.08, m); env(m, t, v * 0.75, dur * 2.6, 0.012) },
    flute(t, f, v, dur) { const m = ac.createGain(); osc('sine', f, t, dur).connect(m); part(osc('triangle', f * 2, t, dur), 0.12, m); sus(m, t, v * 0.8, dur * 0.7, 0.07, 0.2); nz(t, v * 0.05, 0.12, 'bandpass', f * 2, 2) },
    koto(t, f, v, dur) { const lp = lowpass(4200, 2); lp.frequency.setValueAtTime(4200, t); lp.frequency.exponentialRampToValueAtTime(600, t + dur * 0.8); const o = osc('sawtooth', f * 1.03, t, dur); o.frequency.exponentialRampToValueAtTime(f, t + 0.05); o.connect(lp); env(lp, t, v * 0.6, dur * 1.2, 0.002) },
    pizz(t, f, v, dur) { const lp = lowpass(1900); osc('triangle', f, t, 0.2).connect(lp); part(osc('sawtooth', f, t, 0.2), 0.25, lp); env(lp, t, v * 1.1, 0.16, 0.003) }
  }
  const lead = LEADS[M.lead]
  const pad = (t, f, v, dur) => { const lp = lowpass(1500); [-6, 6].forEach((dt) => osc('sawtooth', f, t, dur + 0.2, dt).connect(lp)); osc('sine', f / 2, t, dur + 0.2).connect(lp); sus(lp, t, v, dur) }
  const bassNote = (t, f, v, dur) => { const lp = lowpass(420); osc('sawtooth', f, t, dur).connect(lp); osc('sine', f, t, dur).connect(lp); env(lp, t, v, dur, 0.006) }

  // ---- 鼓型：pos 是小节里第几拍，lv 是第几关（关数越高加的东西越多），half 是后半拍的时刻 ----
  const DRUMS = {
    four(t, pos, lv, half) { kick(t, 0.6); if (lv >= 1) { hat(half, 0.16); if (pos === 2) snare(t, 0.3) } if (lv >= 2) { hat(t, 0.1); if (pos % 2 === 1) snare(t, 0.22) } },
    back(t, pos, lv, half) { if (pos % 2 === 0) kick(t, 0.62); else { kick(t, 0.28); clap(t, lv >= 1 ? 0.3 : 0.18) } hat(half, 0.12); if (lv >= 2) hat(t, 0.1) },
    half(t, pos, lv, half) { if (pos === 0) kick(t, 0.66); else kick(t, 0.3); if (pos === 2) snare(t, 0.34); if (lv >= 1) hat(half, 0.13); if (lv >= 2) { hat(t, 0.09); if (pos === 3) kick(half, 0.4) } },
    march(t, pos, lv, half, len) { kick(t, pos % 2 === 0 ? 0.6 : 0.36); snare(t, pos % 2 === 1 ? 0.26 : 0.1); if (lv >= 1) snare(half, 0.1); if (lv >= 1 && pos === 3) { snare(t + len * 0.75, 0.14) } if (lv >= 2) hat(half, 0.12) },
    disco(t, pos, lv, half) { kick(t, 0.6); ohat(half, lv >= 1 ? 0.15 : 0.09); if (pos % 2 === 1) clap(t, lv >= 1 ? 0.28 : 0.16); if (lv >= 2) hat(t, 0.09) },
    lofi(t, pos, lv, half) { if (pos === 0) kick(t, 0.58); else kick(t, 0.24); if (pos === 2) kick(half, 0.34); if (pos % 2 === 1) rim(t, 0.3); shaker(half, lv >= 1 ? 0.12 : 0.07); if (lv >= 2) shaker(t, 0.08) },
    bossa(t, pos, lv, half) { kick(t, pos % 2 === 0 ? 0.5 : 0.24); if (pos === 1 || pos === 3) kick(half, 0.28); if (pos === 0 || pos === 3) rim(t, 0.26); if (pos === 1) rim(half, 0.26); shaker(t, 0.08); shaker(half, lv >= 1 ? 0.12 : 0.06) },
    shuffle(t, pos, lv, half) { kick(t, 0.56); hat(half, 0.15); if (pos % 2 === 1) snare(t, lv >= 1 ? 0.28 : 0.16); if (lv >= 2) hat(t, 0.09) },
    break(t, pos, lv, half) { if (pos === 0) kick(t, 0.64); else kick(t, 0.26); if (pos === 2) kick(half, 0.46); if (pos % 2 === 1) snare(t, 0.3); hat(half, 0.12); if (lv >= 1) hat(t, 0.1); if (lv >= 2 && pos === 3) snare(half, 0.14) },
    soft(t, pos, lv, half) { kick(t, pos === 0 ? 0.42 : 0.16); if (lv >= 1) shaker(half, 0.06); if (lv >= 2 && pos === 2) rim(t, 0.14) }
  }
  const BASS = {
    octave(t, ch, pos, len, i) { bassNote(t, ch.bass * (i % 2 ? 2 : 1), 0.34, Math.min(0.3, len * 0.9)) },
    root(t, ch, pos, len) { bassNote(t, ch.bass, 0.36, Math.min(0.34, len * 0.9)) },
    offbeat(t, ch, pos, len, i, half) { if (pos === 0) bassNote(t, ch.bass, 0.3, len * 0.4); bassNote(half, ch.bass * 2, 0.32, len * 0.4) },
    walk(t, ch, pos, len) { const L = ch.low; bassNote(t, [L[0], L[1], L[2], L[1]][pos] * (L[0] === ch.bass ? 1 : 1), 0.34, Math.min(0.32, len * 0.9)) },
    long(t, ch, pos, len) { if (pos === 0) bassNote(t, ch.bass, 0.36, len * 3.6); else if (pos === 2) bassNote(t, ch.bass * 2, 0.16, len * 0.8) },
    eighth(t, ch, pos, len, i, half) { bassNote(t, ch.bass, 0.32, len * 0.42); bassNote(half, ch.bass * (pos === 3 ? 2 : 1), 0.24, len * 0.42) }
  }
  const chordAt = (i) => CH[Math.floor(Math.max(0, i) / M.per) % CH.length]
  // 声音不一次全建好：按时间排队，渲染到哪儿建到哪儿（每 2 秒停一下补下一段），不然几千个节点一起算很慢
  const jobs = []; const at = (t, fn) => jobs.push([t, fn])

  // 倒计时：3、2、1 三拍，第四拍「开始」
  for (let k = 4; k >= 2; k--) tick(C.T0 - k * C.b0, 880, 0.5)
  tick(C.T0 - 1 * C.b0, 1320, 0.55)
  // 鼓、贝斯、琶音跟着拍子走（变速时一起变）
  C.beats.forEach((b, k) => at(b.t, () => {
    const next = C.beats[k + 1]; const len = (next ? next.t : C.END) - b.t
    if (b.prep) { kick(b.t, 0.5); return }
    const ch = chordAt(b.i); const pos = b.i % 4
    const half = b.t + len * (0.5 + (M.swing || 0) * 0.5)
    DRUMS[M.drums](b.t, pos, b.level, half, len)
    BASS[M.bass](b.t, ch, pos, len, b.i, half)
    if (M.bed && b.i % M.per === 0) { pad(b.t, ch.tones[0] / 2, 0.05, len * M.per * 0.96); pad(b.t, ch.tones[2] / 2, 0.035, len * M.per * 0.96) }
    if (M.arp && b.level >= (M.arp.from || 0)) {
      const div = M.arp.div || 2; const order = M.arp.order || [0, 1, 2, 1]
      for (let j = 0; j < div; j++) { const tt = j === 1 && div === 2 ? half : b.t + len * j / div; LEADS[M.arp.lead](tt, ch.tones[order[(pos * div + j) % order.length] % ch.tones.length] * 2, M.arp.v || 0.1, len / div * 0.9) }
    }
  }))
  // 每个方块碰线都有一声：一下的是短音，要保持的垫一个长音，放松时一声低的
  C.notes.forEach((n) => at(n.t, () => {
    const beat = lastLE(C.beats, n.t); const ch = chordAt(beat.i); const T = ch.tones
    if (n.def.ramp) { // 呼吸：吸气音往上走，呼气音往下走
      const up = n.def.ramp === 'in'; const f0 = T[0] / 2
      if (n.def.ramp === 'hold') { tick(n.t, T[2] * 2, 0.12); return }
      const lp = lowpass(600); lp.frequency.setValueAtTime(up ? 500 : 2200, n.t); lp.frequency.exponentialRampToValueAtTime(up ? 2200 : 500, n.t + n.len)
      ;[-5, 5].forEach((d) => osc('sawtooth', f0 * (up ? 1 : 1.5), n.t, n.len, d).connect(lp)); osc('sine', f0, n.t, n.len).connect(lp)
      const gn = ac.createGain(); gn.gain.setValueAtTime(0.0001, n.t); gn.gain.exponentialRampToValueAtTime(up ? 0.2 : 0.16, n.t + (up ? n.len * 0.8 : 0.3)); gn.gain.exponentialRampToValueAtTime(up ? 0.12 : 0.0005, n.t + n.len); gn.gain.exponentialRampToValueAtTime(0.0001, n.t + n.len + 0.2); lp.connect(gn); gn.connect(master)
      lead(n.t, up ? T[0] : T[2], 0.3, 0.8)
      return
    }
    const step = [0, 1, 2, 1][n.i % 4]
    n.lanes.forEach((li, k) => {
      const f = EP.lanes.length > 2 ? T[li % T.length] * (li >= T.length ? 2 : 1) : T[(step + li + k) % T.length] * (n.lanes.length > 1 && k === 1 ? 1 : 1)
      lead(n.t, f, n.lanes.length > 1 ? 0.38 : 0.5, n.tall ? 0.4 : 0.24)
    })
    if (n.tall && n.beats >= 3) { pad(n.t, T[2] / 2, 0.15, n.len); tick(n.t + n.len, 1760, 0.2) } // 保持的
    else if (n.tall && !n.def.full) lead(n.t + n.len, T[0] / 2, 0.26, 0.3) // 放松那一下
  }))
  // 换关：一声上扬的扫频 + 镲
  C.levels.slice(1).forEach((l) => at(l.start - 0.55, () => { sweep(l.start - 0.55, 0.55, M.drums === 'soft' ? 0.1 : 0.22); crash(l.start, M.drums === 'soft' ? 0.1 : 0.2) }))
  // 做完：一串上行的琶音（用这一期的调和音色）
  const fin = CH[0]; const up4 = [fin.tones[0], fin.tones[1], fin.tones[2], fin.tones[0] * 2]
  at(C.END, () => {
    crash(C.END, 0.26)
    up4.forEach((f, i) => lead(C.END + i * 0.11, f, 0.5, 1.6))
    pad(C.END, fin.tones[0] / 4, 0.12, 2.2); pad(C.END, fin.tones[2] / 4, 0.08, 2.2)
  })
  at(STAMP_AT, () => { // 盖章那一下
    kick(STAMP_AT, 0.6)
    ;[up4[2], up4[3]].forEach((f, i) => lead(STAMP_AT + i * 0.12, f, 0.28, 1.2))
    pad(STAMP_AT, fin.tones[0] / 4, 0.07, TOTAL - STAMP_AT - 0.5); pad(STAMP_AT, fin.tones[1] / 4, 0.05, TOTAL - STAMP_AT - 0.5)
  })
  // 女声播报：直接进总线，不跟着配乐一起被压低
  const said = await loadVoice(ac)
  said.forEach((v) => {
    const src = ac.createBufferSource(); src.buffer = v.buf; const gn = ac.createGain(); gn.gain.value = v.gain; src.connect(gn); gn.connect(out); src.start(v.start, v.off, v.dur)
    master.gain.setTargetAtTime(0.4, Math.max(0, v.start - 0.1), 0.04); master.gain.setTargetAtTime(1, v.start + v.dur, 0.12)
  })
  VOICE_LOG = said.map((v) => `${v.start.toFixed(1)}s「${v.text}」`).join(' ')
  jobs.sort((a, b) => a[0] - b[0])
  const WIN = 2; let k = 0
  const runUntil = (T) => { while (k < jobs.length && jobs[k][0] < T) jobs[k++][1]() }
  runUntil(WIN)
  for (let w = WIN; w < TOTAL - 0.2; w += WIN) ac.suspend(w - 0.1).then(() => { runUntil(w + WIN); ac.resume() })
  return ac.startRendering()
}
