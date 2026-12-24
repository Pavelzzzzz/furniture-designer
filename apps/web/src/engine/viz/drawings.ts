/**
 * Размерные чертежи деталей (SVG): контур панели, проставленные размеры
 * ширины/высоты, кромка, отверстия присадки и основная надпись.
 * Чистые функции — пригодны для тестов и для PDF-экспорта.
 */
import type { BoredPart } from '@/engine/boring'
import type { Part } from '@/engine/model/project'

export interface DrawingOptions {
  /** пикселей на мм (по умолчанию 0.45) */
  scale?: number
  /** материал для основной надписи */
  materialName?: string
}

const PAD_L = 64
const PAD_R = 32
const PAD_T = 42
const PAD_B = 78
const TITLE_W = 180
const TITLE_H = 118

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

function dimHorizontal(x1: number, x2: number, y: number, label: string): string {
  const mid = (x1 + x2) / 2
  return `<g stroke="#0f172a" stroke-width="1" fill="none">`
    + `<line x1="${fmt(x1)}" y1="${fmt(y)}" x2="${fmt(x2)}" y2="${fmt(y)}"/>`
    + `<line x1="${fmt(x1)}" y1="${fmt(y - 4)}" x2="${fmt(x1)}" y2="${fmt(y + 4)}"/>`
    + `<line x1="${fmt(x2)}" y1="${fmt(y - 4)}" x2="${fmt(x2)}" y2="${fmt(y + 4)}"/>`
    + `<line x1="${fmt(x1)}" y1="${fmt(y - 2)}" x2="${fmt(x1 - 3)}" y2="${fmt(y)}"/>`
    + `<line x1="${fmt(x1 - 3)}" y1="${fmt(y)}" x2="${fmt(x1)}" y2="${fmt(y + 2)}"/>`
    + `<line x1="${fmt(x2)}" y1="${fmt(y - 2)}" x2="${fmt(x2 + 3)}" y2="${fmt(y)}"/>`
    + `<line x1="${fmt(x2 + 3)}" y1="${fmt(y)}" x2="${fmt(x2)}" y2="${fmt(y + 2)}"/>`
    + `</g>`
    + `<text x="${fmt(mid)}" y="${fmt(y - 6)}" font-size="12" text-anchor="middle" fill="#0f172a">${escapeXml(label)}</text>`
}

function dimVertical(x: number, y1: number, y2: number, label: string): string {
  const mid = (y1 + y2) / 2
  return `<g stroke="#0f172a" stroke-width="1" fill="none">`
    + `<line x1="${fmt(x)}" y1="${fmt(y1)}" x2="${fmt(x)}" y2="${fmt(y2)}"/>`
    + `<line x1="${fmt(x - 4)}" y1="${fmt(y1)}" x2="${fmt(x + 4)}" y2="${fmt(y1)}"/>`
    + `<line x1="${fmt(x - 4)}" y1="${fmt(y2)}" x2="${fmt(x + 4)}" y2="${fmt(y2)}"/>`
    + `<line x1="${fmt(x - 2)}" y1="${fmt(y1)}" x2="${fmt(x)}" y2="${fmt(y1 - 3)}"/>`
    + `<line x1="${fmt(x)}" y1="${fmt(y1 - 3)}" x2="${fmt(x + 2)}" y2="${fmt(y1)}"/>`
    + `<line x1="${fmt(x - 2)}" y1="${fmt(y2)}" x2="${fmt(x)}" y2="${fmt(y2 + 3)}"/>`
    + `<line x1="${fmt(x)}" y1="${fmt(y2 + 3)}" x2="${fmt(x + 2)}" y2="${fmt(y2)}"/>`
    + `</g>`
    + `<text x="${fmt(x - 8)}" y="${fmt(mid)}" font-size="12" text-anchor="middle" fill="#0f172a" transform="rotate(-90 ${fmt(x - 8)} ${fmt(mid)})">${escapeXml(label)}</text>`
}

