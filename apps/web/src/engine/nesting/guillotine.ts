import type { NestingAlgorithm } from './algorithms'
import type { Part } from '@/stores/project'

export interface PlacedPart {
  partId: string
  name: string
  x: number
  y: number
  width: number
  height: number
  rotated: boolean
}

export interface SheetLayout {
  sheetWidth: number
  sheetHeight: number
  parts: PlacedPart[]
  utilization: number
}

export interface NestingResult {
  sheets: SheetLayout[]
  totalParts: number
  totalSheets: number
  averageUtilization: number
  algorithm: NestingAlgorithm
}

/**
 * Guillotine shelf-based nesting.
 * Sorts parts by height (desc), places left-to-right, top-to-bottom.
 */
export function guillotineNest(
  parts: Part[],
  sheetWidth: number,
  sheetHeight: number,
  kerf: number = 3,
  algorithm: NestingAlgorithm = 'guillotine',
  allowRotation: boolean = false,
): NestingResult {
  // Expand quantities
  const expanded: Array<{ part: Part, rotated: boolean }> = []
  for (const p of parts) {
    for (let i = 0; i < p.quantity; i++) {
      expanded.push({ part: p, rotated: false })
    }
  }

  // Sort by height descending
  expanded.sort((a, b) => {
    const hA = Math.max(a.part.height, a.part.width)
    const hB = Math.max(b.part.height, b.part.width)
    return hB - hA
  })

  const sheets: SheetLayout[] = []
  let currentSheet: SheetLayout | null = null
  let currentX = 0
  let currentY = 0
  let shelfHeight = 0

  for (const item of expanded) {
    const { part } = item
    let w = part.width
    let h = part.height
    let rotated = false

    // Rotate to fit the sheet: swap only if the original orientation
    // doesn't fit but the rotated one does.
    if (allowRotation) {
      const fits = (pw: number, ph: number) => pw <= sheetWidth && ph <= sheetHeight
      if (!fits(w, h) && fits(h, w)) {
        ;[w, h] = [h, w]
        rotated = true
      }
    }

    if (!currentSheet) {
      currentSheet = { sheetWidth, sheetHeight, parts: [], utilization: 0 }
      sheets.push(currentSheet)
    }

    // New shelf if needed
    if (currentX + w > sheetWidth) {
      currentX = 0
      currentY += shelfHeight + kerf
      shelfHeight = 0
    }

    // New sheet if needed
    if (currentY + h > sheetHeight) {
      currentSheet = { sheetWidth, sheetHeight, parts: [], utilization: 0 }
      sheets.push(currentSheet)
      currentX = 0
      currentY = 0
      shelfHeight = 0
    }

    currentSheet.parts.push({
      partId: part.id,
      name: part.name,
      x: currentX,
      y: currentY,
      width: w,
      height: h,
      rotated,
    })

    currentX += w + kerf
    shelfHeight = Math.max(shelfHeight, h)
  }

  // Calculate utilization
  let totalPartArea = 0
  let totalSheetArea = 0
  for (const s of sheets) {
    let usedArea = 0
    for (const p of s.parts) {
      usedArea += p.width * p.height
    }
    s.utilization = usedArea / (s.sheetWidth * s.sheetHeight)
    totalPartArea += usedArea
    totalSheetArea += s.sheetWidth * s.sheetHeight
  }

  return {
    sheets,
    totalParts: expanded.length,
    totalSheets: sheets.length,
    averageUtilization: totalSheetArea > 0 ? (totalPartArea / totalSheetArea) * 100 : 0,
    algorithm,
  }
}
