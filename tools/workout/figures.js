// 小人：每一期用 EP.figure = { type, mode } 选一种。
// 传进来的 s.a 是每条轨道做到了多少（0 放松，1 到位），s.c 是其中最大的一个，s.breath 是呼吸鼓起了多少。
// 坐标原点在地面正中（画面 545, 1622），往上是负数；可用高度大约 360。
const GRAYL = '#BDB9AD', FAR = '#7C796F', SKIN = '#F3F1EA'
function fgBegin(scale = 1) { g.save(); g.translate(545, 1622); g.scale(scale, scale); g.lineCap = 'round'; g.lineJoin = 'round' }
function ln(pts, color, lw) { g.strokeStyle = color; g.lineWidth = lw; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.stroke() }
function dot(x, y, r, fill, stroke, lw) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); if (fill) { g.fillStyle = fill; g.fill() } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke() } }
function arrow(x, y, dx, dy, alpha, size = 13, lw = 8) {
  if (alpha <= 0.02) return
  const L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, ex = x + dx, ey = y + dy
  g.save(); g.globalAlpha *= clamp(alpha); g.strokeStyle = AC; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round'
  g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey)
  g.moveTo(ex - ux * size - uy * size, ey - uy * size + ux * size); g.lineTo(ex, ey); g.lineTo(ex - ux * size + uy * size, ey - uy * size - ux * size)
  g.stroke(); g.restore()
}
const tint = (k) => mix('#FFFFFF', AC, k)

