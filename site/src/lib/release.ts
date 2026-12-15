/**
 * 安装包分发：以 Cloudflare R2 镜像为主下载源，GitHub Releases 兜底。
 *
 * CI 的 r2-sync job（见 .github/workflows/release*.yml）把 release 产物按同名原样
 * 传到 https://dl.cosvast.cn/voxril/<tag>/，所以只要拿到版本号就能拼出直链，不需要在
 * 浏览器里列目录。版本号优先取自 GitHub API（自带 CORS、带文件大小）；API 限流或不可达
 * 时，退回读 R2 根目录的 latest-*.json「最新」指针。两条路都失败就交还给界面层的
 * 「前往 Releases」链接，不给用户一个点下去 404 的死按钮。
 */

export const SITE_URL = 'https://voxril.cosvast.com'
export const REPO = 'Harrison-Yuan/Voxril'
export const REPO_URL = `https://github.com/${REPO}`
export const RELEASES_URL = `${REPO_URL}/releases`
export const LATEST_RELEASE_URL = `${RELEASES_URL}/latest`

/** R2 公开桶前缀，必须与 r2-sync job 里的 R2_PUBLIC_BASE + /voxril/ 一致 */
export const R2_BASE = 'https://dl.cosvast.cn/voxril'

const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`
const FETCH_TIMEOUT = 8000

export interface ReleaseAsset {
  name: string
  /** 主链接：R2 镜像直链 */
  url: string
  /** 兜底链接：GitHub Release 资产直链（镜像漏同步时仍可下载） */
  fallbackUrl: string
  /** 字节数；只有 GitHub API 给得出，读镜像清单时为 0（界面不显示尺寸） */
  size: number
}

export interface LatestRelease {
  version: string
  tag: string
  publishedAt: string
  assets: ReleaseAsset[]
}

interface GithubAsset {
  name: string
  browser_download_url: string
  size: number
}

interface GithubRelease {
  tag_name?: string
  name?: string
  published_at?: string
  assets?: GithubAsset[]
}

/** Tauri 更新清单：界面只关心 version，下载地址按命名规则自己拼 */
interface UpdaterManifest {
  version?: string
}

/** R2 镜像按 tag 分目录（不可变版本档案）：https://dl.cosvast.cn/voxril/v0.4.16/<文件> */
const r2Url = (tag: string, name: string) => `${R2_BASE}/${tag}/${encodeURIComponent(name)}`
const githubUrl = (tag: string, name: string) =>
  `${RELEASES_URL}/download/${tag}/${encodeURIComponent(name)}`

async function getJson<T>(url: string, headers?: Record<string, string>): Promise<T | null> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT)
  try {
    const res = await fetch(url, { headers, signal: controller.signal })
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

/** 把字节数变成「74.4 MB」这样的可读尺寸 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  const mb = bytes / 1024 / 1024
  if (mb >= 1) return `${mb.toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** 候选版本号里取较新的一个；全都解析不出来就返回空串 */
function pickNewest(candidates: (string | undefined | '')[]): string {
  const rank = (v: string) => v.split('.').map((n) => Number.parseInt(n, 10) || 0)
  let best = ''
  for (const v of candidates) {
    if (!v) continue
    if (!best) {
      best = v
      continue
    }
    const a = rank(best)
    const b = rank(v)
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const diff = (b[i] ?? 0) - (a[i] ?? 0)
      if (diff !== 0) {
        if (diff > 0) best = v
        break
      }
    }
  }
  return best
}

/** 主路径：GitHub API 给出完整资产清单，R2 用同名直链，GitHub 留作备用 */
async function fromGithub(): Promise<LatestRelease | null> {
  const data = await getJson<GithubRelease>(LATEST_API, {
    Accept: 'application/vnd.github+json',
  })
  const tag = data?.tag_name ?? ''
  if (!tag) return null
  return {
    version: tag.replace(/^v/i, ''),
    tag,
    publishedAt: data?.published_at ?? '',
    assets: (data?.assets ?? []).map((a) => ({
      name: a.name,
      url: r2Url(tag, a.name),
      fallbackUrl: a.browser_download_url,
      size: a.size,
    })),
  }
}

/** 退路：GitHub API 限流时，从 R2 的更新清单读版本号，按安装包命名规则拼链接 */
async function fromR2(): Promise<LatestRelease | null> {
  const [mac, win] = await Promise.all([
    getJson<UpdaterManifest>(`${R2_BASE}/latest-darwin-aarch64.json`),
    getJson<UpdaterManifest>(`${R2_BASE}/latest-windows-x86_64.json`),
  ])
  const version = pickNewest([mac?.version, win?.version])
  if (!version) return null
  const tag = `v${version}`
  const names = [`Voxril_${version}_aarch64.dmg`, `Voxril_${version}_x64-setup.exe`]
  return {
    version,
    tag,
    publishedAt: '',
    assets: names.map((name) => ({
      name,
      url: r2Url(tag, name),
      fallbackUrl: githubUrl(tag, name),
      size: 0,
    })),
  }
}

/** 读取最新一版发布；两条链路都拿不到时返回 null */
export async function fetchLatestRelease(): Promise<LatestRelease | null> {
  return (await fromGithub()) ?? (await fromR2())
}

/** macOS Apple Silicon（M1–M4）dmg —— 目前唯一支持的 Mac 架构 */
export function pickMacAsset(release: LatestRelease | null): ReleaseAsset | null {
  if (!release) return null
  return release.assets.find((a) => /aarch64.*\.dmg$/i.test(a.name)) ?? null
}

/** Windows 10/11 x64 安装程序 */
export function pickWindowsAsset(release: LatestRelease | null): ReleaseAsset | null {
  if (!release) return null
  return release.assets.find((a) => /x64-setup\.exe$/i.test(a.name)) ?? null
}
