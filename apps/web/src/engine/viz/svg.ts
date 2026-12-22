/**
 * Фаза 2: SVG-визуализация производственных карт.
 *
 * Чистые функции-генераторы SVG-строк (без DOM) — удобно тестировать
 * в node-окружении и встраивать через v-html или экспорт в файл:
 * - sheetMapSvg  — карты раскроя листов (позиции деталей, утилизация);
 * - boringMapSvg — карта присадки панели (отверстия 32-й системы, чашки).
 */
import type { BoredPart } from '@/engine/boring'
import type { SheetLayout } from '@/engine/nesting/guillotine'

export interface SvgMapOptions {
  /** пикселей на мм, по умолчанию 0.1 */
  scale?: number
  /** зазор между листами/панелями в px, по умолчанию 24 */
  gap?: number
  /** подписи деталей, по умолчанию true */
  labels?: boolean
}

const SHEET_COLORS = [
  '#dbeafe', // blue-100
  '#dcfce7', // green-100
  '#fef9c3', // yellow-100
  '#fce7f3', // pink-100
  '#e0e7ff', // indigo-100
]

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100)
}

/**
 * Карта раскроя: по одному прямоугольнику листа на каждый SheetLayout,
 * внутри — размеченные позиции деталей. Координаты в мм -> px через scale.
 */
export function sheetMapSvg(sheets: SheetLayout[], opts: SvgMapOptions = {}): string {
  const scale = opts.scale ?? 0.1
  const gap = opts.gap ?? 24
  const labels = opts.labels ?? true

  if (sheets.length === 0)
    return '<svg xmlns="http://www.w3.org/2000/svg" role="img"></svg>'

  const maxW = Math.max(...sheets.map(s => s.sheetWidth)) * scale
  const maxH = Math.max(...sheets.map(s => s.sheetHeight)) * scale
  const totalW = sheets.length * maxW + (sheets.length - 1) * gap
  const totalH = maxH

  const body = sheets.map((sheet, si) => {
    const ox = si * (maxW + gap)
    const color = SHEET_COLORS[si % SHEET_COLORS.length]!
    const parts = sheet.parts.map((p) => {
      const x = ox + p.x * scale
      const y = p.y * scale
      const w = p.width * scale
      const h = p.height * scale
      const label = labels
        ? `<text x="${fmt(x + w / 2)}" y="${fmt(y + h / 2)}" font-size="10" text-anchor="middle" dominant-baseline="middle" fill="#1f2937">№${p.number} ${escapeXml(p.name)}${p.rotated ? ' (90°)' : ''}</text>`
        : ''
      return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" fill="${color}" stroke="#2563eb" stroke-width="1"/>${label}`
    }).join('')
    return `<g data-sheet="${si}"><rect x="${fmt(ox)}" y="0" width="${fmt(maxW)}" height="${fmt(maxH)}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.5"/>${parts}<text x="${fmt(ox + maxW / 2)}" y="-4" font-size="11" text-anchor="middle" fill="#334155">Лист ${si + 1} · ${sheet.sheetWidth}×${sheet.sheetHeight} мм · ${sheet.utilization.toFixed(1)}%</text></g>`
  }).join('')

  // Отступ сверху под подписи листов.
  const header = 16
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(totalW)} ${fmt(totalH + header)}" width="${fmt(totalW)}" height="${fmt(totalH + header)}" role="img"><g transform="translate(0,${header})">${body}</g></svg>`
}

/** Запас холста вокруг панели присадки, чтобы подписи и легенда не обрезались. */
const BORING_PAD_X = 20
const BORING_TITLE_H = 24
const BORING_LEGEND_LINE_H = 14
const BORING_LEGEND_GAP = 8
const BORING_MIN_SLOT_W = 300

function boringLegendLines(part: BoredPart): Array<{ text: string, fill: string }> {
  const kinds = new Set(part.holes.map(h => h.kind))
  const lines: Array<{ text: string, fill: string }> = []
  if (kinds.has('system32'))
    lines.push({ text: '● Ø5 — 32-я система (37 мм от кромки, шаг 32 мм)', fill: '#1d4ed8' })
  if (kinds.has('hinge_cup'))
    lines.push({ text: '● Ø35 — чашки петель (20.5 мм от кромки)', fill: '#b91c1c' })
  return lines
}

