import type { Module } from '@/stores/project'
import { describe, expect, it } from 'vitest'
import { MODULE_PRESETS, modulePreset } from './presets'
import { buildModuleVisuals, visualKey } from './visuals'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    type: 'cabinet',
    name: 'Тестовый модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 800, height: 2400, depth: 600 },
    parameters: {},
    children: [],
    ...overrides,
  }
}

describe('module presets', () => {
  it('covers every module type with positive dimensions', () => {
    const types = new Set(MODULE_PRESETS.map(p => p.type))
    expect(types).toEqual(
      new Set([
        'cabinet',
        'base_cabinet',
        'wall_cabinet',
        'corner_cabinet',
        'drawer',
        'shelf',
        'door_swing',
        'door_sliding',
      ]),
    )
    for (const p of MODULE_PRESETS) {
      expect(p.label.trim().length).toBeGreaterThan(0)
      expect(p.icon.trim().length).toBeGreaterThan(0)
      expect(p.dimensions.width).toBeGreaterThan(0)
      expect(p.dimensions.height).toBeGreaterThan(0)
      expect(p.dimensions.depth).toBeGreaterThan(0)
    }
  })

  it('gives each type a shape matching its role', () => {
    expect(modulePreset('shelf').dimensions.height).toBeLessThanOrEqual(50)
    expect(modulePreset('door_swing').dimensions.depth).toBeLessThanOrEqual(30)
    expect(modulePreset('door_sliding').dimensions.depth).toBeLessThanOrEqual(
      60,
    )
    expect(modulePreset('drawer').dimensions.height).toBeLessThan(400)
    expect(modulePreset('cabinet').dimensions.height).toBeGreaterThanOrEqual(
      2000,
    )
    expect(modulePreset('wall_cabinet').elevation).toBeGreaterThan(0)
    // No two types share the exact same default shape.
    const shapes = MODULE_PRESETS.map(
      p =>
        `${p.dimensions.width}x${p.dimensions.height}x${p.dimensions.depth}`,
    )
    expect(new Set(shapes).size).toBe(shapes.length)
  })

  it('falls back to a safe preset for unknown types', () => {
    const p = modulePreset('unknown')
    expect(p.dimensions.width).toBeGreaterThan(0)
    expect(p.dimensions.height).toBeGreaterThan(0)
    expect(p.dimensions.depth).toBeGreaterThan(0)
  })
})

