import type { Material, Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import {
  buildCountertopSlabs,
  generateCountertopParts,
  splitCountertopLength,
} from './countertop'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'base_cabinet',
    name: 'Тестовый модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 600, height: 850, depth: 560 },
    parameters: {},
    children: [],
    ...overrides,
  }
}

function baseAt(leftMm: number, overrides: Partial<Module> = {}): Module {
  const width = overrides.dimensions?.width ?? 600
  return makeModule({
    position: { x: leftMm + width / 2, y: 0, z: 0 },
    ...overrides,
  })
}

function material(overrides: Partial<Material> = {}): Material {
  return {
    id: 'top-1',
    name: 'Столешница',
    type: 'countertop',
    thickness: 38,
    sheetSize: { width: 3000, height: 600 },
    ...overrides,
  }
}

describe('splitCountertopLength', () => {
  it('splits a length that exceeds the slab into equal pieces', () => {
    expect(splitCountertopLength(4000, 3000)).toEqual([2000, 2000])
    expect(splitCountertopLength(6000, 3000)).toEqual([3000, 3000])
    expect(splitCountertopLength(3000, 3000)).toEqual([3000])
    expect(splitCountertopLength(1200, 3000)).toEqual([1200])
  })

  it('returns an empty list for non-positive lengths', () => {
    expect(splitCountertopLength(0, 3000)).toEqual([])
    expect(splitCountertopLength(-10, 3000)).toEqual([])
    expect(splitCountertopLength(Number.NaN, 3000)).toEqual([])
  })

  it('a single piece is returned when the limit is invalid', () => {
    expect(splitCountertopLength(1500, 0)).toEqual([1500])
    expect(splitCountertopLength(1500, Number.NaN)).toEqual([1500])
  })
})

describe('buildCountertopSlabs', () => {
  it('builds one slab per run from adjacent base modules', () => {
    const modules = [
      baseAt(0, { id: 'a' }),
      baseAt(600, { id: 'b' }),
    ]
    const slabs = buildCountertopSlabs(modules, material())
    expect(slabs).toHaveLength(1)
    expect(slabs[0]).toMatchObject({
      length: 1200,
      depth: 560,
      thickness: 38,
      moduleIds: ['a', 'b'],
    })
  })

  it('uses the visual slab thickness when the material thickness is missing', () => {
    const slabs = buildCountertopSlabs(
      [baseAt(0, { id: 'low', dimensions: { width: 600, height: 720, depth: 560 } })],
      material({ thickness: 0 }),
    )
    expect(slabs[0]!.thickness).toBe(38)
    const short = buildCountertopSlabs(
      [baseAt(0, { id: 'tiny', dimensions: { width: 600, height: 120, depth: 560 } })],
      material({ thickness: 0 }),
    )
    expect(short[0]!.thickness).toBe(20)
  })

  it('splits long and deep runs to fit the selected slab size', () => {
    const modules = [
      baseAt(0, { id: 'a', dimensions: { width: 3000, height: 850, depth: 700 } }),
      baseAt(3000, { id: 'b', dimensions: { width: 3000, height: 850, depth: 700 } }),
    ]
    const slabs = buildCountertopSlabs(modules, material())
    // Ряд 6000×700 делится на 2 части по длине и 2 по глубине.
    expect(slabs).toHaveLength(4)
    expect(slabs.every(s => s.length === 3000)).toBe(true)
    expect(slabs.map(s => s.depth).sort((a, b) => a - b)).toEqual([350, 350, 350, 350])
  })

  it('adds a separate slab for rotated base modules outside runs', () => {
    const rotated = makeModule({
      id: 'rot',
      rotation: { x: 0, y: 90, z: 0 },
      position: { x: 2000, y: 0, z: 0 },
    })
    const slabs = buildCountertopSlabs([baseAt(0, { id: 'a' }), rotated], material())
    expect(slabs).toHaveLength(2)
    const rotSlab = slabs.find(s => s.moduleIds.includes('rot'))
    expect(rotSlab).toMatchObject({ length: 600, depth: 560, thickness: 38 })
  })

  it('ignores modules that do not take a countertop (wall, appliance, shelf)', () => {
    const modules = [
      baseAt(0, { id: 'wall', type: 'wall_cabinet' }),
      baseAt(0, { id: 'fridge', type: 'appliance' }),
      baseAt(0, { id: 'shelf', type: 'shelf' }),
    ]
    expect(buildCountertopSlabs(modules, material())).toEqual([])
  })

  it('falls back to the standard 3000×600 slab when sheetSize is missing', () => {
    const modules = [
      baseAt(0, { id: 'a', dimensions: { width: 3200, height: 850, depth: 560 } }),
    ]
    const slabs = buildCountertopSlabs(modules, material({ sheetSize: undefined }))
    expect(slabs.map(s => s.length)).toEqual([1600, 1600])
  })
})

describe('generateCountertopParts', () => {
  it('creates parts with the selected material, thickness and metadata', () => {
    const parts = generateCountertopParts(
      [baseAt(0, { id: 'a' }), baseAt(600, { id: 'b' })],
      material({ id: 'quartz', thickness: 20 }),
    )
    expect(parts).toHaveLength(1)
    expect(parts[0]).toMatchObject({
      name: 'Столешница 1',
      width: 1200,
      height: 560,
      depth: 20,
      materialId: 'quartz',
      quantity: 1,
      edgeBanding: { top: false, right: false, bottom: false, left: false },
      grainDirection: 'none',
      metadata: { kind: 'countertop', moduleIds: ['a', 'b'] },
    })
    expect(parts[0]!.id).toBeTruthy()
  })

  it('numbers split slabs and assigns unique ids', () => {
    const parts = generateCountertopParts(
      [baseAt(0, { id: 'a', dimensions: { width: 3000, height: 850, depth: 560 } }), baseAt(3000, { id: 'b', dimensions: { width: 3000, height: 850, depth: 560 } })],
      material(),
    )
    expect(parts.map(p => p.name)).toEqual(['Столешница 1', 'Столешница 2'])
    expect(new Set(parts.map(p => p.id)).size).toBe(parts.length)
  })

  it('falls back to visual thickness when the material thickness is invalid', () => {
    const parts = generateCountertopParts(
      [baseAt(0, { id: 'a' })],
      material({ thickness: Number.NaN }),
    )
    expect(parts[0]!.depth).toBe(38)
  })
})
