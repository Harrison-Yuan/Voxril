/**
 * 从模型下载日志里解析进度。
 *
 * `tools/check_download_models.py` 的进度行有两种形态，取决于服务器有没有给出总大小：
 *
 *   已知  `[MODEL] 下载中 mvmodel.pth ... 37% (128MB)`
 *   未知  `[MODEL] 下载中 mvmodel.pth ... 128MB`      ← 代理/分块响应把 Content-Length 剥掉了
 *
 * 完成行：`mvmodel.pth 下载完成 (128MB)`
 *
 * 只有「下载中」这一类进度行参与解析：其它行同样带 MB 数字
 * （`需要下载 (约60MB)`、`继续下载（已有 12MB）`、`文件不完整 (12MB / 60MB)`），
 * 一并解析会把它们误当成已下载量，进度就会来回跳。
 */

export interface ParsedProgress {
  /** 0-100；null 表示总大小未知，算不出百分比 */
  percent: number | null
  /** 已下载 MB；null 表示这一行没带下载量 */
  downloadedMb: number | null
  /** 该模型是否已下载完成 */
  done: boolean
}

const DONE_MARK = '下载完成'
const PROGRESS_MARK = '下载中'

export function parseDownloadProgress(message: string): ParsedProgress {
  const done = message.includes(DONE_MARK)
  if (done) {
    const mb = message.match(/(\d+(?:\.\d+)?)\s*MB/)
    return { percent: 100, downloadedMb: mb ? Number(mb[1]) : null, done: true }
  }
  if (!message.includes(PROGRESS_MARK)) return { percent: null, downloadedMb: null, done: false }

  const pct = message.match(/(\d+(?:\.\d+)?)\s*%/)
  const mb = message.match(/(\d+(?:\.\d+)?)\s*MB/)
  return {
    percent: pct ? Math.min(100, Math.round(Number(pct[1]))) : null,
    downloadedMb: mb ? Number(mb[1]) : null,
    done: false,
  }
}

/**
 * 把一次解析结果并入已有进度。
 *
 * - 解析到百分比就以它为准（连同对应的 MB 一起更新）：换源重下时百分比确实会回落，
 *   这时字节数也必须跟着回落，否则会出现「5% / 128MB」这种自相矛盾的显示
 * - 没解析到百分比（总大小未知）时保持上一次的值，不要让已知的进度被未知覆盖
 * - 仅在百分比未知的分支里让 MB 单调不回退：那一刻没有别的依据，
 *   而「下载中 … 40MB」这类行本身不会因为换源而倒退到更小的值
 */
export function mergeProgress(prev: { percent: number; downloadedMb: number }, parsed: ParsedProgress): { percent: number; downloadedMb: number } {
  if (parsed.percent === null) {
    return { percent: prev.percent, downloadedMb: Math.max(parsed.downloadedMb ?? 0, prev.downloadedMb) }
  }
  return {
    percent: parsed.percent,
    downloadedMb: parsed.downloadedMb ?? (parsed.percent >= prev.percent ? prev.downloadedMb : 0),
  }
}
