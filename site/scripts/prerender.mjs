/**
 * 构建后预渲染：把 React 跑出来的 DOM 写回 dist/index.html。
 *
 * 为什么需要：GPTBot / ClaudeBot / PerplexityBot / Bytespider 等抓取器不执行 JS，
 * 纯 SPA 的 index.html 只有一个空 <div id="root">，对它们等于白页。这里用本机
 * Chrome 无头模式渲染一次并序列化 DOM，让不跑 JS 的抓取器也能读到真实正文。
 *
 * 找不到 Chrome 时只告警、不阻断构建（产物仍是可用的 SPA）。
 */
import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const execFileAsync = promisify(execFile)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

function findChrome() {
  const candidates =
    process.platform === 'darwin'
      ? [
          process.env.CHROME_PATH,
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        ]
      : process.platform === 'win32'
        ? [
            process.env.CHROME_PATH,
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          ]
        : [
            process.env.CHROME_PATH,
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
          ]
  return candidates.find((p) => p && existsSync(p))
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    let filePath = decodeURIComponent(url.pathname)
    if (filePath === '/') filePath = '/index.html'
    const file = path.join(dist, filePath)
    if (!file.startsWith(dist)) {
      res.writeHead(403)
      res.end('forbidden')
      return
    }
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const chrome = findChrome()
if (!chrome) {
  console.warn('[prerender] 未找到 Chrome，跳过预渲染（构建产物仍是可用的 SPA）')
  server.close()
  process.exit(0)
}

const profile = await mkdtemp(path.join(tmpdir(), 'voxril-prerender-'))
let html = ''
try {
  const { stdout } = await execFileAsync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      // 视口拉高，让所有 whileInView 区块都进入视野，动画跑完再序列化
      '--window-size=1440,12000',
      '--virtual-time-budget=6000',
      `--user-data-dir=${profile}`,
      '--dump-dom',
      `http://127.0.0.1:${port}/`,
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  )
  html = stdout
} catch (error) {
  console.warn('[prerender] Chrome 渲染失败，跳过预渲染：', error.message)
} finally {
  server.close()
  await rm(profile, { recursive: true, force: true })
}

if (!html.includes('id="root"') || html.length < 4000) {
  console.warn('[prerender] 渲染结果为空，保留原 SPA 产物')
  process.exit(0)
}

// --dump-dom 不输出 doctype，缺了会进怪异模式
if (!/^\s*<!doctype/i.test(html)) html = `<!DOCTYPE html>\n${html}`

await writeFile(path.join(dist, 'index.html'), html)
console.log(`[prerender] 已写入 dist/index.html（${(html.length / 1024).toFixed(1)} KB）`)
