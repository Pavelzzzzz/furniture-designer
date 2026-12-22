import type { Part } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { guillotineNest, type PlacedPart } from './guillotine'

function makePart(id: string, width: number, height: number, quantity = 1): Part {
  return {
    id,
    number: 1,
    moduleId: 'mat-1',
    name: id,
    width,
    height,
    depth: 16,
    materialId: 'mat-1',
    quantity,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    grainDirection: 'none',
  }
}

function first<T>(items: T[], what: string): T {
  const v = items[0]
  if (v === undefined)
    throw new Error(`no ${what}`)
  return v
}

describe('guillotineNest', () => {
  it('expands quantities into individual placements', () => {
    const result = guillotineNest([makePart('a', 1000, 500, 3)], 2800, 2070, 3)
    expect(result.totalParts).toBe(3)
    expect(first(result.sheets, 'sheet').parts).toHaveLength(3)
  })

  it('places same-row parts left-to-right with kerf between them', () => {
    const result = guillotineNest([makePart('a', 1000, 500, 2)], 2800, 2070, 3)
    const placed = first(result.sheets, 'sheet').parts
    expect(placed).toHaveLength(2)
    expect(placed[0]!.x).toBe(0)
    expect(placed[1]!.x).toBe(1003) // width + kerf
    expect(placed[0]!.y).toBe(0)
    expect(placed[1]!.y).toBe(0)
  })

  it('starts a new shelf when the row exceeds sheet width', () => {
    const result = guillotineNest([makePart('a', 600, 600, 3)], 1000, 2070, 3)
    expect(result.totalSheets).toBe(1)
    const ys = first(result.sheets, 'sheet').parts.map(p => p.y)
    expect(ys).toEqual([0, 603, 1206]) // shelfHeight + kerf between shelves
  })

  it('starts a new sheet when shelves exceed sheet height', () => {
    // sheet height 1300 fits exactly two 600mm shelves with 3mm kerf (600+3+600=1203)
    const result = guillotineNest([makePart('a', 600, 600, 3)], 1000, 1300, 3)
    expect(result.totalSheets).toBe(2)
    expect(first(result.sheets, 'sheet 1').parts).toHaveLength(2)
    expect(result.sheets[1]!.parts).toHaveLength(1)
  })

  it('rotates parts that only fit in swapped orientation', () => {
    const parts = [makePart('tall', 1800, 400)]
    const rotated = guillotineNest(parts, 1000, 2000, 3, 'guillotine', true)
    const p = first(first(rotated.sheets, 'sheet').parts, 'part')
    expect(p.rotated).toBe(true)
    expect(p.width).toBe(400)
    expect(p.height).toBe(1800)

    const notRotated = guillotineNest(parts, 1000, 2000, 3, 'guillotine', false)
    const q = first(first(notRotated.sheets, 'sheet').parts, 'part')
    expect(q.rotated).toBe(false)
    expect(q.width).toBe(1800)
  })

  it('computes utilization as percentage of sheet area', () => {
    const result = guillotineNest([makePart('a', 1000, 500, 2)], 2800, 2070, 3)
    const expected = ((2 * 1000 * 500) / (2800 * 2070)) * 100
    expect(result.averageUtilization).toBeCloseTo(expected, 6)
    expect(first(result.sheets, 'sheet').utilization).toBeCloseTo(expected / 100, 6)
  })

  it('returns zero utilization for empty input', () => {
    const result = guillotineNest([], 2800, 2070, 3)
    expect(result.totalSheets).toBe(0)
    expect(result.totalParts).toBe(0)
    expect(result.averageUtilization).toBe(0)
  })

  it('reports the algorithm used', () => {
    const result = guillotineNest([makePart('a', 100, 100)], 1000, 1000, 3)
    expect(result.algorithm).toBe('guillotine')
  })

  it('keeps placements within sheet bounds for well-formed input', () => {
    const parts = [makePart('a', 595, 300, 4), makePart('b', 300, 300, 4)]
    const result = guillotineNest(parts, 2800, 2070, 3, 'guillotine', true)
    for (const sheet of result.sheets) {
      for (const p of sheet.parts as PlacedPart[]) {
        expect(p.x + p.width).toBeLessThanOrEqual(sheet.sheetWidth)
        expect(p.y + p.height).toBeLessThanOrEqual(sheet.sheetHeight)
      }
    }
  })
})