describe('buildModuleVisuals', () => {
  it('renders a cabinet as a carcass with doors and shelves', () => {
    const mod = makeModule({
      dimensions: { width: 800, height: 2400, depth: 600 },
      parameters: {
        thickness: 16,
        backThickness: 3,
        shelfCount: 4,
        doorCount: 2,
      },
    })
    const boxes = buildModuleVisuals(mod)
    // 2 sides + top/bottom + 4 shelves
    expect(boxes.filter(b => b.role === 'body')).toHaveLength(8)
    expect(boxes.filter(b => b.role === 'front')).toHaveLength(2)
    expect(boxes.filter(b => b.role === 'handle')).toHaveLength(2)
    expect(boxes.filter(b => b.role === 'back')).toHaveLength(1)
  })

  it('drops doors and handles when doorCount is zero', () => {
    const mod = makeModule({
      parameters: {
        thickness: 16,
        backThickness: 3,
        shelfCount: 0,
        doorCount: 0,
      },
    })
    const boxes = buildModuleVisuals(mod)
    expect(boxes.some(b => b.role === 'front')).toBe(false)
    expect(boxes.some(b => b.role === 'handle')).toBe(false)
  })

  it('adds one body box per shelf', () => {
    const base = buildModuleVisuals(
      makeModule({ parameters: { shelfCount: 0 } }),
    )
    const withShelves = buildModuleVisuals(
      makeModule({ parameters: { shelfCount: 3 } }),
    )
    expect(withShelves.length - base.length).toBe(3)
  })

  it('renders a shelf as a single board', () => {
    const preset = modulePreset('shelf')
    const mod = makeModule({
      type: 'shelf',
      dimensions: preset.dimensions,
      parameters: preset.parameters,
    })
    const boxes = buildModuleVisuals(mod)
    expect(boxes).toHaveLength(1)
    expect(boxes[0]).toMatchObject({
      role: 'body',
      width: 800,
      height: 18,
      depth: 300,
    })
  })

  it('renders a drawer with a front, an open box and a handle', () => {
    const preset = modulePreset('drawer')
    const mod = makeModule({
      type: 'drawer',
      dimensions: preset.dimensions,
      parameters: preset.parameters,
    })
    const boxes = buildModuleVisuals(mod)
    expect(boxes.filter(b => b.role === 'front')).toHaveLength(1)
    expect(boxes.filter(b => b.role === 'handle')).toHaveLength(1)
    expect(
      boxes.filter(b => b.role === 'body').length,
    ).toBeGreaterThanOrEqual(4)
  })

  it('renders a swing door as a thin panel with a handle', () => {
    const preset = modulePreset('door_swing')
    const mod = makeModule({
      type: 'door_swing',
      dimensions: preset.dimensions,
      parameters: preset.parameters,
    })
    const boxes = buildModuleVisuals(mod)
    expect(boxes.find(b => b.role === 'front')).toMatchObject({
      width: 600,
      height: 2000,
      depth: 20,
    })
    expect(boxes.some(b => b.role === 'handle')).toBe(true)
  })

  it('renders a sliding door as two overlapping leaves on separate tracks', () => {
    const preset = modulePreset('door_sliding')
    const mod = makeModule({
      type: 'door_sliding',
      dimensions: preset.dimensions,
      parameters: preset.parameters,
    })
    const boxes = buildModuleVisuals(mod)
    const leaves = boxes.filter(b => b.role === 'front')
    expect(leaves).toHaveLength(2)
    expect(leaves[0]!.depth).toBeLessThanOrEqual(preset.dimensions.depth / 2)
    expect(leaves[0]!.z).not.toBe(leaves[1]!.z)
    expect(boxes.some(b => b.role === 'handle')).toBe(true)
  })

  it('produces different geometry for every module type', () => {
    const signatures = new Set(
      MODULE_PRESETS.map(p =>
        JSON.stringify(
          buildModuleVisuals(
            makeModule({
              type: p.type,
              dimensions: p.dimensions,
              parameters: p.parameters,
            }),
          ),
        ),
      ),
    )
    expect(signatures.size).toBe(MODULE_PRESETS.length)
  })

  it('keeps every panel finite, positive and inside the module bounds', () => {
    for (const p of MODULE_PRESETS) {
      const boxes = buildModuleVisuals(
        makeModule({
          type: p.type,
          dimensions: p.dimensions,
          parameters: p.parameters,
        }),
      )
      for (const b of boxes) {
        expect(
          Number.isFinite(b.x + b.y + b.z + b.width + b.height + b.depth),
        ).toBe(true)
        expect(b.width).toBeGreaterThan(0)
        expect(b.height).toBeGreaterThan(0)
        expect(b.depth).toBeGreaterThan(0)
        if (b.role === 'handle')
          continue // handles may protrude slightly beyond the bounds
        expect(Math.abs(b.x) + b.width / 2).toBeLessThanOrEqual(
          p.dimensions.width / 2 + 1e-6,
        )
        expect(Math.abs(b.y) + b.height / 2).toBeLessThanOrEqual(
          p.dimensions.height / 2 + 1e-6,
        )
        expect(Math.abs(b.z) + b.depth / 2).toBeLessThanOrEqual(
          p.dimensions.depth / 2 + 1e-6,
        )
      }
    }
  })

  it('sanitizes invalid dimensions and parameters', () => {
    const mod = makeModule({
      dimensions: { width: 0, height: -10, depth: Number.NaN },
      parameters: {
        thickness: 9999,
        backThickness: -5,
        shelfCount: -4,
        doorCount: -2.7,
      },
    })
    const boxes = buildModuleVisuals(mod)
    expect(boxes.length).toBeGreaterThan(0)
    for (const b of boxes) {
      expect(Number.isFinite(b.width) && b.width > 0).toBe(true)
      expect(Number.isFinite(b.height) && b.height > 0).toBe(true)
      expect(Number.isFinite(b.depth) && b.depth > 0).toBe(true)
    }
  })
})

describe('visualKey', () => {
  it('changes when type, dimensions or layout parameters change', () => {
    const base = makeModule({ parameters: { thickness: 16, shelfCount: 1 } })
    expect(visualKey(base)).toBe(
      visualKey(makeModule({ parameters: { thickness: 16, shelfCount: 1 } })),
    )
    expect(visualKey(base)).not.toBe(visualKey(makeModule({ type: 'shelf' })))
    expect(visualKey(base)).not.toBe(
      visualKey(
        makeModule({ dimensions: { width: 900, height: 2400, depth: 600 } }),
      ),
    )
    expect(visualKey(base)).not.toBe(
      visualKey(makeModule({ parameters: { thickness: 16, shelfCount: 2 } })),
    )
  })
})
