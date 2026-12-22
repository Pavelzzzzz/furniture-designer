import type { NestingAlgorithm } from './algorithms'
import type { NestingResult, SheetLayout } from './guillotine'

/** Пересчёт утилизации листов и среднего процента по готовым раскладкам. */
export function finalizeNesting(
  sheets: SheetLayout[],
  totalParts: number,
  algorithm: NestingAlgorithm,
): NestingResult {
  let totalPartArea = 0
  let totalSheetArea = 0
  for (const sheet of sheets) {
    let usedArea = 0
    for (const part of sheet.parts)
      usedArea += part.width * part.height
    sheet.utilization = usedArea / (sheet.sheetWidth * sheet.sheetHeight)
    totalPartArea += usedArea
    totalSheetArea += sheet.sheetWidth * sheet.sheetHeight
  }
  return {
    sheets,
    totalParts,
    totalSheets: sheets.length,
    averageUtilization: totalSheetArea > 0
      ? (totalPartArea / totalSheetArea) * 100
      : 0,
    algorithm,
  }
}
