import type { NestingAlgorithm } from './algorithms'
import type { NestingResult, SheetLayout } from './guillotine'
import type { NestingInput, NestingStrategy } from './strategy'
import type { Part } from '@/engine/model/project'
import { finalizeNesting } from './result'

export type MaxRectsHeuristic = 'bssf' | 'bl' | 'baf' | 'blsf'

interface FreeRect {
  x: number
  y: number
  w: number
  h: number
}

interface ExpandedItem {
  part: Part
  width: number
  height: number
}

interface Candidate {
  itemIndex: number
  x: number
  y: number
  width: number
  height: number
  rotated: boolean
  score: number[]
}

function expand(parts: Part[]): ExpandedItem[] {
  const items: ExpandedItem[] = []
  for (const part of parts) {
    for (let i = 0; i < part.quantity; i++)
      items.push({ part, width: part.width, height: part.height })
  }
  return items
}

function scoreOf(
  heuristic: MaxRectsHeuristic,
  free: FreeRect,
  paddedW: number,
  paddedH: number,
): number[] {
  const leftW = free.w - paddedW
  const leftH = free.h - paddedH
  const shortSide = Math.min(leftW, leftH)
  const longSide = Math.max(leftW, leftH)
  switch (heuristic) {
    case 'bl':
      return [longSide, shortSide]
    case 'baf':
      return [free.w * free.h - paddedW * paddedH, shortSide]
    case 'blsf':
      return [longSide, leftW * leftH]
    case 'bssf':
    default:
      return [shortSide, longSide]
  }
}

function isBetter(candidate: Candidate, best: Candidate | null): boolean {
  if (!best)
    return true
  for (let i = 0; i < candidate.score.length; i++) {
    const a = candidate.score[i] ?? 0
    const b = best.score[i] ?? 0
    if (a !== b)
      return a < b
  }
  if (candidate.rotated !== best.rotated)
    return !candidate.rotated
  if (candidate.y !== best.y)
    return candidate.y < best.y
  return candidate.x < best.x
}

function contains(outer: FreeRect, inner: FreeRect): boolean {
  return inner.x >= outer.x
    && inner.y >= outer.y
    && inner.x + inner.w <= outer.x + outer.w
    && inner.y + inner.h <= outer.y + outer.h
}

function pruneContained(rects: FreeRect[]): FreeRect[] {
  const keep: boolean[] = rects.map(() => true)
  for (let i = 0; i < rects.length; i++) {
    if (!keep[i])
      continue
    for (let j = 0; j < rects.length; j++) {
      if (i === j || !keep[j])
        continue
      const a = rects[i]!
      const b = rects[j]!
      if (!contains(b, a))
        continue
      const same = contains(a, b)
      if (!same || j < i)
        keep[i] = false
      if (same && j > i)
        keep[j] = false
    }
  }
  return rects.filter((_, i) => keep[i])
}

function splitFreeRects(free: FreeRect[], used: FreeRect, kerf: number): FreeRect[] {
  const right = used.x + used.w + kerf
  const bottom = used.y + used.h + kerf
  const next: FreeRect[] = []
  for (const rect of free) {
    const rectRight = rect.x + rect.w
    const rectBottom = rect.y + rect.h
    if (
      right <= rect.x
      || used.x >= rectRight
      || bottom <= rect.y
      || used.y >= rectBottom
    ) {
      next.push(rect)
      continue
    }
    if (used.x > rect.x)
      next.push({ x: rect.x, y: rect.y, w: used.x - rect.x, h: rect.h })
    if (right < rectRight)
      next.push({ x: right, y: rect.y, w: rectRight - right, h: rect.h })
    if (used.y > rect.y)
      next.push({ x: rect.x, y: rect.y, w: rect.w, h: used.y - rect.y })
    if (bottom < rectBottom)
      next.push({ x: rect.x, y: bottom, w: rect.w, h: rectBottom - bottom })
  }
  return pruneContained(next)
}

/**
 * MaxRects: свободные прямоугольники листа, при каждом размещении деталь
 * вырезается из всех пересекающихся свободных зон. Кромка (kerf) учитывается
 * расширением детали; лист тоже расширяется на kerf, чтобы крайняя деталь
 * могла касаться кромки листа.
 */
export function maxRectsNest(
  input: NestingInput,
  algorithm: NestingAlgorithm,
  heuristic: MaxRectsHeuristic,
): NestingResult {
  const { parts, sheetWidth, sheetHeight, kerf, allowRotation } = input
  const remaining = expand(parts)
    .sort((a, b) => b.width * b.height - a.width * a.height)
  const totalParts = remaining.length
  const expandedSheetW = sheetWidth + kerf
  const expandedSheetH = sheetHeight + kerf
  const sheets: SheetLayout[] = []

  while (remaining.length > 0) {
    const sheet: SheetLayout = {
      sheetWidth,
      sheetHeight,
      parts: [],
      utilization: 0,
    }
    let free: FreeRect[] = [
      { x: 0, y: 0, w: expandedSheetW, h: expandedSheetH },
    ]

    while (remaining.length > 0) {
      let best: Candidate | null = null
      for (let i = 0; i < remaining.length; i++) {
        const item = remaining[i]!
        const orientations = [
          { width: item.width, height: item.height, rotated: false },
        ]
        if (allowRotation && item.width !== item.height) {
          orientations.push({
            width: item.height,
            height: item.width,
            rotated: true,
          })
        }
        for (const orientation of orientations) {
          const paddedW = orientation.width + kerf
          const paddedH = orientation.height + kerf
          for (const rect of free) {
            if (paddedW > rect.w || paddedH > rect.h)
              continue
            const candidate: Candidate = {
              itemIndex: i,
              x: rect.x,
              y: rect.y,
              width: orientation.width,
              height: orientation.height,
              rotated: orientation.rotated,
              score: scoreOf(heuristic, rect, paddedW, paddedH),
            }
            if (isBetter(candidate, best))
              best = candidate
          }
        }
      }

      if (!best) {
        // Деталь больше листа: не зацикливаемся и не теряем её в раскладке.
        if (sheet.parts.length === 0) {
          const item = remaining.shift()!
          const rotated = allowRotation
            && item.width > sheetWidth
            && item.height <= sheetWidth
            && item.width <= sheetHeight
          const width = rotated ? item.height : item.width
          const height = rotated ? item.width : item.height
          sheet.parts.push({
            partId: item.part.id,
            name: item.part.name,
            number: item.part.number,
            x: 0,
            y: 0,
            width,
            height,
            rotated,
          })
        }
        break
      }

      const item = remaining.splice(best.itemIndex, 1)[0]!
      sheet.parts.push({
        partId: item.part.id,
        name: item.part.name,
        number: item.part.number,
        x: best.x,
        y: best.y,
        width: best.width,
        height: best.height,
        rotated: best.rotated,
      })
      free = splitFreeRects(
        free,
        {
          x: best.x,
          y: best.y,
          w: best.width,
          h: best.height,
        },
        kerf,
      )
    }

    sheets.push(sheet)
  }

  return finalizeNesting(sheets, totalParts, algorithm)
}

export function createMaxRectsStrategy(
  id: NestingAlgorithm,
  heuristic: MaxRectsHeuristic,
): NestingStrategy {
  return {
    id,
    nest: input => maxRectsNest(input, id, heuristic),
  }
}