/** Черновик/деталь без присадки -> BoredPart с пустым списком отверстий. */
export function partToBoredPart(part: Part): BoredPart {
  return {
    partId: part.id,
    name: part.name,
    numbers: [part.number],
    width: part.width,
    height: part.height,
    quantity: part.quantity,
    holes: [],
  }
}

/**
 * Размерный чертёж одной детали: прямоугольник, кромка по сторонам
 * (утолщённая линия), отверстия присадки, размеры и штамп.
 */
export function partDrawingSvg(
  part: BoredPart,
  partMeta: Pick<Part, 'depth' | 'edgeBanding' | 'grainDirection' | 'number'> | undefined,
  opts: DrawingOptions = {},
): string {
  const scale = opts.scale ?? 0.45
  const materialName = opts.materialName ?? ''
  const w = Math.max(part.width * scale, 10)
  const h = Math.max(part.height * scale, 10)
  const totalW = PAD_L + w + PAD_R + TITLE_W
  const totalH = PAD_T + h + PAD_B
  const ox = PAD_L
  const oy = PAD_T

  // Кромка: рисуем утолщённые линии по сторонам.
  const edge = partMeta?.edgeBanding
  const edgeSvg = edge
    ? [
        edge.top ? `<line x1="${fmt(ox)}" y1="${fmt(oy)}" x2="${fmt(ox + w)}" y2="${fmt(oy)}" stroke="#2563eb" stroke-width="4"/>` : '',
        edge.bottom ? `<line x1="${fmt(ox)}" y1="${fmt(oy + h)}" x2="${fmt(ox + w)}" y2="${fmt(oy + h)}" stroke="#2563eb" stroke-width="4"/>` : '',
        edge.left ? `<line x1="${fmt(ox)}" y1="${fmt(oy)}" x2="${fmt(ox)}" y2="${fmt(oy + h)}" stroke="#2563eb" stroke-width="4"/>` : '',
        edge.right ? `<line x1="${fmt(ox + w)}" y1="${fmt(oy)}" x2="${fmt(ox + w)}" y2="${fmt(oy + h)}" stroke="#2563eb" stroke-width="4"/>` : '',
      ].join('')
    : ''

  // Отверстия (координаты от левого/верхнего края панели).
  const holesSvg = part.holes.map((hole) => {
    const cx = ox + hole.x * scale
    const cy = oy + hole.y * scale
    const r = Math.max((hole.diameter / 2) * scale, 1.8)
    const isCup = hole.kind === 'hinge_cup'
    const stroke = isCup ? '#b91c1c' : '#1d4ed8'
    const fill = isCup ? '#fecaca' : '#bfdbfe'
    return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>${
      isCup
        ? `<line x1="${fmt(cx - r - 3)}" y1="${fmt(cy)}" x2="${fmt(cx + r + 3)}" y2="${fmt(cy)}" stroke="${stroke}" stroke-width="0.75"/>`
        + `<line x1="${fmt(cx)}" y1="${fmt(cy - r - 3)}" x2="${fmt(cx)}" y2="${fmt(cy + r + 3)}" stroke="${stroke}" stroke-width="0.75"/>`
        : ''}`
  }).join('')

  const partsCount = part.holes.length
  const holeDiameters = [...new Set(part.holes.map(h => h.diameter))].sort((a, b) => a - b)
  const holeSummary = partsCount > 0
    ? `Отверстия: ${partsCount} шт (${holeDiameters.map(d => `Ø${d}`).join(', ')})`
    : 'Без присадки'

  const depth = partMeta?.depth ?? 16
  const grain = partMeta?.grainDirection === 'vertical'
    ? 'Древесина: вдоль высоты'
    : partMeta?.grainDirection === 'horizontal'
      ? 'Древесина: вдоль ширины'
      : 'Направление древесины: любое'

  const titleX = ox + w + PAD_R
  const titleTop = oy
  const titleLines = [
    { y: 20, text: `Деталь №${part.numbers.join(', ')}`, bold: true },
    { y: 40, text: part.name },
    { y: 60, text: `Габарит: ${part.width}×${part.height}×${depth} мм` },
    { y: 78, text: `Материал: ${materialName || '—'}` },
    { y: 96, text: `Кол-во: ${part.quantity} шт` },
    { y: 114, text: grain },
  ]

  const titleSvg = `<rect x="${fmt(titleX)}" y="${fmt(titleTop)}" width="${TITLE_W}" height="${TITLE_H}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.5"/>`
    + `<line x1="${fmt(titleX)}" y1="${fmt(titleTop + 26)}" x2="${fmt(titleX + TITLE_W)}" y2="${fmt(titleTop + 26)}" stroke="#94a3b8" stroke-width="1"/>${
      titleLines.map((line, i) => {
        const y = i === 0 ? titleTop + 18 : titleTop + line.y
        return `<text x="${fmt(titleX + 8)}" y="${fmt(y)}" font-size="11" font-weight="${line.bold ? '700' : '400'}" fill="#0f172a">${escapeXml(line.text)}</text>`
      }).join('')
    }<text x="${fmt(titleX + 8)}" y="${fmt(titleTop + TITLE_H + 18)}" font-size="10" fill="#334155">${escapeXml(holeSummary)}</text>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(totalW)} ${fmt(totalH)}" width="${fmt(totalW)}" height="${fmt(totalH)}" role="img" data-part="${escapeXml(part.name)}">`
    + `<rect x="${fmt(ox)}" y="${fmt(oy)}" width="${fmt(w)}" height="${fmt(h)}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.5"/>`
    + `<text x="${fmt(ox)}" y="18" font-size="13" font-weight="600" fill="#0f172a">${escapeXml(`№${part.numbers.join(', ')} ${part.name}`)}</text>${
      edgeSvg}${holesSvg
    }${dimHorizontal(ox, ox + w, oy + h + 28, `${part.width} мм`)
    }${dimVertical(ox - 28, oy, oy + h, `${part.height} мм`)
    }${titleSvg
    }</svg>`
}

/** Сводный список деталей на одном листе (таблица спецификации) для PDF. */
export function drawingsIndexSvg(
  parts: Array<{ part: BoredPart, materialName: string, depth: number }>,
  projectName: string,
): string {
  const rowH = 22
  const width = 760
  const height = 80 + Math.max(parts.length, 1) * rowH + 20
  const rows = parts.map((entry, i) => {
    const y = 70 + i * rowH
    const { part, materialName, depth } = entry
    const bg = i % 2 === 0 ? '#ffffff' : '#f1f5f9'
    return `<rect x="20" y="${fmt(y - 15)}" width="${width - 40}" height="${rowH}" fill="${bg}"/>`
      + `<text x="28" y="${fmt(y)}" font-size="11" fill="#0f172a">№${escapeXml(part.numbers.join(', '))}</text>`
      + `<text x="82" y="${fmt(y)}" font-size="11" fill="#0f172a">${escapeXml(part.name)}</text>`
      + `<text x="300" y="${fmt(y)}" font-size="11" fill="#0f172a">${part.width}×${part.height}×${depth}</text>`
      + `<text x="430" y="${fmt(y)}" font-size="11" fill="#0f172a">${escapeXml(materialName)}</text>`
      + `<text x="600" y="${fmt(y)}" font-size="11" fill="#0f172a">${part.quantity} шт · ${part.holes.length} отв.</text>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">`
    + `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`
    + `<text x="20" y="30" font-size="16" font-weight="700" fill="#0f172a">${escapeXml(`Спецификация деталей · ${projectName}`)}</text>`
    + `<text x="20" y="52" font-size="11" fill="#475569">Всего позиций: ${parts.length}</text>${
      rows
    }</svg>`
}
