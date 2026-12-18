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
        ? `<text x="${fmt(x + w / 2)}" y="${fmt(y + h / 2)}" font-size="10" text-anchor="middle" dominant-baseline="middle" fill="#1f2937">${escapeXml(p.name)}${p.rotated ? ' (90°)' : ''}</text>`
        : ''
      return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" fill="${color}" stroke="#2563eb" stroke-width="1"/>${label}`
    }).join('')
    return `<g data-sheet="${si}"><rect x="${fmt(ox)}" y="0" width="${fmt(maxW)}" height="${fmt(maxH)}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.5"/>${parts}<text x="${fmt(ox + maxW / 2)}" y="-4" font-size="11" text-anchor="middle" fill="#334155">Лист ${si + 1} · ${sheet.sheetWidth}×${sheet.sheetHeight} мм · ${sheet.utilization.toFixed(1)}%</text></g>`
  }).join('')

  // Отступ сверху под подписи листов.
  const header = 16
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(totalW)} ${fmt(totalH + header)}" width="${fmt(totalW)}" height="${fmt(totalH + header)}" role="img"><g transform="translate(0,${header})">${body}</g></svg>`
}

/**
 * Карта присадки: по одной панели на BoredPart, отверстия — кружки.
 * Ø5 (32-я система) и Ø35 (чашки петли) различимы по радиусу; чашки
 * подписаны. Координаты мм -> px через scale.
 */
export function boringMapSvg(parts: BoredPart[], opts: SvgMapOptions = {}): string {
  const scale = opts.scale ?? 0.1
  const gap = opts.gap ?? 32

  if (parts.length === 0)
    return '<svg xmlns="http://www.w3.org/2000/svg" role="img"></svg>'

  const maxH = Math.max(...parts.map(p => p.height)) * scale
  const maxW = Math.max(...parts.map(p => p.width)) * scale
  const totalW = parts.length * maxW + (parts.length - 1) * gap

  const body = parts.map((part, pi) => {
    const ox = pi * (maxW + gap)
    const holes = part.holes.map((h) => {
      const r = Math.max((h.diameter / 2) * scale, 1)
      const cx = ox + h.x * scale
      const cy = h.y * scale
      const fill = h.kind === 'hinge_cup' ? '#fca5a5' : '#93c5fd'
      const stroke = h.kind === 'hinge_cup' ? '#b91c1c' : '#1d4ed8'
      return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${fill}" stroke="${stroke}" stroke-width="0.75"/>`
    }).join('')
    const label = opts.labels !== false
      ? `<text x="${fmt(ox + maxW / 2)}" y="-4" font-size="11" text-anchor="middle" fill="#334155">${escapeXml(part.name)} · ${part.holes.length} отв. × ${part.quantity}</text>`
      : ''
    return `<g data-part="${pi}">${label}<rect x="${fmt(ox)}" y="0" width="${fmt(maxW)}" height="${fmt(maxH)}" fill="#f8fafc" stroke="#0f172a" stroke-width="1"/>${holes}</g>`
  }).join('')

  const header = 16
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(totalW)} ${fmt(maxH + header)}" width="${fmt(totalW)}" height="${fmt(maxH + header)}" role="img"><g transform="translate(0,${header})">${body}</g></svg>`
}
