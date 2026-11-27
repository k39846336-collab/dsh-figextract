// dsh-figextract 宿主半身：注册 figextract 工具
// 里程碑 M1：无界面的完整命令行式提取（Agent 直接调用），后续里程碑加客户端面板
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { runPipeline, toCsv } from './src/extract.js'

export const inject = ['tools']

const PARAMETERS = {
  type: 'object',
  properties: {
    imagePath: {
      type: 'string',
      description: 'Absolute path to a PNG or JPEG figure. PDF figures must be converted first.',
    },
    action: {
      type: 'string',
      enum: ['inspect', 'extract', 'save'],
      description:
        'inspect reports the detected plot frame, axis tick pixel positions, colour series and bar count without needing calibration. ' +
        'extract runs the full pipeline and returns numeric rows. save also writes the rows to a CSV file.',
    },
    yRefs: {
      type: 'array',
      description:
        'Two or more y-axis calibration points as { px, value }, where px is the pixel row of a known tick and value is its numeric label. ' +
        'Read the tick pixel positions from an earlier inspect call.',
      items: {
        type: 'object',
        properties: { px: { type: 'number' }, value: { type: 'number' } },
        required: ['px', 'value'],
      },
    },
    xRefs: {
      type: 'array',
      description: 'Two or more x-axis calibration points as { px, value }. Omit for single-series bar charts.',
      items: {
        type: 'object',
        properties: { px: { type: 'number' }, value: { type: 'number' } },
        required: ['px', 'value'],
      },
    },
    yScale: { type: 'string', enum: ['linear', 'log'], description: 'y-axis scale. Defaults to linear.' },
    xScale: { type: 'string', enum: ['linear', 'log'], description: 'x-axis scale. Defaults to linear.' },
    yTickValues: {
      type: 'array',
      description: 'Optional shortcut: numeric labels of the detected y ticks, bottom to top, instead of yRefs.',
      items: { type: 'number' },
    },
    outPath: {
      type: 'string',
      description: 'Required for save: absolute CSV destination path. Parent directories are created.',
    },
    darkThreshold: { type: 'number', description: 'Luma below this counts as a dark axis/line pixel. Default 128.' },
    minChroma: { type: 'number', description: 'Minimum colour saturation for a pixel to belong to a data series. Default 24.' },
    maxCapRise: { type: 'number', description: 'How many pixels above a bar top to search for an error-bar cap. Default 60.' },
  },
  required: ['imagePath', 'action'],
}

function buildOptions(args, config) {
  const opts = { ...args }
  opts.darkThreshold = args.darkThreshold ?? config?.defaultDarkThreshold ?? 128
  opts.minChroma = args.minChroma ?? config?.defaultMinChroma ?? 24
  return opts
}

function summarize(report) {
  const lines = []
  lines.push(`image ${report.image.width}x${report.image.height} (${report.image.format})`)
  lines.push(`frame left=${report.frame.left} right=${report.frame.right} top=${report.frame.top} bottom=${report.frame.bottom} boxed=${report.frame.hasFullBox}`)
  lines.push(`y ticks (${report.ticks.y.length}): ${report.ticks.y.join(', ') || '—'}`)
  lines.push(`x ticks (${report.ticks.x.length}): ${report.ticks.x.join(', ') || '—'}`)
  lines.push(`series (${report.series.length}): ${report.series.map(s => `#${s.id} ${s.color} ${s.count} bars`).join(' | ') || '—'}`)
  lines.push(`bars detected: ${report.stats.bars}; components ${report.stats.components}; coloured pixels ${report.stats.coloredPixels}`)
  if (report.calib.y) lines.push(`y calibration ${report.calib.y.scale}: residuals ${report.calib.y.residuals.join(', ')}`)
  return lines.join('\n')
}

export function apply(ctx, config) {
  ctx.tools.register({
    name: 'figextract',
    description:
      'Extract plotted values from a figure image (PNG/JPEG). Detects the plot frame, axis ticks, colour-coded bar series and error-bar caps automatically, ' +
      'then converts pixel positions to numbers using two or more axis reference points. ' +
      'Start with action=inspect to read tick pixel positions, then call action=extract with yRefs to get values, or action=save to write a CSV.',
    parameters: PARAMETERS,
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          summary: { type: 'string' },
          outPath: { type: 'string' },
          report: { type: 'object' },
        },
        required: ['ok', 'summary'],
      },
      render: (_args, value) => {
        const text = [value.summary, value.outPath ? `CSV written: ${value.outPath}` : ''].filter(Boolean).join('\n')
        return [{ type: 'text', text }]
      },
    },
    isConcurrencySafe: () => true,
    presentCall: (args) => ({ card: 'generic', title: 'figextract', kind: 'read', rawInput: args }),
    async execute(args) {
      const imagePath = String(args.imagePath ?? '').trim()
      if (!imagePath) throw new Error('imagePath is required')
      const abs = resolve(imagePath)
      const buffer = readFileSync(abs)
      const report = runPipeline(buffer, buildOptions(args, config))

      if (args.action === 'inspect') {
        return { ok: true, summary: summarize(report), report: { ...report, rows: undefined } }
      }
      if (args.action === 'extract') {
        if (!report.calib.y) {
          throw new Error('y calibration missing: pass yRefs (pixel row + tick value) or yTickValues for the detected ticks')
        }
        return { ok: true, summary: summarize(report) + `\nrows: ${report.rows.length}`, report }
      }
      if (args.action === 'save') {
        if (!args.outPath) throw new Error('outPath is required for action=save')
        if (!report.calib.y) throw new Error('y calibration missing: pass yRefs or yTickValues')
        const out = resolve(String(args.outPath))
        mkdirSync(dirname(out), { recursive: true })
        writeFileSync(out, toCsv(report.rows), 'utf8')
        return { ok: true, summary: summarize(report) + `\nrows: ${report.rows.length}`, outPath: out, report: { ...report, rows: undefined } }
      }
      throw new Error(`unknown action: ${args.action}`)
    },
  })
}
