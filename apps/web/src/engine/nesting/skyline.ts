import type { NestingAlgorithm } from './algorithms'
import type { NestingResult, SheetLayout } from './guillotine'
import type { NestingInput, NestingStrategy } from './strategy'
import type { Part } from '@/engine/model/project'
import { finalizeNesting } from './result'

interface SkylineSegment {
  x: number
  y: number
  w: number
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

export type SkylineHeuristic = 'bl' | 'mwf'

function expand(parts: Part[]): ExpandedItem[] {
  const items: ExpandedItem[] = []
  for (const part of parts) {
    for (let i = 0; i < part.quantity; i++)
      items.push({ part, width: part.width, height: part.height })
  }
  return items
}

function sortItems(items: ExpandedItem[], heuristic: SkylineHeuristic): ExpandedItem[] {
  if (heuristic === 'mwf') {
    return items.sort(
      (a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height),
    )
  }
  return items.sort((a, b) => b.width * b.height - a.width * a.height)
}

function addSegment(
  skyline: SkylineSegment[],
  x: number,
  y: number,
  width: number,
): SkylineSegment[] {
  const end = x + width
  const out: SkylineSegment[] = []
  for (const seg of skyline) {
    const segEnd = seg.x + seg.w
    if (segEnd <= x || seg.x >= end) {
      out.push(seg)
      continue
    }
    if (seg.x < x)
      out.push({ x: seg.x, y: seg.y, w: x - seg.x })
    if (segEnd > end)
      out.push({ x: end, y: seg.y, w: segEnd - end })
  }
  out.push({ x, y, w: width })
  out.sort((a, b) => a.x - b.x)
  const merged: SkylineSegment[] = []
  for (const seg of out) {
    const prev = merged.at(-1)
    if (prev && Math.abs(prev.y - seg.y) < 1e-9)
      prev.w += seg.w
    else
      merged.push({ ...seg })
  }
  return merged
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
  return candidate.x < best.x
}

/**
 * Skyline (нижний левый горизонт): лист описывается ступенчатым профилем
 * сегментов; деталь ставится в самую низкую подходящую позицию, после чего
 * профиль поднимается на её высоту. Kerf добавляется к размерам детали.
 */
export function skylineNest(
  input: NestingInput,
  algorithm: NestingAlgorithm,
  heuristic: SkylineHeuristic,
): NestingResult {
  const { parts, sheetWidth, sheetHeight, kerf, allowRotation } = input
  const remaining = sortItems(expand(parts), heuristic)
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
    let skyline: SkylineSegment[] = [
      { x: 0, y: 0, w: expandedSheetW },
    ]

    while (remaining.length > 0) {
      let best: Candidate | null = null
      for (let itemIndex = 0; itemIndex < remaining.length; itemIndex++) {
        const item = remaining[itemIndex]!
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
          for (let i = 0; i < skyline.length; i++) {
            const x = skyline[i]!.x
            if (x + paddedW > expandedSheetW)
              continue
            let covered = 0
            let y = 0
            for (let j = i; j < skyline.length && covered < paddedW; j++) {
              const seg = skyline[j]!
              covered += seg.w
              y = Math.max(y, seg.y)
            }
            if (covered < paddedW || y + paddedH > expandedSheetH)
              continue
            const candidate: Candidate = {
              itemIndex,
              x,
              y,
              width: orientation.width,
              height: orientation.height,
              rotated: orientation.rotated,
              score: [y, x],
            }
            if (isBetter(candidate, best))
              best = candidate
          }
        }
      }

      if (!best) {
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
      skyline = addSegment(
        skyline,
        best.x,
        best.y + best.height + kerf,
        best.width + kerf,
      )
    }

    sheets.push(sheet)
  }

  return finalizeNesting(sheets, totalParts, algorithm)
}

export function createSkylineStrategy(
  id: NestingAlgorithm,
  heuristic: SkylineHeuristic,
): NestingStrategy {
  return {
    id,
    nest: input => skylineNest(input, id, heuristic),
  }
}
