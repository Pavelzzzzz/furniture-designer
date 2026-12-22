import type { NestingAlgorithm } from './algorithms'
import type { NestingStrategy } from './strategy'
import type { Part } from '@/engine/model/project'

export interface PlacedPart {
  partId: string
  name: string
  /** Порядковый номер детали в проекте. */
  number: number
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
export type GuillotineSort = 'max-side' | 'area' | 'width'

export function guillotineNest(
  parts: Part[],
  sheetWidth: number,
  sheetHeight: number,
  kerf: number = 3,
  algorithm: NestingAlgorithm = 'guillotine',
  allowRotation: boolean = false,
  sort: GuillotineSort = 'max-side',
): NestingResult {
  // Expand quantities
  const expanded: Array<{ part: Part, rotated: boolean }> = []
  for (const p of parts) {
    for (let i = 0; i < p.quantity; i++) {
      expanded.push({ part: p, rotated: false })
    }
  }

  // Sort: по умолчанию по большей стороне, варианты — по площади/ширине.
  expanded.sort((a, b) => {
    if (sort === 'area')
      return b.part.width * b.part.height - a.part.width * a.part.height
    if (sort === 'width')
      return b.part.width - a.part.width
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
      number: part.number,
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

/** Стратегия гильотинного (полочного) раскроя для реестра. */
export const guillotineStrategy: NestingStrategy = {
  id: 'guillotine',
  nest: input => guillotineNest(
    input.parts,
    input.sheetWidth,
    input.sheetHeight,
    input.kerf,
    'guillotine',
    input.allowRotation,
    'max-side',
  ),
}

/** Вариант гильотинной стратегии с другим порядком деталей. */
export function createGuillotineVariantStrategy(
  id: NestingAlgorithm,
  sort: GuillotineSort,
): NestingStrategy {
  return {
    id,
    nest: input => guillotineNest(
      input.parts,
      input.sheetWidth,
      input.sheetHeight,
      input.kerf,
      id,
      input.allowRotation,
      sort,
    ),
  }
}
