// dsh-figextract 浏览器半身
// 面板挂在 设置 → 插件 → 图数据提取（settings.plugin.item，key 与插件行 id 一致）
// 识别算法与宿主 src/detect.js 同源，但直接在 canvas 像素上跑，无需解码依赖
window.__ModuleLoader__.load({
  id: '@dakougui/dsh-figextract',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    // ---------------- 浏览器端识别引擎 ----------------
    const DARK = 128
    const MAX_CHROMA_FOR_DARK = 40
    const MIN_CHROMA = 24

    function buildMasks(imgData, W, H) {
      const d = imgData.data
      const dark = new Uint8Array(W * H)
      for (let i = 0, p = 0; i < dark.length; i++, p += 4) {
        const r = d[p], g = d[p + 1], b = d[p + 2], a = d[p + 3]
        if (a < 32) continue
        const l = 0.299 * r + 0.587 * g + 0.114 * b
        const chroma = Math.max(r, g, b) - Math.min(r, g, b)
        dark[i] = l < DARK && chroma < MAX_CHROMA_FOR_DARK ? 1 : 0
      }
      return dark
    }

    function groupCenters(arr, gap = 3) {
      const out = []
      let s = null, prev = null
      for (const v of arr) {
        if (s === null) { s = v; prev = v; continue }
        if (v - prev <= gap) { prev = v; continue }
        out.push((s + prev) / 2); s = v; prev = v
      }
      if (s !== null) out.push((s + prev) / 2)
      return out
    }

    function detectFrame(dark, W, H) {
      const col = new Int32Array(W), row = new Int32Array(H)
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (dark[y * W + x]) { col[x]++; row[y]++ }
      const colMin = Math.max(20, Math.floor(H * 0.45))
      const rowMin = Math.max(20, Math.floor(W * 0.45))
      const v = [], hh = []
      for (let x = 0; x < W; x++) if (col[x] >= colMin) v.push(x)
      for (let y = 0; y < H; y++) if (row[y] >= rowMin) hh.push(y)
      const vL = groupCenters(v, 2), hL = groupCenters(hh, 2)
      return {
        left: vL.length ? Math.round(vL[0]) : Math.round(W * 0.1),
        right: vL.length > 1 ? Math.round(vL[vL.length - 1]) : Math.round(W * 0.95),
        top: hL.length > 1 ? Math.round(hL[0]) : Math.round(H * 0.08),
        bottom: hL.length ? Math.round(hL[hL.length - 1]) : Math.round(H * 0.9),
        hasFullBox: vL.length >= 2 && hL.length >= 2,
      }
    }

    function detectTicks(dark, W, H, f, side) {
      const reach = 12, hits = []
      if (side === 'y') {
        const x0 = Math.max(0, f.left - reach), x1 = Math.max(0, f.left - 2)
        for (let y = 0; y < H; y++) {
          let n = 0
          for (let x = x0; x <= x1; x++) if (dark[y * W + x]) n++
          if (n >= Math.max(3, (x1 - x0 + 1) * 0.5)) hits.push(y)
        }
      } else {
        const y0 = Math.max(0, f.bottom + 2), y1 = Math.min(H - 1, f.bottom + reach)
        for (let x = 0; x < W; x++) {
          let n = 0
          for (let y = y0; y <= y1; y++) if (dark[y * W + x]) n++
          if (n >= Math.max(3, (y1 - y0 + 1) * 0.5)) hits.push(x)
        }
      }
      return groupCenters(hits)
    }

    function hueOf(r, g, b) {
      const max = Math.max(r, g, b), min = Math.min(r, g, b), dd = max - min
      if (dd === 0) return null
      let hh
      if (max === r) hh = ((g - b) / dd) % 6
      else if (max === g) hh = (b - r) / dd + 2
      else hh = (r - g) / dd + 4
      hh *= 60
      return hh < 0 ? hh + 360 : hh
    }

    function detectBars(imgData, W, H, f) {
      const d = imgData.data
      const bw = f.right - f.left + 1, bh = f.bottom - f.top + 1
      const area = bw * bh
      const visited = new Uint8Array(area)
      const color = new Uint8Array(area)
      for (let y = f.top; y <= f.bottom; y++) {
        for (let x = f.left; x <= f.right; x++) {
          const p = (y * W + x) * 4
          const chroma = Math.max(d[p], d[p + 1], d[p + 2]) - Math.min(d[p], d[p + 1], d[p + 2])
          if (d[p + 3] >= 32 && chroma >= MIN_CHROMA) color[(y - f.top) * bw + (x - f.left)] = 1
        }
      }
      const comps = []
      const stack = new Int32Array(area)
      for (let y = f.top; y <= f.bottom; y++) {
        for (let x = f.left; x <= f.right; x++) {
          const p = (y - f.top) * bw + (x - f.left)
          if (!color[p] || visited[p]) continue
          let sp = 0; stack[sp++] = p; visited[p] = 1
          let minX = x, maxX = x, minY = y, maxY = y, n = 0, sr = 0, sg = 0, sb = 0
          while (sp > 0) {
            const q = stack[--sp]
            const qy = f.top + Math.floor(q / bw), qx = f.left + (q % bw)
            n++
            if (qx < minX) minX = qx; if (qx > maxX) maxX = qx
            if (qy < minY) minY = qy; if (qy > maxY) maxY = qy
            const o = (qy * W + qx) * 4
            sr += d[o]; sg += d[o + 1]; sb += d[o + 2]
            const push = (nx, ny) => {
              if (nx < f.left || nx > f.right || ny < f.top || ny > f.bottom) return
              const pp = (ny - f.top) * bw + (nx - f.left)
              if (color[pp] && !visited[pp]) { visited[pp] = 1; stack[sp++] = pp }
            }
            push(qx + 1, qy); push(qx - 1, qy); push(qx, qy + 1); push(qx, qy - 1)
          }
          if (n >= 60) {
            const rgb = [Math.round(sr / n), Math.round(sg / n), Math.round(sb / n)]
            comps.push({ x0: minX, x1: maxX, y0: minY, y1: maxY, width: maxX - minX + 1, height: maxY - minY + 1, area: n, rgb, hue: hueOf(rgb[0], rgb[1], rgb[2]) })
          }
        }
      }
      const axisTol = Math.max(4, Math.round(bh * 0.02))
      const bars = comps
        .filter(c => c.width >= 3 && c.height >= 5 && (f.bottom - c.y1) <= axisTol)
        .map(c => ({
          xCenter: Math.round((c.x0 + c.x1) / 2),
          yTop: c.y0, width: c.width, height: c.height, rgb: c.rgb, hue: c.hue,
        }))
        .sort((a, b) => a.xCenter - b.xCenter)
      // 色相聚类
      const centers = [], assign = new Array(bars.length).fill(0)
      for (let i = 0; i < bars.length; i++) {
        const hue = bars[i].hue
        if (hue == null) continue
        let best = -1, bestD = 999
        for (let k = 0; k < centers.length; k++) {
          const dd = Math.min(Math.abs(hue - centers[k]), 360 - Math.abs(hue - centers[k]))
          if (dd < bestD) { bestD = dd; best = k }
        }
        if (best >= 0 && bestD <= 25) assign[i] = best
        else { centers.push(hue); assign[i] = centers.length - 1 }
      }
      bars.forEach((b, i) => { b.series = assign[i] })
      return bars
    }

    function detectCaps(imgData, W, f, bars) {
      const d = imgData.data
      return bars.map(bar => {
        const xa = Math.max(f.left, bar.xCenter - Math.round(bar.width * 0.6))
        const xb = Math.min(f.right, bar.xCenter + Math.round(bar.width * 0.6))
        for (let y = Math.max(f.top + 1, bar.yTop - 60); y < bar.yTop; y++) {
          let n = 0, runS = -1, runE = -1
          for (let x = xa; x <= xb; x++) {
            const p = (y * W + x) * 4
            const l = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]
            const chroma = Math.max(d[p], d[p + 1], d[p + 2]) - Math.min(d[p], d[p + 1], d[p + 2])
            if (l < 150 && chroma < MAX_CHROMA_FOR_DARK) { n++; if (runS < 0) runS = x; runE = x }
          }
          if (n >= 3 && (runE - runS + 1) >= 3) return y
        }
        return null
      })
    }

    function makeCalib(refs) {
      const pts = refs.filter(r => Number.isFinite(r.px) && Number.isFinite(r.value))
        .map(r => [Number(r.px), Number(r.value)])
      if (pts.length < 2) throw new Error('需要两个参考点')
      const n = pts.length
      const sx = pts.reduce((s, p) => s + p[0], 0), sy = pts.reduce((s, p) => s + p[1], 0)
      const sxx = pts.reduce((s, p) => s + p[0] * p[0], 0), sxy = pts.reduce((s, p) => s + p[0] * p[1], 0)
      const den = n * sxx - sx * sx
      if (Math.abs(den) < 1e-9) throw new Error('两个参考点的像素行相同')
      const a = (n * sxy - sx * sy) / den, b = (sy - a * sx) / n
      return (px) => Number((a * px + b).toFixed(6))
    }

    // ---------------- 面板 UI ----------------
    const CSS = `
      .feg { font: 13px/1.5 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif; color: #1f2937; }
      .feg-bar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
      .feg-btn { padding: 5px 12px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; cursor: pointer; font-size: 13px; }
      .feg-btn:hover { background: #f1f5f9; }
      .feg-btn.primary { background: #1f3a5f; color: #fff; border-color: #1f3a5f; }
      .feg-status { color: #64748b; }
      .feg-canvas-wrap { border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px; background: #fafafa; overflow: auto; max-height: 460px; margin-bottom: 10px; }
      .feg canvas { display: block; max-width: 100%; height: auto; cursor: crosshair; }
      .feg-calib { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
      .feg-calib label { display: flex; gap: 6px; align-items: center; color: #334155; }
      .feg-calib input { width: 78px; padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 5px; font-size: 13px; }
      .feg-table-wrap { max-height: 300px; overflow: auto; border: 1px solid #e2e8f0; border-radius: 8px; }
      .feg table { border-collapse: collapse; width: 100%; font-size: 12px; }
      .feg th, .feg td { padding: 4px 8px; border-bottom: 1px solid #eef2f7; text-align: right; }
      .feg th { background: #f8fafc; position: sticky; top: 0; text-align: right; font-weight: 600; }
      .feg th:first-child, .feg td:first-child { text-align: left; }
      .feg-hint { color: #94a3b8; font-size: 12px; }
      .feg-swatch { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; vertical-align: middle; }
    `

    function mount(root) {
      root.innerHTML = ''
      const style = document.createElement('style')
      style.textContent = CSS
      root.appendChild(style)

      const wrap = document.createElement('div')
      wrap.className = 'feg'
      wrap.innerHTML = `
        <div class="feg-bar">
          <input type="file" class="feg-file" accept="image/png,image/jpeg" />
          <button class="feg-btn feg-redetect">重新识别</button>
          <span class="feg-status">选择一张插图的 PNG 或 JPEG（先裁剪到单张图）</span>
        </div>
        <div class="feg-canvas-wrap"><canvas class="feg-canvas" style="display:none"></canvas></div>
        <div class="feg-calib">
          <label>参考点 1：像素行 <input class="feg-px0" type="number" step="1" /></label>
          <label>数值 <input class="feg-v0" type="number" step="any" /></label>
          <label>参考点 2：像素行 <input class="feg-px1" type="number" step="1" /></label>
          <label>数值 <input class="feg-v1" type="number" step="any" /></label>
          <button class="feg-btn primary feg-extract">提取</button>
          <button class="feg-btn feg-csv">下载 CSV</button>
        </div>
        <div class="feg-hint">提示：在图上点击任意位置可把该像素行填入参考点 1，再填对应数值。</div>
        <div class="feg-table-wrap"><table><thead><tr>
          <th>系列</th><th>像素 x</th><th>柱顶像素 y</th><th>数值</th><th>误差棒帽</th><th>上界</th>
        </tr></thead><tbody class="feg-tbody"><tr><td colspan="6" class="feg-hint">尚未提取</td></tr></tbody></table></div>
      `
      root.appendChild(wrap)

      const $ = (sel) => wrap.querySelector(sel)
      const el = {
        file: $('.feg-file'), redetect: $('.feg-redetect'), status: $('.feg-status'),
        canvas: $('.feg-canvas'), cwrap: $('.feg-canvas-wrap'),
        px0: $('.feg-px0'), v0: $('.feg-v0'), px1: $('.feg-px1'), v1: $('.feg-v1'),
        extract: $('.feg-extract'), csv: $('.feg-csv'), tbody: $('.feg-tbody'),
      }

      const state = { imgData: null, W: 0, H: 0, frame: null, yTicks: [], bars: [], caps: [], rows: [], hover: null }
      let activePxInput = 0

      function setStatus(t) { el.status.textContent = t }

      function drawOverlay() {
        const c = el.canvas
        const ctx = c.getContext('2d')
        ctx.clearRect(0, 0, c.width, c.height)
        if (!state.imgData) return
        ctx.putImageData(state.imgData, 0, 0)
        const f = state.frame
        if (!f) return
        ctx.save()
        ctx.strokeStyle = 'rgba(220,38,38,.55)'
        ctx.lineWidth = Math.max(1, Math.round(state.W / 800))
        ctx.strokeRect(f.left, f.top, f.right - f.left, f.bottom - f.top)
        // y 刻度
        ctx.strokeStyle = 'rgba(37,99,235,.7)'
        for (const y of state.yTicks) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(Math.max(0, f.left - 4), y); ctx.stroke()
        }
        // 柱顶
        ctx.fillStyle = 'rgba(22,163,74,.85)'
        const r = Math.max(2, Math.round(state.W / 500))
        for (const b of state.bars) {
          ctx.beginPath(); ctx.arc(b.xCenter, b.yTop, r, 0, Math.PI * 2); ctx.fill()
        }
        // 误差棒帽
        ctx.strokeStyle = 'rgba(217,119,6,.9)'
        ctx.lineWidth = Math.max(1, Math.round(state.W / 900))
        for (const cap of state.caps) {
          if (cap == null) continue
          ctx.beginPath(); ctx.moveTo(0, cap); ctx.lineTo(state.W, cap); ctx.stroke()
        }
        ctx.restore()
      }

      function detect() {
        if (!state.imgData) return
        const { imgData, W, H } = state
        setStatus('识别中…')
        try {
          const dark = buildMasks(imgData, W, H)
          const f = detectFrame(dark, W, H)
          const yTicks = detectTicks(dark, W, H, f, 'y')
          const bars = detectBars(imgData, W, H, f)
          const caps = detectCaps(imgData, W, f, bars)
          Object.assign(state, { frame: f, yTicks, bars, caps })
          drawOverlay()
          // 预填参考点：取刻度列表的首末
          const ys = yTicks.slice().sort((a, b) => b - a)
          if (ys.length >= 2) {
            el.px0.value = Math.round(ys[0])      // 最下面（数值最小）
            el.px1.value = Math.round(ys[ys.length - 1]) // 最上面（数值最大）
          } else if (bars.length >= 2) {
            el.px0.value = ''; el.px1.value = ''
          }
          setStatus(`识别完成：绘图区 ${f.right - f.left}×${f.bottom - f.top}px，y 刻度 ${yTicks.length} 个，柱 ${bars.length} 根，误差棒帽 ${caps.filter(c => c != null).length} 个`)
        } catch (e) {
          setStatus('识别失败：' + e.message)
        }
      }

      function loadFile(file) {
        const url = URL.createObjectURL(file)
        const img = new Image()
        img.onload = () => {
          const off = document.createElement('canvas')
          off.width = img.naturalWidth; off.height = img.naturalHeight
          const octx = off.getContext('2d', { willReadFrequently: true })
          octx.drawImage(img, 0, 0)
          state.imgData = octx.getImageData(0, 0, off.width, off.height)
          state.W = off.width; state.H = off.height
          el.canvas.width = off.width; el.canvas.height = off.height
          el.canvas.style.display = 'block'
          URL.revokeObjectURL(url)
          detect()
        }
        img.onerror = () => setStatus('无法读取该图片')
        img.src = url
      }

      function renderRows() {
        if (!state.rows.length) {
          el.tbody.innerHTML = '<tr><td colspan="6" class="feg-hint">未提取到数据</td></tr>'
          return
        }
        const fmt = (v) => (v == null ? '—' : (Number.isInteger(v) ? String(v) : v.toFixed(4)))
        el.tbody.innerHTML = state.rows.map(r => `
          <tr>
            <td><span class="feg-swatch" style="background:rgb(${r.rgb.join(',')})"></span>${r.series + 1}</td>
            <td>${r.xPixel}</td><td>${r.yPixel}</td><td><b>${fmt(r.y)}</b></td>
            <td>${r.capPixel ?? '—'}</td><td>${fmt(r.yUpper)}</td>
          </tr>`).join('')
      }

      function extract() {
        try {
          const toValue = makeCalib([
            { px: Number(el.px0.value), value: Number(el.v0.value) },
            { px: Number(el.px1.value), value: Number(el.v1.value) },
          ])
          state.rows = state.bars.map((b, i) => ({
            series: b.series, rgb: b.rgb, xPixel: b.xCenter, yPixel: b.yTop,
            capPixel: state.caps[i], y: toValue(b.yTop),
            yUpper: state.caps[i] == null ? null : toValue(state.caps[i]),
          }))
          renderRows()
          setStatus(`提取完成：${state.rows.length} 行`)
        } catch (e) {
          setStatus('提取失败：' + e.message)
        }
      }

      function downloadCsv() {
        if (!state.rows.length) { setStatus('请先提取'); return }
        const head = 'series,xPixel,yPixel,value,capPixel,upperValue'
        const body = state.rows.map(r => [r.series + 1, r.xPixel, r.yPixel, r.y ?? '', r.capPixel ?? '', r.yUpper ?? ''].join(','))
        const blob = new Blob([head + '\n' + body.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' })
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = 'figextract.csv'
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 2000)
      }

      // 点击画布 → 把该像素行填入参考点
      el.canvas.addEventListener('click', (ev) => {
        if (!state.imgData) return
        const rect = el.canvas.getBoundingClientRect()
        const sx = state.W / rect.width, sy = state.H / rect.height
        const py = Math.round((ev.clientY - rect.top) * sy)
        const target = activePxInput === 0 ? el.px0 : el.px1
        target.value = py
        activePxInput = activePxInput === 0 ? 1 : 0
        setStatus(`已把像素行 ${py} 填入参考点，点击切换到另一个参考点`)
      })

      el.file.addEventListener('change', (ev) => {
        const f = ev.target.files && ev.target.files[0]
        if (f) loadFile(f)
      })
      el.redetect.addEventListener('click', detect)
      el.extract.addEventListener('click', extract)
      el.csv.addEventListener('click', downloadCsv)

      return () => { root.innerHTML = '' }
    }

    function Panel() {
      const ref = React.useRef(null)
      React.useEffect(() => {
        const dispose = mount(ref.current)
        return () => dispose && dispose()
      }, [])
      return h('div', { ref, style: { padding: '4px 2px' } })
    }

    // 同一个面板挂两处：
    //   plugins.bundle.config —— 插件详情页（点插件名进去的那个页面），key 用包名
    //   settings.plugin.item  —— 设置 → 插件 列表里的条目，key 用插件行 id
    const PACKAGE_NAME = '@dakougui/dsh-figextract'
    const ROW_ID = 'figextract'

    return {
      inject: ['slots'],
      apply(ctx) {
        // 固定在设置页：插件详情页 + 插件列表条目
        ctx.slots.inject('plugins.bundle.config', function* () {
          yield ctx.slots.register(
            { name: 'plugins.bundle.config', key: PACKAGE_NAME, order: 10 },
            Panel,
          )
        })
        ctx.slots.inject('settings.plugin.item', function* () {
          yield ctx.slots.register(
            { name: 'settings.plugin.item', id: ROW_ID, key: ROW_ID, order: 40 },
            Panel,
          )
        })

        // 侧边栏标签页：better-sidebar 是可选依赖。
        // 装了就用 ctx.betterSidebar.registerTab 挂一个常驻标签，
        // 没装则静默跳过，设置页里的面板照常可用。
        try {
          if (typeof ctx.inject === 'function') {
            ctx.inject(['betterSidebar'], (sub) => {
              sub.effect(() => sub.betterSidebar.registerTab({
                id: 'figextract:panel',
                title: '图数据提取',
                component: Panel,
              }))
            })
          }
        } catch (err) {
          console.warn('[figextract] sidebar tab not registered:', err && err.message)
        }
      },
    }
  },
})
