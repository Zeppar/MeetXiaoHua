/**
 * 用微信开发者工具自动化截真机模拟器界面
 * 先确保：cli auto --project ... --auto-port 9420 --port 28568 已开着
 */
const path = require('path')
const fs = require('fs')
const { spawn } = require('child_process')
const automator = require('miniprogram-automator')

const PROJECT = path.resolve(__dirname, '../..')
const OUT = path.resolve(PROJECT, 'exports/feature-shots')
const CLI = process.env.WX_CLI || 'C:\\wxdevtool\\cli.bat'
const IDE_PORT = Number(process.env.WX_IDE_PORT || 28568)
const AUTO_PORT = Number(process.env.WX_AUTO_PORT || 9420)

const PAGES = [
  { id: 'home', tab: '/pages/home/home', file: 'feat-home' },
  { id: 'album', tab: '/pages/album/album', file: 'feat-album' },
  { id: 'room', tab: '/pages/room/room', file: 'feat-room' },
  { id: 'profile', tab: '/pages/profile/profile', file: 'feat-share' },
  { id: 'camera', nav: '/pages/camera/camera', file: 'feat-camera' },
  { id: 'map', nav: '/pages/map/map', file: 'feat-map' },
  { id: 'memory', nav: '/pages/memory/memory', file: 'feat-memory' },
  { id: 'visit', nav: '/pages/visit-log/visit-log', file: 'feat-visit' },
  { id: 'friends', nav: '/pages/cat-friends/cat-friends', file: 'feat-friends' },
  { id: 'detail', nav: '/pages/card-detail/card-detail', file: 'feat-detail' }
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function ensureIdeStatusOn() {
  // best-effort; ignore failures
  try {
    const base = path.join(process.env.LOCALAPPDATA || '', '微信开发者工具', 'User Data')
    if (!fs.existsSync(base)) return
    for (const id of fs.readdirSync(base)) {
      const dir = path.join(base, id, 'Default')
      if (!fs.existsSync(dir)) continue
      fs.writeFileSync(path.join(dir, '.ide-status'), 'On')
      fs.writeFileSync(path.join(dir, '.ide'), String(IDE_PORT))
      fs.writeFileSync(path.join(dir, '.cli'), String(IDE_PORT))
    }
  } catch (e) {
    console.warn('[warn] ensureIdeStatusOn', e.message)
  }
}

async function startAuto() {
  ensureIdeStatusOn()
  return new Promise((resolve, reject) => {
    const args = [
      'auto',
      '--project',
      PROJECT,
      '--auto-port',
      String(AUTO_PORT),
      '--trust-project',
      '--port',
      String(IDE_PORT),
      '--lang',
      'zh'
    ]
    console.log('[auto]', CLI, args.join(' '))
    const child = spawn(CLI, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      shell: true
    })
    let buf = ''
    const onData = (d) => {
      const s = String(d)
      buf += s
      process.stdout.write(s)
      if (/ws:\/\/127\.0\.0\.1:\d+|自动化/.test(buf) || buf.includes(String(AUTO_PORT))) {
        // keep process alive; resolve once port likely ready
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code && code !== 0) reject(new Error(`cli auto exited ${code}\n${buf}`))
    })
    // give IDE time to open automation
    setTimeout(() => resolve(child), 25000)
  })
}

async function connectWithRetry(times = 30) {
  let last
  for (let i = 0; i < times; i++) {
    try {
      const mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${AUTO_PORT}` })
      console.log('[capture] connected', AUTO_PORT)
      return mp
    } catch (e) {
      last = e
      console.log('[capture] wait auto…', i + 1)
      await sleep(2000)
    }
  }
  throw last || new Error('connect timeout')
}

async function shot(miniProgram, fileBase) {
  const png = path.join(OUT, `${fileBase}.png`)
  const jpg = path.join(OUT, `${fileBase}.jpg`)
  await sleep(1200)
  await miniProgram.screenshot({ path: png })
  fs.copyFileSync(png, jpg)
  console.log('[ok]', fileBase)
}

async function go(miniProgram, item) {
  if (item.tab) {
    await miniProgram.switchTab(item.tab)
  } else {
    try {
      await miniProgram.navigateTo(item.nav)
    } catch (e) {
      await miniProgram.redirectTo(item.nav)
    }
  }
  await sleep(1600)
}

async function main() {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true })
  console.log('[capture] cli=', CLI, 'ide=', IDE_PORT, 'auto=', AUTO_PORT)

  let autoChild = null
  let miniProgram
  try {
    miniProgram = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${AUTO_PORT}` })
    console.log('[capture] already connected')
  } catch (_) {
    autoChild = await startAuto()
    miniProgram = await connectWithRetry(40)
  }

  try {
    for (const item of PAGES) {
      console.log('[page]', item.id)
      try {
        await go(miniProgram, item)
        await shot(miniProgram, item.file)
        if (!item.tab) {
          try {
            await miniProgram.navigateBack()
            await sleep(500)
          } catch (_) {}
        }
      } catch (err) {
        console.warn('[fail]', item.id, err && err.message ? err.message : err)
      }
    }
    console.log('[done]', OUT)
  } finally {
    try {
      await miniProgram.disconnect()
    } catch (_) {}
    if (autoChild && !autoChild.killed) {
      try {
        autoChild.kill()
      } catch (_) {}
    }
  }
}

main().catch((e) => {
  console.error('[fatal]', e)
  process.exit(1)
})
