// 增强识别：坐标轴框、刻度、柱体、误差棒帽
// 全部基于像素统计，不依赖任何 OCR / 外部服务，可在离线环境运行。
import { darkMask, chromaAt, rgbToHue, lumaAt } from './decode.js'

/**
 * 检测绘图区边框。
 * 思路：轴线是整幅图里最长的连续深色直线。
 * 返回 { left, right, top, bottom }（像素坐标，含边界）。
 */
export function detectFrame(img, opts = {}) {
  const { width: w, height: h } = img
  const mask = darkMask(img, opts.darkThreshold ?? 128)
  const colCount = new Int32Array(w)
  const rowCount = new Int32Array(h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) { colCount[x]++; rowCount[y]++ }
    }
  }
  const colMin = Math.max(20, Math.floor(h * (opts.axisColFrac ?? 0.45)))
  const rowMin = Math.max(20, Math.floor(w * (opts.axisRowFrac ?? 0.45)))
  const vCand = []
  for (let x = 0; x < w; x++) if (colCount[x] >= colMin) vCand.push(x)
  const hCand = []
  for (let y = 0; y < h; y++) if (rowCount[y] >= rowMin) hCand.push(y)

  // 相邻像素合并为一个轴线（取中点）
  const groups = (arr) => {
    const out = []
    let s = null, prev = null
    for (const v of arr) {
      if (s === null) { s = v; prev = v; continue }
      if (v - prev <= 2) { prev = v; continue }
      out.push((s + prev) / 2); s = v; prev = v
    }
    if (s !== null) out.push((s + prev) / 2)
    return out
  }
  const vLines = groups(vCand)
  const hLines = groups(hCand)

  const left = vLines.length ? Math.round(vLines[0]) : null
  const right = vLines.length > 1 ? Math.round(vLines[vLines.length - 1]) : null
  const bottom = hLines.length ? Math.round(hLines[hLines.length - 1]) : null
  const top = hLines.length > 1 ? Math.round(hLines[0]) : null

  return {
    left: left ?? Math.round(w * 0.1),
    right: right ?? Math.round(w * 0.95),
    top: top ?? Math.round(h * 0.08),
    bottom: bottom ?? Math.round(h * 0.9),
    vLines, hLines, mask,
    hasFullBox: vLines.length >= 2 && hLines.length >= 2,
  }
}

/**
 * 检测刻度位置（向外突出的小短线）。
 * side='y'：在左轴外侧（x < left）扫描横向短线，返回行坐标数组
 * side='x'：在下轴外侧（y > bottom）扫描纵向短线，返回列坐标数组
 */
export function detectTicks(frame, img, side, opts = {}) {
  const { mask, left, bottom } = frame
  const { width: w, height: h } = img
  const reach = opts.tickReach ?? 12
  const out = []
  if (side === 'y') {
    const x0 = Math.max(0, left - reach), x1 = Math.max(0, left - 2)
    const hits = []
    for (let y = 0; y < h; y++) {
      let n = 0
      for (let x = x0; x <= x1; x++) if (mask[y * w + x]) n++
      if (n >= Math.max(3, (x1 - x0 + 1) * 0.5)) hits.push(y)
    }
    return groupRuns(hits)
  }
  if (side === 'x') {
    const y0 = Math.max(0, bottom + 2), y1 = Math.min(h - 1, bottom + reach)
    const hits = []
    for (let x = 0; x < w; x++) {
      let n = 0
      for (let y = y0; y <= y1; y++) if (mask[y * w + x]) n++
      if (n >= Math.max(3, (y1 - y0 + 1) * 0.5)) hits.push(x)
    }
    return groupRuns(hits)
  }
  return out
}

function groupRuns(hits, gap = 3) {
  const centers = []
  let s = null, prev = null
  for (const v of hits) {
    if (s === null) { s = v; prev = v; continue }
    if (v - prev <= gap) { prev = v; continue }
    centers.push((s + prev) / 2); s = v; prev = v
  }
  if (s !== null) centers.push((s + prev) / 2)
  return centers
}

/**
 * 柱体检测。
 * 在绘图区内用色度（chroma）找彩色区域，做连通域标记；
 * 保留宽高比像柱子的连通域（宽度显著大于高度或面积足够大、且底部贴近 x 轴）。
 */
