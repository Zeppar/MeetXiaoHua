// 本地小服务 + 无头 Chrome：打开渲染页，接收页面存下来的文件（视频、音频、时间轴）
const http = require('http')
const fs = require('fs')
const path = require('path')
const { spawn, spawnSync } = require('child_process')

const REPO = path.resolve(__dirname, '../..')
const BUILD = path.join(__dirname, 'build')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.json': 'application/json' }

function chromePath() {
  const list = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  const hit = list.find((p) => p && fs.existsSync(p))
  if (!hit) throw new Error('没找到 Chrome。装一个 Chrome，或者用环境变量 CHROME 指定 chrome.exe 的路径')
  return hit
}

/** 打开 tools/video/page/<page>?<query>，等页面 POST /done；页面 POST /save?name= 的内容存进 build/ */
function runPage(page, query = '', { timeout = 1200 } = {}) {
  fs.mkdirSync(BUILD, { recursive: true })
  return new Promise((resolve, reject) => {
    let chrome = null
    let timer = null
    let done = false
    const finish = (err) => {
      if (done) return
      done = true
      clearTimeout(timer)
      server.close()
      // 等 Chrome 真正退出再往下走：下一步马上又要用同一个配置目录，撞上了新的 Chrome 会起不来
      const settle = () => setTimeout(() => (err ? reject(err) : resolve()), 800)
      if (!chrome || chrome.exitCode !== null) return settle()
      const t = setTimeout(settle, 5000)
      chrome.once('exit', () => { clearTimeout(t); settle() })
      try { chrome.kill() } catch (e) { settle() }
    }
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x')
      if (req.method === 'POST') {
        if (u.pathname === '/log') {
          let b = ''
          req.on('data', (d) => (b += d))
          req.on('end', () => { console.log('  ' + b); res.end('ok'); if (b.startsWith('ERR')) finish(new Error(b)) })
          return
        }
        if (u.pathname === '/done') { res.end('ok'); finish(); return }
        const name = (u.searchParams.get('name') || 'out.bin').replace(/\.\./g, '')
        const file = path.join(BUILD, name)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        const ws = fs.createWriteStream(file)
        req.pipe(ws)
        ws.on('finish', () => res.end('ok'))
        return
      }
      const file = path.join(REPO, decodeURIComponent(u.pathname))
      if (!file.startsWith(REPO) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.statusCode = 404; return res.end() }
      const size = fs.statSync(file).size
      res.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream')
      res.setHeader('Accept-Ranges', 'bytes')
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '')
      if (m) {
        const a = m[1] ? +m[1] : size - +m[2]
        const b = m[1] && m[2] ? +m[2] : size - 1
        res.statusCode = 206
        res.setHeader('Content-Range', `bytes ${a}-${b}/${size}`)
        res.setHeader('Content-Length', b - a + 1)
        return fs.createReadStream(file, { start: a, end: b }).pipe(res)
      }
      res.setHeader('Content-Length', size)
      fs.createReadStream(file).pipe(res)
    })
    server.listen(0, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}/tools/video/page/${page}?${query}`
      chrome = spawn(chromePath(), ['--headless=new', ...(process.env.USE_GPU ? [] : ['--disable-gpu']), '--autoplay-policy=no-user-gesture-required',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--user-data-dir=' + path.join(BUILD, 'chrome-profile' + (process.env.CHROME_PROFILE || '')),
        '--window-size=600,600', url], { stdio: 'ignore' })
      timer = setTimeout(() => finish(new Error('超时：' + page)), timeout * 1000)
    })
  })
}

/** 用 Chrome 把一个本地 HTML 截成 PNG（2 倍图） */
function screenshot(htmlFile, pngFile, width, height) {
  const r = spawnSync(chromePath(), ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${width},${height}`,
    '--allow-file-access-from-files', '--user-data-dir=' + path.join(BUILD, 'chrome-profile'), '--screenshot=' + pngFile,
    'file:///' + htmlFile.replace(/\\/g, '/')], { stdio: 'ignore', timeout: 120000 })
  if (!fs.existsSync(pngFile)) throw new Error('截图失败：' + htmlFile + ' ' + (r.error || ''))
}

module.exports = { runPage, screenshot, BUILD, REPO }
