"""原创配乐：按分镜时间轴生成一段简单的钢琴曲（程序合成的音色，没有版权问题）。
段落安排在 storyboard.js 的 MUSIC 里改；和弦、节奏在下面的 PROG / BPM 里改。
用法：python music.py build/timeline.json build/music.wav
"""
import json, sys, math
import numpy as np
from scipy.signal import fftconvolve
from scipy.io import wavfile

SR = 48000
doc = json.load(open(sys.argv[1], encoding='utf-8'))
TOTAL = doc['total']
START = {s['id']: s['start'] for s in doc['shots']}

# —— 段落：从哪个镜头开始用什么风格 ——
PLAN = [tuple(x) for x in doc['music']]  # 来自 storyboard.js 的 MUSIC
STYLE_VOL = {'silent': 0, 'stop': 0, 'hush': 0.26, 'intro': 0.55, 'gentle': 0.7, 'rain': 0.45, 'lift': 0.85, 'light': 0.72,
             'tender': 0.66, 'hope': 0.6, 'sparse': 0.42, 'rewind': 0.95, 'finale': 0.88, 'resolve': 0.8}
PROG = {
    'intro': ['Am', 'F', 'C', 'G'], 'gentle': ['Am', 'F', 'C', 'G'], 'rain': ['Am', 'Em', 'F', 'Em'],
    'lift': ['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'], 'light': ['C', 'G', 'Am', 'F'], 'tender': ['F', 'C', 'Dm', 'G'],
    'hope': ['C', 'Am', 'F', 'G'], 'sparse': ['Am', 'F'], 'hush': ['Am', 'F'], 'rewind': ['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'], 'finale': ['F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'C'], 'resolve': ['F', 'C', 'F', 'C'],
}
CHORD = {  # (和弦音, 低音)
    'Am': ([57, 60, 64], 45), 'F': ([53, 57, 60], 41), 'C': ([55, 60, 64], 48), 'G': ([55, 59, 62], 43),
    'Em': ([52, 55, 59], 40), 'Dm': ([50, 53, 57], 38),
}
BPM = 66
BEAT = 60 / BPM
BAR = BEAT * 4


def style_at(t):
    cur = 'silent'
    for sid, st in PLAN:
        if START[sid] <= t + 1e-6:
            cur = st
    return cur


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def piano(m, dur, vel):
    """简单的钢琴音色：带一点非谐和的泛音，高音衰减快"""
    f = hz(m)
    L = min(dur + 1.4, 4.0)
    t = np.arange(int(L * SR)) / SR
    out = np.zeros_like(t)
    for k in range(1, 8):
        fk = k * f * math.sqrt(1 + 0.00035 * k * k)
        if fk > SR / 2.2:
            break
        a = (1 / k ** 1.6) * (1.0 if k == 1 else 0.8)
        d = 0.55 + 0.45 * k + f / 900
        out += a * np.sin(2 * np.pi * fk * t + 0.3 * k) * np.exp(-t * d)
    out *= 1 - np.exp(-t / 0.005)
    rel = t > dur
    out[rel] *= np.exp(-(t[rel] - dur) / 0.35)
    return out * vel


N = int(math.ceil(TOTAL * SR)) + SR * 4
L = np.zeros(N)
R = np.zeros(N)
rng = np.random.default_rng(7)


def put(m, at, dur, vel):
    if at < 0 or at >= TOTAL:
        return
    s = piano(m, dur, vel * (0.92 + 0.16 * rng.random()))
    i = int(at * SR)
    j = min(N, i + len(s))
    pan = max(-0.6, min(0.6, (m - 62) / 36))
    L[i:j] += s[: j - i] * (1 - pan) * 0.5
    R[i:j] += s[: j - i] * (1 + pan) * 0.5


melody = 76
bar = 0
t = 0.0
while t < TOTAL:
    st = style_at(t + 0.01)
    if st != 'silent':
        prog = PROG[st]
        name = prog[bar % len(prog)]
        tones, bass = CHORD[name]
        ext = tones + [x + 12 for x in tones]
        if st in ('gentle', 'hope', 'finale', 'lift', 'rewind'):
            put(bass, t, BAR * 0.95, 0.5)
            for i, k in enumerate([0, 1, 2, 3, 4, 3, 2, 1]):
                put(ext[k], t + i * BEAT / 2, BEAT * 0.9, 0.26 if i else 0.32)
        elif st == 'light':
            put(bass + 12, t, BAR * 0.9, 0.42)
            for i, k in enumerate([0, 2, 4, 2, 3, 2, 5, 2]):
                put(ext[k], t + i * BEAT / 2, BEAT * 0.6, 0.24)
        elif st == 'tender':
            put(bass, t, BAR, 0.45)
            for i, k in enumerate([0, 1, 2, 4]):
                put(ext[k], t + i * BEAT, BEAT * 1.6, 0.28)
        elif st == 'rain':
            put(bass, t, BAR, 0.42)
            put(ext[1], t + BEAT * 1.5, BEAT * 1.4, 0.2)
            put(ext[2], t + BEAT * 3, BEAT * 1.2, 0.18)
        elif st == 'hush':
            if bar % 2 == 0:
                put(tones[-1] + 12, t + BEAT, BEAT * 3, 0.18)
        elif st == 'sparse':
            if bar % 2 == 0:
                put(bass, t, BAR * 1.6, 0.36)
            put(tones[-1] + 12, t + BEAT, BEAT * 2.5, 0.2)
        elif st == 'intro':
            put(tones[0] + 12, t, BEAT * 2.2, 0.24)
            put(tones[2] + 12, t + BEAT * 2, BEAT * 2.2, 0.2)
        elif st == 'resolve':
            put(bass, t, BAR * 1.3, 0.45)
            for i, m in enumerate(tones):
                put(m + 12, t + i * 0.12, BAR * 1.2, 0.24)
        # 旋律：情绪段落里在第 1、3 拍放一个高音，尽量走级进
        if st in ('lift', 'finale', 'tender', 'hope', 'rewind'):
            for beat in ((0, 2) if st in ('lift', 'finale', 'rewind') else (0,)):
                cands = [x + 12 * o for x in tones for o in (1, 2) if 69 <= x + 12 * o <= 86]
                melody = min(cands, key=lambda x: abs(x - melody) + rng.random() * 3)
                put(melody, t + beat * BEAT, BEAT * 1.9, 0.34 if st in ('lift', 'finale', 'rewind') else 0.28)
    bar += 1
    t += BAR

# —— 混响 ——
irl = int(2.6 * SR)
ti = np.arange(irl) / SR
def ir(seed):
    n = np.random.default_rng(seed).standard_normal(irl) * np.exp(-ti / 0.75)
    n = np.convolve(n, np.ones(24) / 24, mode='same')  # 去掉刺耳的高频
    return n / np.sqrt((n ** 2).sum())
L = L + 0.32 * fftconvolve(L, ir(1))[:N]
R = R + 0.32 * fftconvolve(R, ir(2))[:N]

# —— 倒带段：把这一段整个倒过来（倒放的钢琴是「吸进来」的声音），两头各留 0.3 秒交叉过渡 ——
for idx, (sid, st) in enumerate(PLAN):
    if st != 'rewind':
        continue
    a = int(START[sid] * SR)
    b = int((START[PLAN[idx + 1][0]] if idx + 1 < len(PLAN) else TOTAL) * SR)
    x = int(0.3 * SR)
    for ch in (L, R):
        seg = ch[a:b][::-1].copy()
        ramp = np.ones(len(seg))
        ramp[:x] = np.linspace(0, 1, x)
        ramp[-x:] = np.linspace(1, 0, x)
        ch[a:b] = ch[a:b] * (1 - ramp) + seg * ramp

# —— 段落音量（平滑），结尾淡出 ——
times = np.arange(N) / SR
step = 0.05
grid = np.arange(0, N / SR, step)
vol = np.array([STYLE_VOL[style_at(x)] for x in grid])
k = int(1.6 / step)
vol = np.convolve(np.pad(vol, (k, k), mode='edge'), np.ones(k) / k, mode='same')[k:-k]
# 镜 24（小花得猫瘟）前要干净地停下：提前 0.6 秒拉到 0
# 进入静音段时要干净地停下：在静音段开始前 0.6 秒拉到 0
for idx, (sid, st) in enumerate(PLAN):
    if st not in ('silent', 'stop') or idx == 0:
        continue
    a = START[sid]
    b = START[PLAN[idx + 1][0]] if idx + 1 < len(PLAN) else TOTAL
    m = (grid > a - 0.6) & (grid < b)
    fall = 0.05 if st == 'stop' else 0.6  # stop：戛然而止
    vol[m] = np.minimum(vol[m], np.clip((a - grid[m]) / fall, 0, 1))
env = np.interp(times, grid, vol)
env *= np.clip((TOTAL - times) / 4.5, 0, 1)
env *= np.clip(times / 1.5, 0, 1)  # 开头 1.5 秒淡入
# 倒带段越来越强，最后一下最响，紧接着 stop
for idx, (sid, st) in enumerate(PLAN):
    if st == 'rewind':
        a = START[sid]
        b = START[PLAN[idx + 1][0]] if idx + 1 < len(PLAN) else TOTAL
        m = (times >= a) & (times < b)
        env[m] *= 0.35 + 0.9 * ((times[m] - a) / max(0.1, b - a)) ** 1.4
L *= env
R *= env
L = L[: int(TOTAL * SR)]
R = R[: int(TOTAL * SR)]
peak = max(np.abs(L).max(), np.abs(R).max())
L, R = L / peak * 0.8, R / peak * 0.8
wavfile.write(sys.argv[2], SR, (np.stack([L, R], 1) * 32767).astype(np.int16))
print('  配乐 %.1f 秒' % (len(L) / SR))
