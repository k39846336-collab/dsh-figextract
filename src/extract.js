// 标定与提取主流程
import { decodeImage, cropImage } from './decode.js'
import { detectFrame, detectTicks, detectBars, detectErrorCaps } from './detect.js'

/** 由若干 (像素, 数值) 参考点建立线性标定；log 轴时对数值取对数后线性拟合 */
export function buildCalibration(refs, scale = 'linear', axis = 'y') {
  if (!Array.isArray(refs) || refs.length < 2) {
    throw new Error(`${axis}: 至少需要 2 个参考点（像素坐标 + 数值）`)
  }
  const pts = refs.map(r => {
    const px = Number(r.px)
    const value = Number(r.value)
    if (!Number.isFinite(px) || !Number.isFinite(value)) {
      throw new Error(`${axis}: 参考点格式应为 { px, value }`)
    }
    if (scale === 'log') {
      if (value <= 0) throw new Error(`${axis}: log 轴的参考值必须 > 0`)
      return [px, Math.log10(value)]
    }
    return [px, value]
  })
  const n = pts.length
  const sx = pts.reduce((s, p) => s + p[0], 0)
  const sy = pts.reduce((s, p) => s + p[1], 0)
  const sxx = pts.reduce((s, p) => s + p[0] * p[0], 0)
  const sxy = pts.reduce((s, p) => s + p[0] * p[1], 0)
  const den = n * sxx - sx * sx
  if (Math.abs(den) < 1e-9) throw new Error(`${axis}: 参考点的像素坐标不能相同（无法确定刻度）`)
  const a = (n * sxy - sx * sy) / den
  const b = (sy - a * sx) / n
  const toValue = (px) => {
    const t = a * px + b
    const v = scale === 'log' ? Math.pow(10, t) : t
    return Number(v.toFixed(6))
  }
  // 拟合残差，供质量检查
  const residuals = pts.map(([px, yv]) => {
    const pred = a * px + b
    return Number((yv - pred).toFixed(6))
  })
  return { scale, axis, a, b, toValue, residuals }
}

/**
 * 主流程：解码 → 检测 → 标定 → 提取
 * options:
 *   imagePath       必需，PNG/JPEG 路径
 *   yRefs / xRefs   参考点数组 [{px, value}]；不给则尝试用自动刻度 + tickValues
 *   yScale/xScale   'linear' | 'log'
 *   yTickValues     若提供，与自动检测到的 y 刻度一一对应（从上到下或从下到上）
 *   capRise         误差棒帽最大上探像素
 */
