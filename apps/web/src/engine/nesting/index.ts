import type { NestingAlgorithm } from './algorithms'
import type { NestingResult } from './guillotine'
import type { Part } from '@/stores/project'
import { guillotineNest } from './guillotine'

export type { NestingResult, PlacedPart, SheetLayout } from './guillotine'

/**
 * Main nesting dispatcher.
 * Routes to the selected algorithm. Currently all algorithms fall back
 * to guillotine (rectpack-equivalent logic); future: full MaxRects/Skyline.
 */
export function nestParts(
  parts: Part[],
  sheetWidth: number,
  sheetHeight: number,
  kerf: number,
  algorithm: NestingAlgorithm,
  allowRotation: boolean = true,
): NestingResult {
  return guillotineNest(parts, sheetWidth, sheetHeight, kerf, algorithm, allowRotation)
}
