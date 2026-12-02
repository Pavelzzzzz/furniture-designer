// Guillotine cutting stock algorithm for 2D rectangular parts

export interface Part2D {
  id: string
  width: number
  height: number
  quantity: number
  canRotate: boolean
  grainDirection?: 'horizontal' | 'vertical' | 'none'
}

export interface Sheet {
  width: number
  height: number
}

export interface PlacedPart {
  partId: string
  x: number
  y: number
  width: number
  height: number
  rotated: boolean
}

export interface SheetLayout {
  sheet: Sheet
  parts: PlacedPart[]
  utilization: number // 0-1
}

export interface NestingResult {
  sheets: SheetLayout[]
  totalParts: number
  totalSheets: number
  averageUtilization: number
  waste: number // total waste area
}

/**
 * Simple guillotine nesting algorithm (shelf-based)
 * Sorts parts by height (descending), places left-to-right, top-to-bottom
 */
export function guillotineNest(
  parts: Part2D[],
  sheet: Sheet,
  kerf: number = 3
): NestingResult {
  // Expand quantities
  const expanded: Array<{ part: Part2D; rotated: boolean }> = []
  for (const p of parts) {
    for (let i = 0; i < p.quantity; i++) {
      expanded.push({ part: p, rotated: false })
    }
  }

  // Sort by height descending (guillotine heuristic)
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

    // Try rotation if allowed
    if (part.canRotate && w > h) {
      ;[w, h] = [h, w]
      rotated = true
    }

    // Check if fits on current sheet
    if (!currentSheet) {
      currentSheet = { sheet: { ...sheet }, parts: [], utilization: 0 }
      sheets.push(currentSheet)
    }

    // Try to place on current shelf
    if (currentX + w > sheet.width) {
      // New shelf
      currentX = 0
      currentY += shelfHeight + kerf
      shelfHeight = 0
    }

    // Check if fits vertically
    if (currentY + h > sheet.height) {
      // New sheet
      currentSheet = { sheet: { ...sheet }, parts: [], utilization: 0 }
      sheets.push(currentSheet)
      currentX = 0
      currentY = 0
      shelfHeight = 0
    }

    // Place part
    currentSheet.parts.push({
      partId: part.id,
      x: currentX,
      y: currentY,
      width: w,
      height: h,
      rotated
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
    s.utilization = usedArea / (s.sheet.width * s.sheet.height)
    totalPartArea += usedArea
    totalSheetArea += s.sheet.width * s.sheet.height
  }

  return {
    sheets,
    totalParts: expanded.length,
    totalSheets: sheets.length,
    averageUtilization: totalSheetArea > 0 ? totalPartArea / totalSheetArea : 0,
    waste: totalSheetArea - totalPartArea
  }
}

/**
 * Free/irregular nesting using a simple bottom-left heuristic
 * More efficient than guillotine for irregular shapes
 */
export function freeNest(
  parts: Part2D[],
  sheet: Sheet,
  kerf: number = 3
): NestingResult {
  // For MVP, use guillotine as fallback
  // Full irregular nesting requires polygon clipping (port of DeepNest)
  return guillotineNest(parts, sheet, kerf)
}