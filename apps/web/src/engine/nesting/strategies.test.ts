import type { NestingAlgorithm } from './algorithms'
import type { NestingStrategy } from './strategy'
import type { Part } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { NESTING_ALGORITHMS } from './algorithms'
import { guillotineNest } from './guillotine'
import { getNestingStrategy, nestingRegistry, nestParts } from './index'
import { NestingRegistry } from './registry'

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

const PARTS = [
  makePart('a', 600, 400, 2),
  makePart('b', 400, 300, 3),
  makePart('c', 300, 200, 2),
]

const SHEET = { sheetWidth: 1000, sheetHeight: 1000, kerf: 3 }

function overlaps(
  a: { x: number, y: number, width: number, height: number },
  b: { x: number, y: number, width: number, height: number },
): boolean {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y
}

describe('nesting strategy registry', () => {
  it('registers a strategy for every public algorithm id', () => {
    for (const { id } of NESTING_ALGORITHMS) {
      const strategy = getNestingStrategy(id)
      expect(strategy, `strategy for ${id}`).toBeDefined()
      expect(strategy!.id).toBe(id)
      expect(nestingRegistry.has(id)).toBe(true)
    }
    expect(nestingRegistry.ids().sort()).toEqual(
      NESTING_ALGORITHMS.map(a => a.id).sort(),
    )
  })

  it('returns undefined for an unregistered strategy and errors on nest', () => {
    const registry = new NestingRegistry()
    expect(registry.get('guillotine')).toBeUndefined()
    expect(() => registry.nest('guillotine', {
      parts: [],
      ...SHEET,
      allowRotation: true,
    })).toThrow('Неизвестный алгоритм раскроя')
  })

  it('custom strategies can be registered in a registry and override by id', () => {
    const registry = new NestingRegistry()
    const calls: string[] = []
    const strategy: NestingStrategy = {
      id: 'guillotine',
      nest: (input) => {
        calls.push(`first:${input.parts.length}`)
        return guillotineNest(input.parts, input.sheetWidth, input.sheetHeight, input.kerf)
      },
    }
    registry.register(strategy)
    registry.register({
      id: 'guillotine',
      nest: () => {
        calls.push('second')
        return guillotineNest([], 1000, 1000, 3)
      },
    })
    const result = registry.nest('guillotine', {
      parts: [],
      ...SHEET,
      allowRotation: true,
    })
    expect(calls).toEqual(['second'])
    expect(result.totalSheets).toBe(0)
    expect(registry.get('guillotine')?.id).toBe('guillotine')
  })

  it('guillotine remains the output-compatible default path', () => {
    const viaRegistry = nestParts(PARTS, SHEET.sheetWidth, SHEET.sheetHeight, SHEET.kerf, 'guillotine', false)
    const direct = guillotineNest(PARTS, SHEET.sheetWidth, SHEET.sheetHeight, SHEET.kerf, 'guillotine', false)
    expect(viaRegistry).toEqual(direct)
    expect(viaRegistry.algorithm).toBe('guillotine')
  })

  it.each(NESTING_ALGORITHMS.map(a => a.id))(
    'algorithm %s places all parts within the sheet without overlaps',
    (algorithm) => {
      const result = nestParts(
        PARTS,
        SHEET.sheetWidth,
        SHEET.sheetHeight,
        SHEET.kerf,
        algorithm,
        true,
      )
      const expectedParts = PARTS.reduce((sum, p) => sum + p.quantity, 0)
      expect(result.algorithm).toBe(algorithm)
      expect(result.totalParts).toBe(expectedParts)
      expect(result.totalSheets).toBe(result.sheets.length)
      expect(result.totalSheets).toBeGreaterThan(0)

      const sourceById = new Map(PARTS.map(p => [p.id, p]))
      const placed = result.sheets.flatMap(s => s.parts.map(p => ({ ...p, sheet: s })))
      expect(placed).toHaveLength(expectedParts)

      for (const sheet of result.sheets) {
        for (const p of sheet.parts) {
          const source = sourceById.get(p.partId)
          expect(source).toBeDefined()
          expect(p.x).toBeGreaterThanOrEqual(0)
          expect(p.y).toBeGreaterThanOrEqual(0)
          expect(p.x + p.width).toBeLessThanOrEqual(sheet.sheetWidth)
          expect(p.y + p.height).toBeLessThanOrEqual(sheet.sheetHeight)
          if (p.rotated) {
            expect(p.width).toBe(source!.height)
            expect(p.height).toBe(source!.width)
          } else {
            expect(p.width).toBe(source!.width)
            expect(p.height).toBe(source!.height)
          }
        }
        for (let i = 0; i < sheet.parts.length; i++) {
          for (let j = i + 1; j < sheet.parts.length; j++)
            expect(overlaps(sheet.parts[i]!, sheet.parts[j]!)).toBe(false)
        }
        const usedArea = sheet.parts.reduce((sum, p) => sum + p.width * p.height, 0)
        expect(sheet.utilization).toBeCloseTo(
          usedArea / (sheet.sheetWidth * sheet.sheetHeight),
          9,
        )
      }

      const totalArea = result.sheets.reduce(
        (sum, s) => sum + s.sheetWidth * s.sheetHeight,
        0,
      )
      const usedArea = placed.reduce((sum, p) => sum + p.width * p.height, 0)
      expect(result.averageUtilization).toBeCloseTo((usedArea / totalArea) * 100, 6)
    },
  )

  it('handles empty input consistently across all algorithms', () => {
    for (const { id } of NESTING_ALGORITHMS) {
      const result = nestParts([], 2800, 2070, 3, id as NestingAlgorithm)
      expect(result).toMatchObject({
        sheets: [],
        totalParts: 0,
        totalSheets: 0,
        averageUtilization: 0,
        algorithm: id,
      })
    }
  })

  it('maxrects and skyline make progress for an oversized part', () => {
    for (const id of ['maxrects-bssf', 'skyline-bl'] as NestingAlgorithm[]) {
      const result = nestParts([makePart('huge', 1500, 1200)], 1000, 1000, 3, id, true)
      expect(result.totalParts).toBe(1)
      expect(result.sheets).toHaveLength(1)
      expect(result.sheets[0]!.parts).toHaveLength(1)
      expect(result.sheets[0]!.parts[0]!.partId).toBe('huge')
    }
  })
})
