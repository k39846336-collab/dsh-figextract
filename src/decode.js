// 图像解码：PNG / JPEG -> { width, height, data: Uint8ClampedArray(RGBA) }
// 纯 JS 依赖（pngjs / jpeg-js），不含任何原生模块，便于跨平台分发。
import { PNG } from 'pngjs'
import jpeg from 'jpeg-js'

export function decodeImage(buffer) {
  if (!buffer || buffer.length < 8) throw new Error('image buffer is empty or too short')
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  if (isPng) {
    const png = PNG.sync.read(buffer)
    return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data), format: 'png' }
  }
  if (isJpeg) {
    const img = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: true })
    return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data), format: 'jpeg' }
  }
  throw new Error('unsupported image format: only PNG and JPEG are supported (convert PDF figures first)')
}

export function pixelAt(img, x, y) {
  const i = (y * img.width + x) * 4
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]
}

// 亮度（0-255）
export function lumaAt(img, x, y) {
  const i = (y * img.width + x) * 4
  return 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]
}

// 深色掩膜：用于找轴线、误差棒、刻度
export function darkMask(img, threshold = 128, maxChroma = 40) {
  const { width, height, data } = img
  const mask = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const a = data[p + 3]
    const r = data[p], g = data[p + 1], b = data[p + 2]
    const l = 0.299 * r + 0.587 * g + 0.114 * b
    // 只有"中性深色"才算轴线/误差棒：深且有饱和度的像素属于数据系列，必须排除
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    mask[i] = a > 32 && l < threshold && chroma < maxChroma ? 1 : 0
  }
  return mask
}

// 彩色掩膜（排除灰白黑，用于分离数据系列）
export function chromaAt(img, x, y) {
  const i = (y * img.width + x) * 4
  const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2], a = img.data[i + 3]
  if (a < 32) return 0
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  return max - min
}

export function rgbToHue(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const d = max - min
  if (d === 0) return null
  let h
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  h *= 60
  return h < 0 ? h + 360 : h
}

/** 按矩形裁剪出子图（用于只截取插图区域，避免正文被误判为轴线） */
export function cropImage(img, rect) {
  const x0 = Math.max(0, Math.floor(rect.x0 ?? rect.left ?? 0))
  const y0 = Math.max(0, Math.floor(rect.y0 ?? rect.top ?? 0))
  const x1 = Math.min(img.width - 1, Math.floor(rect.x1 ?? rect.right ?? img.width - 1))
  const y1 = Math.min(img.height - 1, Math.floor(rect.y1 ?? rect.bottom ?? img.height - 1))
  if (x1 <= x0 || y1 <= y0) throw new Error('crop rectangle is empty or inverted')
  const w = x1 - x0 + 1, h = y1 - y0 + 1
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const src = ((y + y0) * img.width + x0) * 4
    out.set(img.data.subarray(src, src + w * 4), y * w * 4)
  }
  return { width: w, height: h, data: out, format: img.format, crop: { x0, y0, x1, y1 } }
}
