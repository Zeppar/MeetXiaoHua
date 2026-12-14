// 最小 MP4 封装：一条 H.264 视频轨 +（可选）一条 AAC 音轨，样本整块放进 mdat，moov 放最后
function u32(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255] }
function u16(n) { return [(n >>> 8) & 255, n & 255] }
function str(s) { return [...s].map((c) => c.charCodeAt(0)) }
// 拼接：参数可以是普通数组或 Uint8Array，一律复制进一个新的 Uint8Array（不用展开，帧数再多也不会爆栈）
function box(type, ...parts) {
  let len = 8
  for (const p of parts) len += p.length
  const out = new Uint8Array(len)
  out.set(u32(len), 0); out.set(str(type), 4)
  let o = 8
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
function u32s(list) { const b = new Uint8Array(list.length * 4); const dv = new DataView(b.buffer); list.forEach((v, i) => dv.setUint32(i * 4, v)); return b }
function full(type, version, flags, ...parts) { return box(type, [version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255], ...parts) }
const MATRIX = [...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)]

function stbl(entry, samples, delta, offset, syncs) {
  const parts = [
    full('stsd', 0, 0, u32(1), entry),
    full('stts', 0, 0, u32(1), u32(samples.length), u32(delta)),
  ]
  if (syncs) parts.push(full('stss', 0, 0, u32(syncs.length), u32s(syncs)))
  parts.push(full('stsc', 0, 0, u32(1), u32(1), u32(samples.length), u32(1)))
  parts.push(full('stsz', 0, 0, u32(0), u32(samples.length), u32s(samples.map((s) => s.byteLength))))
  parts.push(full('stco', 0, 0, u32(1), u32(offset)))
  return box('stbl', ...parts)
}

function trak({ id, kind, timescale, duration, movieDuration, entry, samples, delta, offset, syncs, width, height }) {
  const video = kind === 'vide'
  const tkhd = full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(movieDuration), u32(0), u32(0), u16(0), u16(0), u16(video ? 0 : 0x0100), u16(0), MATRIX,
    u32(video ? width << 16 : 0), u32(video ? height << 16 : 0))
  const mdhd = full('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u16(0x55c4), u16(0))
  const hdlr = full('hdlr', 0, 0, u32(0), str(kind), u32(0), u32(0), u32(0), str(video ? 'VideoHandler' : 'SoundHandler'), [0])
  const head = video ? full('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)) : full('smhd', 0, 0, u16(0), u16(0))
  const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)))
  return box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', head, dinf, stbl(entry, samples, delta, offset, syncs))))
}

function avc1Entry(width, height, avcC) {
  return box('avc1', [0, 0, 0, 0, 0, 0], u16(1), u16(0), u16(0), u32(0), u32(0), u32(0), u16(width), u16(height), u32(0x00480000), u32(0x00480000), u32(0), u16(1),
    new Array(32).fill(0), u16(0x0018), u16(0xffff), box('avcC', new Uint8Array(avcC)))
}

function descr(tag, bytes) { return [tag, 0x80, 0x80, 0x80, bytes.length, ...bytes] }
function mp4aEntry(channels, sampleRate, asc) {
  const dsi = descr(5, [...new Uint8Array(asc)])
  const dcd = descr(4, [0x40, 0x15, 0, 0, 0, ...u32(128000), ...u32(128000), ...dsi])
  const esd = descr(3, [...u16(2), 0, ...dcd, ...descr(6, [2])])
  return box('mp4a', [0, 0, 0, 0, 0, 0], u16(1), u32(0), u32(0), u16(channels), u16(16), u16(0), u16(0), u32(sampleRate << 16), full('esds', 0, 0, esd))
}

/**
 * video: { width, height, fps, avcC, samples: Uint8Array[], keys: bool[] }
 * audio: { sampleRate, channels, asc, samples: Uint8Array[] } | null
 * 返回 Blob
 */
function muxMp4(video, audio) {
  const ftyp = box('ftyp', str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41'))
  const vBytes = video.samples.reduce((n, s) => n + s.byteLength, 0)
  const aBytes = audio ? audio.samples.reduce((n, s) => n + s.byteLength, 0) : 0
  const mdatHeader = [...u32(8 + vBytes + aBytes), ...str('mdat')]
  const vOffset = ftyp.length + 8; const aOffset = vOffset + vBytes
  const vTimescale = video.fps * 1000; const vDelta = 1000
  const vDur = video.samples.length * vDelta
  const movieDuration = Math.round((video.samples.length / video.fps) * 1000)
  const syncs = []; video.keys.forEach((k, i) => k && syncs.push(i + 1))
  const traks = [trak({ id: 1, kind: 'vide', timescale: vTimescale, duration: vDur, movieDuration, entry: avc1Entry(video.width, video.height, video.avcC),
    samples: video.samples, delta: vDelta, offset: vOffset, syncs, width: video.width, height: video.height })]
  if (audio) {
    traks.push(trak({ id: 2, kind: 'soun', timescale: audio.sampleRate, duration: audio.samples.length * 1024, movieDuration,
      entry: mp4aEntry(audio.channels, audio.sampleRate, audio.asc), samples: audio.samples, delta: 1024, offset: aOffset }))
  }
  const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieDuration), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), MATRIX, new Array(24).fill(0), u32(traks.length + 1))
  const moov = box('moov', mvhd, ...traks)
  return new Blob([new Uint8Array(ftyp), new Uint8Array(mdatHeader), ...video.samples, ...(audio ? audio.samples : []), new Uint8Array(moov)], { type: 'video/mp4' })
}

/** 只有一条 AAC 音轨的 .m4a */
function muxM4a(audio) {
  const ftyp = box('ftyp', str('M4A '), u32(512), str('M4A '), str('mp42'), str('isom'))
  const bytes = audio.samples.reduce((n, s) => n + s.byteLength, 0)
  const mdatHeader = [...u32(8 + bytes), ...str('mdat')]
  const offset = ftyp.length + 8
  const movieDuration = Math.round((audio.samples.length * 1024 / audio.sampleRate) * 1000)
  const t = trak({ id: 1, kind: 'soun', timescale: audio.sampleRate, duration: audio.samples.length * 1024, movieDuration,
    entry: mp4aEntry(audio.channels, audio.sampleRate, audio.asc), samples: audio.samples, delta: 1024, offset })
  const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieDuration), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), MATRIX, new Array(24).fill(0), u32(2))
  return new Blob([new Uint8Array(ftyp), new Uint8Array(mdatHeader), ...audio.samples, new Uint8Array(box('moov', mvhd, t))], { type: 'audio/mp4' })
}