/**
 * Карта присадки: по одной панели на BoredPart с крупными значками отверстий,
 * подписями Ø5/Ø35 и легендой. Ø5 (32-я система) и Ø35 (чашки петли)
 * различимы по цвету, радиусу и перекрестию; даже при малом масштабе маркеры
 * не меньше 2.5/5 px, чтобы их было видно на экране.
 */
export function boringMapSvg(parts: BoredPart[], opts: SvgMapOptions = {}): string {
  const scale = opts.scale ?? 0.1
  const gap = opts.gap ?? 32
  const labels = opts.labels !== false

  if (parts.length === 0)
    return '<svg xmlns="http://www.w3.org/2000/svg" role="img"></svg>'

  const slots = parts.map((part) => {
    const panelW = Math.max(part.width * scale, 2)
    const panelH = Math.max(part.height * scale, 2)
    const legend = labels ? boringLegendLines(part) : []
    const legendH = legend.length * BORING_LEGEND_LINE_H + (legend.length ? BORING_LEGEND_GAP : 0)
    const slotW = Math.max(
      panelW + BORING_PAD_X * 2,
      labels ? BORING_MIN_SLOT_W : 0,
    )
    const slotH = (labels ? BORING_TITLE_H : 0) + panelH + (labels ? legendH : 0) + 12
    return { part, panelW, panelH, slotW, slotH, legend }
  })
  const totalW = slots.reduce((sum, s) => sum + s.slotW, 0) + gap * (slots.length - 1)
  const totalH = Math.max(...slots.map(s => s.slotH))

  let ox = 0
  const body = slots.map(({ part, panelW, panelH, slotW, legend }, pi) => {
    const px = ox + (slotW - panelW) / 2
    const panelTop = labels ? BORING_TITLE_H : 0
    let firstSystem32 = true
    const holes = part.holes.map((h) => {
      const isCup = h.kind === 'hinge_cup'
      const cx = px + h.x * scale
      const cy = panelTop + h.y * scale
      // Размер значка не опускается ниже читаемого на экране.
      const r = Math.max((h.diameter / 2) * scale, isCup ? 5 : 2.5)
      const fill = isCup ? '#fca5a5' : '#93c5fd'
      const stroke = isCup ? '#b91c1c' : '#1d4ed8'
      const cross = isCup
        ? [
            `<line x1="${fmt(cx - r - 2)}" y1="${fmt(cy)}" x2="${fmt(cx + r + 2)}" y2="${fmt(cy)}" stroke="${stroke}" stroke-width="0.75"/>`,
            `<line x1="${fmt(cx)}" y1="${fmt(cy - r - 2)}" x2="${fmt(cx)}" y2="${fmt(cy + r + 2)}" stroke="${stroke}" stroke-width="0.75"/>`,
          ].join('')
        : ''
      let holeLabel = ''
      if (labels && isCup) {
        holeLabel = `<text x="${fmt(cx + r + 4)}" y="${fmt(cy + 3)}" font-size="9" fill="${stroke}">Ø35</text>`
      } else if (labels && firstSystem32) {
        firstSystem32 = false
        holeLabel = `<text x="${fmt(cx + r + 4)}" y="${fmt(cy + 3)}" font-size="9" fill="${stroke}">Ø5 · шаг 32</text>`
      }
      return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>${cross}${holeLabel}`
    }).join('')

    const title = labels
      ? `<text x="${fmt(ox + slotW / 2)}" y="15" font-size="11" font-weight="600" text-anchor="middle" fill="#0f172a">№${part.numbers.join(', ')} ${escapeXml(part.name)} · ${part.width}×${part.height} мм · ${part.holes.length} отв. × ${part.quantity}</text>`
      : ''
    const legendTop = panelTop + panelH + BORING_LEGEND_GAP
    const legendSvg = legend.map((line, li) =>
      `<text x="${fmt(ox + slotW / 2)}" y="${fmt(legendTop + 10 + li * BORING_LEGEND_LINE_H)}" font-size="10" text-anchor="middle" fill="${line.fill}">${escapeXml(line.text)}</text>`,
    ).join('')

    const group = `<g data-part="${pi}">${title}`
      + `<rect x="${fmt(px)}" y="${fmt(panelTop)}" width="${fmt(panelW)}" height="${fmt(panelH)}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.5"/>`
      + `${holes}${legendSvg}</g>`
    ox += slotW + gap
    return group
  }).join('')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(totalW)} ${fmt(totalH)}" width="${fmt(totalW)}" height="${fmt(totalH)}" role="img">${body}</svg>`
}
