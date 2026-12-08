/**
 * rembg 自建服务抠图
 * POST {REMBG_URL}/api/remove  multipart file
 * 查询参数：model / a / af / ab / ae
 */
const { getRecognizeConfig } = require('../recognize-config')
const { request, buildMultipart } = require('../http-util')

function normalizeBase64(input) {
  const raw = String(input || '')
  const idx = raw.indexOf('base64,')
  return idx >= 0 ? raw.slice(idx + 7) : raw
}

/** 精修模型；none/off/空 表示不精修 */
function refineModelName() {
  const m = String(getRecognizeConfig().rembg.refineModel || '').trim()
  return /^(none|off|false|0)?$/i.test(m) ? '' : m
}

/**
 * stage：
 * - quick：快模型粗抠，让服务端别原地兜底（fallback=0），没把握时回 uncertain，由小程序后台再要精修
 * - refine：直接用精细模型
 * - 空：老逻辑，快模型 + 服务端同步兜底
 */
function getRembgEndpoint(stage = '') {
  const { rembg } = getRecognizeConfig()
  const base = String(rembg.url || '').trim().replace(/\/$/, '')
  if (!base) {
    const err = new Error('未配置 REMBG_URL（例如 http://your-vps-ip:7000）')
    err.code = 'NO_REMBG_URL'
    throw err
  }
  const model = stage === 'refine' ? refineModelName() : String(rembg.model || 'u2netp').trim()
  let endpoint = base.indexOf('/api/remove') >= 0 ? base.split('?')[0] : `${base}/api/remove`
  const qs = []
  if (model) qs.push(`model=${encodeURIComponent(model)}`)
  if (stage === 'quick' && refineModelName()) qs.push('fallback=0')
  // 精修是锦上添花：服务排队时先让给「拍完出贴纸」的请求
  if (stage === 'refine') qs.push('prio=low')
  // scripts/rembg-server.py 支持服务端白边；官方 rembg s 会忽略此参数
  if (rembg.border) qs.push('border=1')
  if (rembg.alphaMatting) {
    qs.push('a=true')
    qs.push(`af=${encodeURIComponent(String(rembg.alphaForeground || 240))}`)
    qs.push(`ab=${encodeURIComponent(String(rembg.alphaBackground || 10))}`)
    qs.push(`ae=${encodeURIComponent(String(rembg.alphaErode || 10))}`)
  }
  if (qs.length) endpoint += `?${qs.join('&')}`
  return endpoint
}

async function matting({ imageBase64, stage = '' } = {}) {
  const started = Date.now()
  const b64 = normalizeBase64(imageBase64)
  if (!b64) {
    return { ok: false, code: 'NO_IMAGE', message: '缺少图片', provider: 'rembg' }
  }
  if (stage === 'refine' && !refineModelName()) {
    return { ok: false, code: 'NO_REFINE', message: '未开启精修', provider: 'rembg' }
  }

  const endpoint = getRembgEndpoint(stage)
  // 粗抠没把握 → 告诉小程序可以后台精修（只有 scripts/rembg-server.py 会给这个标记）
  const refineHint = (uncertain) =>
    stage === 'quick' && uncertain && refineModelName()
      ? { uncertain: true, refineModel: refineModelName() }
      : { uncertain: false, refineModel: '' }
  const buffer = Buffer.from(b64, 'base64')
  const { boundary, body } = buildMultipart(
    {},
    {
      name: 'file',
      filename: 'cat.jpg',
      contentType: 'image/jpeg',
      buffer
    }
  )

  // 云函数整体 60 秒超时：粗抠给 25 秒，剩下的时间留给兜底厂商；精修在后台，可以多等一会
  const res = await request(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      Accept: 'image/png',
      ...(getRecognizeConfig().rembg.token ? { 'X-Rembg-Token': getRecognizeConfig().rembg.token } : {})
    },
    body,
    timeoutMs: stage === 'refine' ? 50000 : 25000
  })

  if (res.statusCode === 503 || res.statusCode === 429) {
    return {
      ok: false,
      code: 'BUSY',
      message: '抠图服务有点忙',
      provider: 'rembg',
      timing: [`rembg busy: ${Date.now() - started}ms`]
    }
  }

  if (res.statusCode >= 400) {
    return {
      ok: false,
      code: 'REMBG_ERROR',
      message: `rembg HTTP ${res.statusCode}: ${(res.text || '').slice(0, 200)}`,
      provider: 'rembg',
      timing: [`rembg: ${Date.now() - started}ms`]
    }
  }

  if (res.json && res.json.image) {
    return {
      ok: true,
      provider: 'rembg',
      imageBase64: normalizeBase64(res.json.image),
      bordered: !!res.json.bordered,
      ...refineHint(!!res.json.uncertain),
      mime: 'image/png',
      timing: [`rembg: ${Date.now() - started}ms`]
    }
  }

  if (!res.buffer || res.buffer.length < 100) {
    return {
      ok: false,
      code: 'REMBG_ERROR',
      message: 'rembg 未返回有效图片',
      provider: 'rembg',
      timing: [`rembg: ${Date.now() - started}ms`]
    }
  }

  const isPng =
    res.buffer[0] === 0x89 &&
    res.buffer[1] === 0x50 &&
    res.buffer[2] === 0x4e &&
    res.buffer[3] === 0x47
  if (!isPng) {
    return {
      ok: false,
      code: 'REMBG_ERROR',
      message: `rembg 返回非 PNG：${res.text.slice(0, 120)}`,
      provider: 'rembg',
      timing: [`rembg: ${Date.now() - started}ms`]
    }
  }

  return {
    ok: true,
    provider: 'rembg',
    imageBase64: res.buffer.toString('base64'),
    bordered: String((res.headers || {})['x-rembg-bordered'] || '') === '1',
    ...refineHint(String((res.headers || {})['x-rembg-uncertain'] || '') === '1'),
    mime: 'image/png',
    timing: [`rembg: ${Date.now() - started}ms`]
  }
}

module.exports = {
  matting,
  provider: 'rembg'
}