export function runPipeline(buffer, options = {}) {
  const original = decodeImage(buffer)
  let img = original
  if (options.crop) img = cropImage(original, options.crop)
  else if (options.autocrop !== false) img = autoTrim(original)
  // 裁剪后所有像素坐标都要加回偏移，保证输入的 yRefs 与输出在同一坐标系
  const dx = img.crop ? img.crop.x0 : 0
  const dy = img.crop ? img.crop.y0 : 0
  const shiftX = (v) => Number((v + dx).toFixed(1))
  const shiftY = (v) => Number((v + dy).toFixed(1))
  const localFrame = detectFrame(img, options)
  const yTicksRaw = detectTicks(localFrame, img, 'y', options)
  const xTicksRaw = detectTicks(localFrame, img, 'x', options)
  const frame = {
    left: localFrame.left + dx, right: localFrame.right + dx,
    top: localFrame.top + dy, bottom: localFrame.bottom + dy,
    hasFullBox: localFrame.hasFullBox, mask: localFrame.mask,
  }
  const yTicks = yTicksRaw.map(shiftY)
  const xTicks = xTicksRaw.map(shiftX)
  const local = detectBars(img, localFrame, options)
  const bars = local.bars.map(b => ({
    ...b, xCenter: shiftX(b.xCenter), x0: b.x0 + dx, x1: b.x1 + dx,
    yTop: b.yTop + dy, yBottom: b.yBottom + dy,
  }))
  const series = local.series
  const compCount = local.compCount
  const coloredPixels = local.coloredPixels
  const caps = detectErrorCaps(img, localFrame, local.bars, options)

  const yCal = options.yRefs?.length >= 2
    ? buildCalibration(options.yRefs, options.yScale ?? 'linear', 'y')
    : (options.yTickValues?.length >= 2 && yTicks.length >= 2
      ? buildCalibration(
          yTicks.map((px, i) => ({ px, value: pickTickValue(options.yTickValues, i, yTicks.length) })),
          options.yScale ?? 'linear', 'y')
      : null)

  const xCal = options.xRefs?.length >= 2
    ? buildCalibration(options.xRefs, options.xScale ?? 'linear', 'x')
    : (options.xTickValues?.length >= 2 && xTicks.length >= 2
      ? buildCalibration(
          xTicks.map((px, i) => ({ px, value: pickTickValue(options.xTickValues, i, xTicks.length) })),
          options.xScale ?? 'linear', 'x')
      : null)

  const rows = bars.map((b, i) => {
    const cap = caps[i]
    return {
      series: b.series,
      seriesColor: series[b.series]?.color ?? null,
      xPixel: b.xCenter,
      yPixel: b.yTop,
      capPixel: cap ? cap.capY + dy : null,
      x: xCal ? xCal.toValue(b.xCenter) : null,
      y: yCal ? yCal.toValue(b.yTop) : null,
      yUpper: cap && yCal ? yCal.toValue(cap.capY + dy) : null,
    }
  })

  return {
    image: { width: original.width, height: original.height, format: original.format,
             cropped: img.crop ? { ...img.crop } : null },
    frame: { left: frame.left, right: frame.right, top: frame.top, bottom: frame.bottom, hasFullBox: frame.hasFullBox },
    ticks: { y: yTicks.map(p => Number(p.toFixed(1))), x: xTicks.map(p => Number(p.toFixed(1))) },
    series,
    stats: { components: compCount, coloredPixels, bars: bars.length },
    calib: {
      y: yCal ? { scale: yCal.scale, a: Number(yCal.a.toFixed(6)), b: Number(yCal.b.toFixed(6)), residuals: yCal.residuals } : null,
      x: xCal ? { scale: xCal.scale, a: Number(xCal.a.toFixed(6)), b: Number(xCal.b.toFixed(6)), residuals: xCal.residuals } : null,
    },
    rows,
  }
}

// 把 [首个, 末个] 或完整数组铺到检测到的刻度上
function pickTickValue(values, i, nTicks) {
  if (values.length === nTicks) return values[i]
  if (values.length === 2) {
    const [v0, v1] = values
    return v0 + ((v1 - v0) * i) / (nTicks - 1)
  }
  throw new Error(`刻度值与检测到的刻度数不一致：给了 ${values.length} 个值，检测到 ${nTicks} 个刻度`)
}

/** 自动去掉四周纯白/纯色留白，缩小计算范围 */
export function autoTrim(img) {
  const { width: w, height: h, data } = img
  const isBlankRow = (y) => {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4
      const chroma = Math.max(data[p], data[p+1], data[p+2]) - Math.min(data[p], data[p+1], data[p+2])
      if (data[p] < 245 || data[p+1] < 245 || data[p+2] < 245 || chroma > 12) return false
    }
    return true
  }
  const isBlankCol = (x) => {
    for (let y = 0; y < h; y++) {
      const p = (y * w + x) * 4
      const chroma = Math.max(data[p], data[p+1], data[p+2]) - Math.min(data[p], data[p+1], data[p+2])
      if (data[p] < 245 || data[p+1] < 245 || data[p+2] < 245 || chroma > 12) return false
    }
    return true
  }
  let top = 0, bottom = h - 1, left = 0, right = w - 1
  while (top < bottom && isBlankRow(top)) top++
  while (bottom > top && isBlankRow(bottom)) bottom--
  while (left < right && isBlankCol(left)) left++
  while (right > left && isBlankCol(right)) right--
  if (top === 0 && left === 0 && bottom === h - 1 && right === w - 1) return img
  return cropImage(img, { x0: left, y0: top, x1: right, y1: bottom })
}

export function toCsv(rows) {
  const cols = ['series', 'seriesColor', 'xPixel', 'yPixel', 'capPixel', 'x', 'y', 'yUpper']
  const head = cols.join(',')
  const body = rows.map(r => cols.map(c => formatCell(r[c])).join(',')).join('\n')
  return head + '\n' + body + '\n'
}

function formatCell(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(6)))
  return `"${String(v).replace(/"/g, '""')}"`
}