export function detectBars(img, frame, opts = {}) {
  const { width: w } = img
  const { left, right, top, bottom } = frame
  const minChroma = opts.minChroma ?? 24
  const minArea = opts.minArea ?? 60
  const area = (right - left + 1) * (bottom - top + 1)
  const bw = right - left + 1
  const bh = bottom - top + 1
  const visited = new Uint8Array(area)
  const idx = (x, y) => (y - top) * bw + (x - left)

  // 预计算彩色掩膜
  const colorMask = new Uint8Array(area)
  let colored = 0
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (chromaAt(img, x, y) >= minChroma) { colorMask[idx(x, y)] = 1; colored++ }
    }
  }

  const comps = []
  const stack = new Int32Array(area)
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const p = idx(x, y)
      if (!colorMask[p] || visited[p]) continue
      // 迭代式漫水填充
      let sp = 0
      stack[sp++] = p
      visited[p] = 1
      let minX = x, maxX = x, minY = y, maxY = y, n = 0
      let sr = 0, sg = 0, sb = 0
      while (sp > 0) {
        const q = stack[--sp]
        const qy = top + Math.floor(q / bw)
        const qx = left + (q % bw)
        n++
        if (qx < minX) minX = qx; if (qx > maxX) maxX = qx
        if (qy < minY) minY = qy; if (qy > maxY) maxY = qy
        const o = (qy * w + qx) * 4
        sr += img.data[o]; sg += img.data[o + 1]; sb += img.data[o + 2]
        // 4 邻域
        const push = (nx, ny) => {
          if (nx < left || nx > right || ny < top || ny > bottom) return
          const pp = idx(nx, ny)
          if (colorMask[pp] && !visited[pp]) { visited[pp] = 1; stack[sp++] = pp }
        }
        push(qx + 1, qy); push(qx - 1, qy); push(qx, qy + 1); push(qx, qy - 1)
      }
      if (n >= minArea) {
        comps.push({
          x0: minX, x1: maxX, y0: minY, y1: maxY,
          width: maxX - minX + 1, height: maxY - minY + 1,
          area: n,
          rgb: [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)],
          hue: rgbToHue(Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)),
        })
      }
    }
  }

  // 筛出“柱子”：底部靠近 x 轴、宽度 >= 3px、高度 >= 5px
  const axisTol = Math.max(4, Math.round(bh * 0.02))
  const bars = comps
    .filter(c => c.width >= 3 && c.height >= 5 && (bottom - c.y1) <= axisTol)
    .map(c => ({
      xCenter: Math.round((c.x0 + c.x1) / 2),
      x0: c.x0, x1: c.x1, yTop: c.y0, yBottom: c.y1,
      width: c.width, height: c.height, area: c.area,
      rgb: c.rgb, hue: c.hue,
    }))
    .sort((a, b) => a.xCenter - b.xCenter)

  // 按色相聚类成系列
  const series = clusterByHue(bars)
  bars.forEach((b, i) => { b.series = series.assign[i] })
  return { bars, series: series.list, compCount: comps.length, coloredPixels: colored }
}

// 简单色相聚类：阈值 25°
function clusterByHue(items) {
  const centers = []
  const assign = new Array(items.length).fill(0)
  for (let i = 0; i < items.length; i++) {
    const hue = items[i].hue
    if (hue == null) continue
    let best = -1, bestD = 999
    for (let k = 0; k < centers.length; k++) {
      const d = Math.min(Math.abs(hue - centers[k]), 360 - Math.abs(hue - centers[k]))
      if (d < bestD) { bestD = d; best = k }
    }
    if (best >= 0 && bestD <= 25) assign[i] = best
    else { centers.push(hue); assign[i] = centers.length - 1 }
  }
  const list = centers.map((hue, k) => ({
    id: k,
    hue: Math.round(hue),
    color: hueToNamedColor(hue),
    count: assign.filter(a => a === k).length,
  }))
  return { assign, list }
}

function hueToNamedColor(hue) {
  const names = [
    [15, 'red'], [45, 'orange'], [70, 'yellow'], [160, 'green'],
    [200, 'cyan'], [260, 'blue'], [300, 'purple'], [345, 'magenta'], [361, 'red'],
  ]
  for (const [max, name] of names) if (hue < max) return name
  return 'unknown'
}

/**
 * 误差棒帽检测：在柱顶上方、柱体中心列的窄窗内找短的横向深色线段。
 * 返回每个柱子的 { capY, capWidth } 或 null。
 */
export function detectErrorCaps(img, frame, bars, opts = {}) {
  const { width: w } = img
  const { top } = frame
  const maxRise = opts.maxCapRise ?? 60
  const out = []
  for (const bar of bars) {
    const xa = Math.max(frame.left, bar.xCenter - Math.round(bar.width * 0.6))
    const xb = Math.min(frame.right, bar.xCenter + Math.round(bar.width * 0.6))
    let best = null
    for (let y = Math.max(top + 1, bar.yTop - maxRise); y < bar.yTop; y++) {
      // 统计这一行在该窗口内的深色像素数
      let n = 0, runStart = -1, runEnd = -1
      for (let x = xa; x <= xb; x++) {
        const l = lumaAt(img, x, y)
        const dark = l < 150
        if (dark) { n++; if (runStart < 0) runStart = x; runEnd = x }
      }
      if (n >= 3 && (runEnd - runStart + 1) >= 3) {
        best = { capY: y, capWidth: runEnd - runStart + 1 }
        break // 取最靠近柱顶的那条
      }
    }
    out.push(best)
  }
  return out
}
