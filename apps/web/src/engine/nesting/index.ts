import type { Part } from '@/stores/project'
import type { NestingAlgorithm } from './algorithms'
import { guillotineNest } from './guillotine'

export interface NestingResult {
  sheets: SheetLayout[]
  totalParts: number
  totalSheets: number
  averageUtilization: number
  algorithm: NestingAlgorithm
}

export interface SheetLayout {
  sheetWidth: number
  sheetHeight: number
  parts: PlacedPart[]
  utilization: number
}

export interface PlacedPart {
  partId: string
  name: string
  x: number
  y: number
  width: number
  height: number
  rotated: boolean
}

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
  allowRotation: boolean = true
): NestingResult {
  return guillotineNest(parts, sheetWidth, sheetHeight, kerf, algorithm, allowRotation)
}