import type { Part } from '@/engine/model/project'

/**
 * Export parts list to CSV format compatible with Basis-Mebelshchik
 */
export function exportPartsCSV(
  parts: Part[],
  materialName: (id: string) => string,
): string {
  const headers = [
    '№',
    'Наименование',
    'Материал',
    'Длина (мм)',
    'Ширина (мм)',
    'Толщина (мм)',
    'Кол-во',
    'Кромка',
  ]
  const rows: string[] = [headers.join(';')]

  parts.forEach((part) => {
    const edge = [
      part.edgeBanding.top ? 'В' : '',
      part.edgeBanding.right ? 'П' : '',
      part.edgeBanding.bottom ? 'Н' : '',
      part.edgeBanding.left ? 'Л' : '',
    ]
      .filter(Boolean)
      .join('')

    rows.push(
      [
        part.number,
        part.name,
        materialName(part.materialId),
        part.width,
        part.height,
        part.depth,
        part.quantity,
        edge,
      ].join(';'),
    )
  })

  return `\uFEFF${rows.join('\r\n')}` // BOM for Excel
}

/**
 * Export to DXF format (R12) - polylines for each part
 */
export function exportDXF(parts: Part[]): string {
  const lines: string[] = []

  // DXF header
  lines.push('0', 'SECTION', '2', 'HEADER')
  lines.push('0', 'ENDSEC')

  // Entities section
  lines.push('0', 'SECTION', '2', 'ENTITIES')

  let offsetX = 0
  const gap = 10 // mm between parts

  for (const part of parts) {
    // Rectangle as polyline
    const x1 = offsetX
    const y1 = 0
    const x2 = offsetX + part.width
    const y2 = part.height

    lines.push('0', 'POLYLINE', '8', 'PARTS', '66', '1')
    lines.push(
      '0',
      'VERTEX',
      '8',
      'PARTS',
      '10',
      x1.toString(),
      '20',
      y1.toString(),
    )
    lines.push(
      '0',
      'VERTEX',
      '8',
      'PARTS',
      '10',
      x2.toString(),
      '20',
      y1.toString(),
    )
    lines.push(
      '0',
      'VERTEX',
      '8',
      'PARTS',
      '10',
      x2.toString(),
      '20',
      y2.toString(),
    )
    lines.push(
      '0',
      'VERTEX',
      '8',
      'PARTS',
      '10',
      x1.toString(),
      '20',
      y2.toString(),
    )
    lines.push('0', 'SEQEND')

    offsetX += part.width + gap
  }

  lines.push('0', 'ENDSEC')
  lines.push('0', 'EOF')

  return lines.join('\r\n')
}

/**
 * Export hardware list to CSV. Prices are expected pre-converted to `currency`.
 */
export function exportHardwareCSV(
  hardware: Array<{
    name: string
    brand: string
    article: string
    quantity: number
    price?: number
  }>,
  currency: string,
): string {
  const headers = [
    '№',
    'Наименование',
    'Бренд',
    'Артикул',
    'Кол-во',
    `Цена (${currency})`,
    `Сумма (${currency})`,
  ]
  const rows: string[] = [headers.join(';')]

  hardware.forEach((hw, i) => {
    const sum = (hw.price || 0) * hw.quantity
    rows.push(
      [
        i + 1,
        hw.name,
        hw.brand,
        hw.article,
        hw.quantity,
        hw.price || '',
        sum.toFixed(2),
      ].join(';'),
    )
  })

  return `\uFEFF${rows.join('\r\n')}`
}

/**
 * Export project as JSON
 */
export function exportProjectJSON(project: unknown): string {
  return JSON.stringify(project, null, 2)
}