const FIGURES = {
  // 侧面坐在工位上。mode：belly 收腹 / breath 呼吸 / pelvic 提肛 / chin 收下巴 / knee 抬膝 / heel 踮脚 / toe 勾脚 / kick 踢小腿
  side(s, o) {
    const m = o.mode, c = s.c
    const legMode = ['knee', 'heel', 'toe', 'kick'].includes(m)
    const up = m === 'belly' ? 7 * c : m === 'pelvic' ? 5 * c : 0
    fgBegin()
    ln([[-270, 0], [290, 0]], GRAYL, 5)
    ln([[-168, -265], [-162, -112], [-28, -112]], GRAYL, 5); ln([[-150, -112], [-150, 0]], GRAYL, 5); ln([[-40, -112], [-40, 0]], GRAYL, 5)
    ln([[8, -200], [262, -200]], GRAYL, 5); ln([[244, -200], [244, 0]], GRAYL, 5)
    ln([[52, -207], [140, -207], [172, -296]], INK, 7)
    // 腿：远处那条是左腿（灰一点、脚往前错开），近处是右腿
    const leg = (dx, base, lw, u) => {
      const hip = [-92, -128]
      let knee = [26 + dx, -128], ank = [32 + dx, -10], toe = [80 + dx, -6]
      if (m === 'knee') { const th = u * 0.36; knee = [hip[0] + (118 + dx) * Math.cos(th), hip[1] - (118 + dx) * Math.sin(th)]; ank = [knee[0] + 6, knee[1] + 118]; toe = [ank[0] + 47, ank[1] + 4 + 8 * u] }
      if (m === 'heel') { ank = [32 + dx + 5 * u, -10 - 36 * u]; knee = [26 + dx, -128 - 30 * u] }
      if (m === 'toe') { const ph = u * 0.72; toe = [ank[0] + 48 * Math.cos(ph), ank[1] + 4 - 48 * Math.sin(ph)] }
      if (m === 'kick') { const al = 0.05 + u * 1.22; ank = [knee[0] + 118 * Math.sin(al), knee[1] + 118 * Math.cos(al)]; toe = [ank[0] + 48 * Math.cos(al), ank[1] - 48 * Math.sin(al)] }
      ln([hip, knee, ank, toe], mix(base, AC, u), lw)
      if (m === 'knee') arrow(ank[0] + 74, ank[1] + 2, 0, -34, u)
      if (m === 'heel') arrow(ank[0] - 30, -4, 0, -32, u)
      if (m === 'toe') arrow(toe[0] + 36, -2, 0, -36, u)
      if (m === 'kick') arrow(toe[0] + 14, toe[1] + 6, 22, -26, u)
    }
    leg(20, FAR, 10, legMode ? s.a[0] : 0)
    leg(0, INK, 11, legMode ? s.a[1] : 0)
    // 躯干
    const bx = m === 'belly' ? lerp(-2, -72, c) : m === 'breath' ? lerp(-58, 8, s.breath) : -40
    g.beginPath(); g.moveTo(-110, -250 - up); g.quadraticCurveTo(-88, -278 - up, -64, -250 - up)
    g.quadraticCurveTo(bx, -170, -62, -128); g.lineTo(-112, -128); g.closePath()
    g.fillStyle = tint(m === 'belly' ? 0.38 * c : m === 'breath' ? 0.32 * s.breath : 0); g.fill(); g.strokeStyle = INK; g.lineWidth = 10; g.stroke()
    if (m === 'pelvic' && c > 0.02) { // 提肛：座位上一圈光，身体里两个往上的箭头
      g.save(); g.globalAlpha = c
      g.fillStyle = rgba(AC, 0.4); g.beginPath(); g.ellipse(-88, -120, 52, 11, 0, 0, Math.PI * 2); g.fill()
      for (const y of [-150, -178]) ln([[-102, y - 14 * c + 12], [-88, y - 14 * c], [-74, y - 14 * c + 12]], AC, 7)
      g.restore()
    }
    // 头：收下巴时从前探的位置往后收
    const hx = m === 'chin' ? lerp(-62, -92, c) : -84
    if (m === 'chin') ln([[-88, -266], [hx - 2, -284]], INK, 10)
    dot(hx, -316 - up, 37, SKIN, INK, 10); dot(hx + 22, -320 - up, 4.5, INK)
    if (m === 'chin') { arrow(hx + 86, -312, -36, 0, c); if (c > 0.3) { g.save(); g.globalAlpha = c; g.strokeStyle = INK; g.lineWidth = 5; g.beginPath(); g.arc(hx + 8, -288, 15, 0.25, 1.35); g.stroke(); g.restore() } }
    // 手臂搭在键盘上
    ln([[-88, -238 - up], [-44, -186], [56, -212]], INK, 11)
    if (m === 'belly') arrow(lerp(52, 26, c), -160, -34, 0, c)
    if (m === 'breath' && s.last && s.last.def.ramp !== 'hold') { const out = s.last.def.ramp === 'in'; arrow(out ? 4 + 22 * s.breath : 60 - 22 * (1 - s.breath), -160, out ? 30 : -30, 0, 0.9) }
    g.restore()
  },

  // 坐站：a[0] 站起，a[1] 悬停（半蹲着不坐实）
  sitstand(s) {
    const u = clamp(s.a[0] + 0.4 * s.a[1]); const e = ease(u)
    fgBegin(0.78)
    ln([[-330, 0], [340, 0]], GRAYL, 6)
    ln([[-190, -290], [-184, -122], [-30, -122]], GRAYL, 6); ln([[-170, -122], [-170, 0]], GRAYL, 6); ln([[-44, -122], [-44, 0]], GRAYL, 6)
    const A = [40, -12], T = [94, -8], H = [lerp(-84, 34, e), lerp(-138, -246, e)], L = 118
    const dx = A[0] - H[0], dy = A[1] - H[1], d = Math.min(Math.hypot(dx, dy), 2 * L - 0.5)
    const hh = Math.sqrt(Math.max(0, L * L - d * d / 4)); let px = dy / d, py = -dx / d; if (px < 0) { px = -px; py = -py }
    const K = [(H[0] + A[0]) / 2 + px * hh, (H[1] + A[1]) / 2 + py * hh]
    const lean = Math.sin(Math.PI * e) * 0.46
    const Sh = [H[0] + 132 * Math.sin(lean), H[1] - 132 * Math.cos(lean)]
    const Hd = [Sh[0] + 50 * Math.sin(lean), Sh[1] - 50 * Math.cos(lean)]
    ln([H, K, A, T], mix(INK, AC, u * 0.9), 14)
    ln([H, Sh], INK, 62); ln([H, Sh], tint(0.3 * u), 40)
    dot(Hd[0], Hd[1], 44, SKIN, INK, 12); dot(Hd[0] + 26, Hd[1] - 4, 5.5, INK)
    const hand = [lerp(K[0], H[0], 0.3), lerp(K[1], H[1], 0.3) - 12]
    ln([[Sh[0], Sh[1] + 16], [(Sh[0] + hand[0]) / 2 - 22, (Sh[1] + hand[1]) / 2 + 14], hand], INK, 13)
    arrow(200, -120, 0, -70 * (0.3 + 0.7 * u), u, 18, 10)
    g.restore()
  },

  // 背面坐在凳子上。mode：blade 夹肩胛骨 / glute 夹臀（a[0] 左臀，a[1] 右臀）
  back(s, o) {
    const c = o.mode === 'blade' ? s.c : 0
    const gl = o.mode === 'glute' ? s.a[0] : 0, gr = o.mode === 'glute' ? s.a[1] : 0
    fgBegin()
    ln([[-270, 0], [270, 0]], GRAYL, 5)
    ln([[-46, -112], [-50, -8], [-74, -4]], INK, 11); ln([[46, -112], [50, -8], [74, -4]], INK, 11)
    ln([[-124, -110], [124, -110]], GRAYL, 7); ln([[-104, -110], [-112, 0]], GRAYL, 5); ln([[104, -110], [112, 0]], GRAYL, 5)
    g.translate(0, -7 * (gl + gr) / 2)
    ;[[-1, gl], [1, gr]].forEach(([sd, u]) => {
      g.beginPath(); g.ellipse(sd * lerp(35, 29, u), -130 - 4 * u, lerp(39, 31, u), lerp(24, 30, u), 0, 0, Math.PI * 2)
      g.fillStyle = tint(0.55 * u); g.fill(); g.strokeStyle = INK; g.lineWidth = 10; g.stroke()
      arrow(sd * 128, -130, -sd * 34, 0, u)
    })
    const sw = 74 + 6 * c, sy = -258 + 5 * c
    g.beginPath(); g.moveTo(-sw, sy); g.quadraticCurveTo(0, sy - 24, sw, sy); g.lineTo(52, -142); g.quadraticCurveTo(0, -130, -52, -142); g.closePath()
    g.fillStyle = '#fff'; g.fill(); g.strokeStyle = INK; g.lineWidth = 10; g.stroke()
    g.save(); g.setLineDash([10, 12]); ln([[0, sy + 8], [0, -150]], GRAYL, 4); g.restore()
    ;[-1, 1].forEach((sd) => { // 肩胛骨
      g.save(); g.translate(sd * lerp(37, 17, c), -208); g.rotate(sd * lerp(0.14, 0.03, c))
      rr(-15, -30, 30, 60, 13); g.fillStyle = tint(o.mode === 'blade' ? 0.12 + 0.55 * c : 0.04); g.fill(); g.strokeStyle = o.mode === 'blade' ? INK : GRAYL; g.lineWidth = 6; g.stroke(); g.restore()
      ln([[sd * sw, sy + 12], [sd * lerp(104, 86, c), -176 - 8 * c], [sd * lerp(90, 74, c), -140]], INK, 11)
      arrow(sd * 160, -208, -sd * 36, 0, c)
    })
    dot(0, -312, 37, SKIN, INK, 10)
    g.strokeStyle = INK; g.lineWidth = 6; g.beginPath(); g.arc(0, -312, 37, Math.PI * 1.12, Math.PI * 1.88); g.stroke()
    g.restore()
  },

  // 正面上半身坐在桌后：a[0] 画面左边的肩，a[1] 右边的肩（照镜子的方向）
  shrug(s) {
    const aL = s.a[0], aR = s.a[1]
    fgBegin()
    ln([[-290, 0], [290, 0]], GRAYL, 5)
    const shL = [-88, -224 - 36 * aL], shR = [88, -224 - 36 * aR]
    ln([[0, -272], [0, -236]], INK, 12)
    g.beginPath(); g.moveTo(shL[0], shL[1]); g.quadraticCurveTo(0, (shL[1] + shR[1]) / 2 - 16, shR[0], shR[1]); g.lineTo(64, -112); g.lineTo(-64, -112); g.closePath()
    g.fillStyle = '#fff'; g.fill(); g.strokeStyle = INK; g.lineWidth = 10; g.stroke()
    dot(0, -306, 38, SKIN, INK, 10); dot(-14, -310, 4.5, INK); dot(14, -310, 4.5, INK)
    g.strokeStyle = INK; g.lineWidth = 5; g.beginPath(); g.arc(0, -296, 12, 0.25, Math.PI - 0.25); g.stroke()
    ;[[shL, -1, aL], [shR, 1, aR]].forEach(([sh, sd, u]) => {
      ln([sh, [sd * 114, -160 - 12 * u], [sd * 56, -122]], INK, 11)
      dot(sh[0], sh[1], 14, tint(u), INK, 8)
      arrow(sd * 150, -196 - 10 * u, 0, -40, u)
    })
    g.fillStyle = '#E9E6DC'; g.fillRect(-246, -116, 492, 116)
    ln([[-250, -116], [250, -116]], GRAYL, 8); ln([[-230, -116], [-230, 0]], GRAYL, 5); ln([[230, -116], [230, 0]], GRAYL, 5)
    rr(150, -150, 34, 34, 6); g.strokeStyle = INK; g.lineWidth = 6; g.stroke(); g.beginPath(); g.arc(186, -133, 10, -1.2, 1.2); g.stroke()
    g.restore()
  },

  // 正面坐在椅子上：膝盖往中间夹
  knees(s) {
    const c = s.c, kx = lerp(76, 25, c)
    fgBegin()
    ln([[-270, 0], [270, 0]], GRAYL, 5)
    rr(-96, -322, 192, 176, 22); g.strokeStyle = GRAYL; g.lineWidth = 5; g.stroke()
    ln([[-118, -146], [118, -146]], GRAYL, 7); ln([[-100, -146], [-106, 0]], GRAYL, 5); ln([[100, -146], [106, 0]], GRAYL, 5)
    g.beginPath(); g.moveTo(-60, -268); g.quadraticCurveTo(0, -288, 60, -268); g.lineTo(50, -156); g.lineTo(-50, -156); g.closePath()
    g.fillStyle = '#fff'; g.fill(); g.strokeStyle = INK; g.lineWidth = 10; g.stroke()
    dot(0, -320, 34, SKIN, INK, 10); dot(-12, -324, 4.5, INK); dot(12, -324, 4.5, INK)
    ;[-1, 1].forEach((sd) => {
      ln([[sd * 36, -154], [sd * kx, -138], [sd * 60, -12], [sd * 84, -6]], mix(INK, AC, c * 0.8), 12)
      dot(sd * kx, -138, 17, tint(c), INK, 8)
      ln([[sd * 60, -262], [sd * 78, -206], [sd * lerp(52, 30, c), -160]], INK, 11)
      arrow(sd * (kx + 84), -138, -sd * 38, 0, c)
    })
    g.restore()
  },

  // 从上往下看的两只脚：a[0] 左脚，a[1] 右脚，脚趾往脚心抓
  feet(s) {
    fgBegin()
    rr(-250, -312, 500, 304, 34); g.fillStyle = 'rgba(0,0,0,0.04)'; g.fill()
    ;[[-1, s.a[0]], [1, s.a[1]]].forEach(([sd, u]) => {
      g.save(); g.translate(sd * 96, -150); g.scale(sd, 1); g.rotate(0.1)
      g.beginPath(); g.moveTo(-44, -40); g.bezierCurveTo(-54, 40, -40, 122, 0, 126); g.bezierCurveTo(40, 122, 48, 40, 50, -30); g.bezierCurveTo(42, -72, -30, -80, -44, -40); g.closePath()
      g.fillStyle = tint(0.25 * u); g.fill(); g.strokeStyle = INK; g.lineWidth = 9; g.stroke()
      if (u > 0.05) { g.save(); g.globalAlpha = u; for (const x of [-22, 0, 22]) { g.strokeStyle = AC; g.lineWidth = 5; g.beginPath(); g.arc(x, -28, 9, Math.PI * 1.15, Math.PI * 1.85); g.stroke() } g.restore() }
      ;[[-30, -92, 17], [-7, -105, 13], [13, -103, 12], [30, -95, 11], [44, -81, 10]].forEach(([x, y, r]) => dot(x * (1 - 0.1 * u), y + 30 * u, r * (1 - 0.12 * u), tint(0.8 * u), INK, 7))
      g.restore()
    })
    g.restore()
  },

  // 一张脸：轨道顺序是 左、下、上、右，眼珠跟着转
  eyes(s) {
    const dx = s.a[3] - s.a[0], dy = s.a[1] - s.a[2], mv = Math.max(Math.abs(dx), Math.abs(dy))
    fgBegin()
    dot(0, -178, 156, SKIN, INK, 10)
    ;[-1, 1].forEach((sd) => {
      g.beginPath(); g.ellipse(sd * 62, -202, 46, 36, 0, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = INK; g.lineWidth = 8; g.stroke()
      dot(sd * 62 + dx * 22, -202 + dy * 16, 17, mix(INK, AC, mv))
      dot(sd * 62 + dx * 22 + 6, -208 + dy * 16, 5, '#fff')
      g.strokeStyle = INK; g.lineWidth = 7; g.beginPath(); g.arc(sd * 62, -214, 62, Math.PI * 1.28, Math.PI * 1.72); g.stroke()
    })
    g.strokeStyle = INK; g.lineWidth = 7; g.beginPath(); g.arc(0, -118, 30, 0.35, Math.PI - 0.35); g.stroke()
    arrow(-176, -202, -40, 0, s.a[0], 15, 9); arrow(176, -202, 40, 0, s.a[3], 15, 9)
    arrow(-226, -160, 0, 40, s.a[1], 15, 9); arrow(226, -160, 0, 40, s.a[1], 15, 9)
    arrow(-226, -240, 0, -40, s.a[2], 15, 9); arrow(226, -240, 0, -40, s.a[2], 15, 9)
    g.restore()
  },

  // 两只手：a[0] 左手，a[1] 右手，握拳 / 张开
  hands(s) {
    fgBegin()
    ln([[-270, 0], [270, 0]], GRAYL, 5)
    ;[[-1, s.a[0]], [1, s.a[1]]].forEach(([sd, u]) => {
      g.save(); g.translate(sd * 112, -64); g.scale(sd, 1)
      rr(-42, 4, 84, 60, 12); g.fillStyle = INK; g.fill()
      rr(-28, -60, 56, 76, 14); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = INK; g.lineWidth = 8; g.stroke()
      ;[[-36, 70], [-12, 86], [12, 80], [36, 60]].forEach(([x, h]) => { const hh = lerp(h, 18, u); rr(x - 11, -150 - hh, 22, hh + 16, 11); g.fillStyle = tint(0.5 * u); g.fill(); g.stroke() })
      rr(-52, -152, 104, 102, 28); g.fillStyle = tint(0.5 * u); g.fill(); g.stroke()
      g.save(); g.translate(-48, -92); g.rotate(lerp(-0.75, 1.15, u)); rr(-11, lerp(-62, -50, u), 22, lerp(70, 58, u), 11); g.fillStyle = tint(0.5 * u); g.fill(); g.stroke(); g.restore()
      g.restore()
    })
    g.restore()
  }
}
