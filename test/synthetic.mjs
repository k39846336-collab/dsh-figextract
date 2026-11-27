// 合成图测试：自绘已知数值的柱状图，跑完整管线，逐条比对误差
// 用法：node test/synthetic.mjs
import { PNG } from 'pngjs'
import { runPipeline } from '../src/extract.js'

const W = 800, H = 600
const img = new PNG({ width: W, height: H })
function setPx(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= W || y >= H) return
  const i = (y * W + x) * 4
  img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a
}
function fillRect(x0, y0, x1, y1, r, g, b) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setPx(x, y, r, g, b)
}

// 背景白
fillRect(0, 0, W - 1, H - 1, 255, 255, 255)

// 轴：左轴 x=100，下轴 y=520
const AX = 100, AY = 520
fillRect(AX, 60, AX + 1, AY, 0, 0, 0)        // y 轴
fillRect(AX, AY, 740, AY + 1, 0, 0, 0)       // x 轴
// y 轴刻度（向外）：y=440 -> 0，y=120 -> 8，每格 40px = 1
const Y0 = 440, Y8 = 120
const yRefsTruth = [{ px: Y0, value: 0 }, { px: Y8, value: 8 }]
for (let v = 0; v <= 8; v++) {
  const py = Y0 - v * 40
  fillRect(AX - 10, py, AX - 1, py, 0, 0, 0)
  fillRect(AX, py, AX + 8, py, 0, 0, 0)
}
// x 轴刻度
for (let k = 0; k < 4; k++) {
  const px = 180 + k * 160
  fillRect(px, AY + 1, px, AY + 10, 0, 0, 0)
}

// 目标数值（每个柱顶对应的精确值）
const groups = [
  { values: [4.0, 2.0, 6.0], color: [214, 39, 40] },    // 红
  { values: [3.0, 5.0, 1.5], color: [44, 160, 44] },    // 绿
  { values: [1.0, 6.5, 3.5], color: [31, 119, 180] },   // 蓝
]
const barW = 34
const truth = []
let n = 0
for (let k = 0; k < 4; k++) {
  for (let s = 0; s < groups.length; s++) {
    const v = groups[s].values[k % 3]
    const topY = Math.round(Y0 - v * 40)
    const x0 = 150 + n * (barW + 12)
    const [r, g, b] = groups[s].color
    fillRect(x0, topY, x0 + barW - 1, AY - 1, r, g, b)
    truth.push({ series: s, x: x0 + barW / 2, value: v, topY })
    n++
  }
}

// 给前 3 个红色柱加误差棒帽（帽在柱顶上方 12px，宽 18px）
for (let i = 0; i < 3; i++) {
  const t = truth[i]
  fillRect(Math.round(t.x - 9), t.topY - 12, Math.round(t.x + 9), t.topY - 12, 0, 0, 0)
  fillRect(Math.round(t.x), t.topY - 12, Math.round(t.x), t.topY - 2, 0, 0, 0)
}

const buffer = PNG.sync.write(img)
const report = runPipeline(buffer, { yRefs: yRefsTruth })

console.log('=== 检测概况 ===')
console.log('frame:', report.frame)
console.log('y ticks:', report.ticks.y.length, report.ticks.y.slice(0, 12))
console.log('series:', report.series)
console.log('bars:', report.stats.bars, ' truth:', truth.length)

const got = report.rows.filter(r => r.y != null)
const errs = []
for (const t of truth) {
  const cand = got.filter(r => Math.abs(r.xPixel - t.x) <= barW / 2 + 2 && r.series === t.series)
  if (!cand.length) { errs.push({ ...t, err: 'missing' }); continue }
  const best = cand[0]
  errs.push({ value: t.value, got: best.y, err: Number((best.y - t.value).toFixed(4)), series: t.series })
}
const valid = errs.filter(e => typeof e.err === 'number')
const maxErr = valid.reduce((m, e) => Math.max(m, Math.abs(e.err)), 0)
console.log('\n=== 逐柱比对 ===')
for (const e of errs) console.log(' ', e)
console.log('\n提取成功', valid.length, '/', truth.length, ' 最大绝对误差:', maxErr)

const caps = report.rows.filter(r => r.capPixel != null)
console.log('检测到误差棒帽:', caps.length, '（应为 3）')
if (caps.length) {
  console.log(' 帽子数值（应为 value+0.30）:', caps.slice(0, 3).map(r => `${r.y}→${r.yUpper}`))
}
const pass = valid.length === truth.length && maxErr < 0.05 && caps.length === 3
console.log('\n结论:', pass ? 'PASS' : 'FAIL')
process.exit(pass ? 0 : 1)
