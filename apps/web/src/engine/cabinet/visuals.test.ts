import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { defaultCustomPanels } from './custom'
import { MODULE_PRESETS, modulePreset } from './presets'
import { buildModuleVisuals, visualKey } from './visuals'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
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
        'corner_angled',
        'drawer_unit',
        'cargo',
        'shelf',
        'custom',
        'appliance',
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

  it('renders a legacy drawer module with a front, an open box and a handle', () => {
    const mod = makeModule({
      type: 'drawer',
      dimensions: { width: 600, height: 200, depth: 500 },
      parameters: { thickness: 16, backThickness: 3, shelfCount: 0, doorCount: 0 },
    })
    const boxes = buildModuleVisuals(mod)
    expect(boxes.filter(b => b.role === 'front')).toHaveLength(1)
    expect(boxes.filter(b => b.role === 'handle')).toHaveLength(1)
    expect(
      boxes.filter(b => b.role === 'body').length,
    ).toBeGreaterThanOrEqual(4)
  })

  it('renders a legacy swing door module as a thin panel with a handle', () => {
    const mod = makeModule({
      type: 'door_swing',
      dimensions: { width: 600, height: 2000, depth: 20 },
      parameters: { thickness: 18, backThickness: 0, shelfCount: 0, doorCount: 0 },
    })
    const boxes = buildModuleVisuals(mod)
    expect(boxes.find(b => b.role === 'front')).toMatchObject({
      width: 600,
      height: 2000,
      depth: 20,
    })
    expect(boxes.some(b => b.role === 'handle')).toBe(true)
  })

  it('renders a legacy sliding door module as two overlapping leaves on separate tracks', () => {
    const mod = makeModule({
      type: 'door_sliding',
      dimensions: { width: 1200, height: 2400, depth: 40 },
      parameters: { thickness: 18, backThickness: 0, shelfCount: 0, doorCount: 0 },
    })
    const boxes = buildModuleVisuals(mod)
    const leaves = boxes.filter(b => b.role === 'front')
    expect(leaves).toHaveLength(2)
    expect(leaves[0]!.depth).toBeLessThanOrEqual(40 / 2)
    expect(leaves[0]!.z).not.toBe(leaves[1]!.z)
    expect(boxes.some(b => b.role === 'handle')).toBe(true)
  })

  it('renders sliding fronts as part of a cabinet body', () => {
    const mod = makeModule({
      type: 'base_cabinet',
      dimensions: { width: 800, height: 850, depth: 600 },
      parameters: {
        thickness: 16,
        backThickness: 3,
        shelfCount: 1,
        doorCount: 2,
        doorType: 'sliding',
      },
    })
    const boxes = buildModuleVisuals(mod)
    const fronts = boxes.filter(b => b.role === 'front')
    expect(fronts).toHaveLength(2)
    // Две створки на разных треках с перекрытием; ручка сразу за полотном.
    expect(fronts[0]!.z).not.toBe(fronts[1]!.z)
    expect(fronts[0]!.width).toBeGreaterThan(800 / 2)
    boxes.forEach((b, i) => {
      if (b.role === 'front')
        expect(boxes[i + 1]?.role).toBe('handle')
    })
    // Корпус и полка остаются позади раздвижной зоны.
    expect(boxes.filter(b => b.role === 'body').length).toBeGreaterThanOrEqual(5)
    expect(fronts[0]!.z).toBeGreaterThan(0)
  })

  it('renders each appliance category with its own geometry', () => {
    const byCategory = {
      fridge: { width: 595, height: 1853, depth: 658 },
      oven: { width: 594, height: 595, depth: 570 },
      hob: { width: 592, height: 51, depth: 522 },
      microwave: { width: 489, height: 275, depth: 377 },
      sink: { width: 780, height: 200, depth: 440 },
    }
    const signatures = new Set<string>()
    for (const [category, dimensions] of Object.entries(byCategory)) {
      const boxes = buildModuleVisuals(
        makeModule({
          type: 'appliance',
          dimensions,
          parameters: { category, finish: 'black' },
        }),
      )
      expect(boxes.length, category).toBeGreaterThanOrEqual(4)
      if (category === 'fridge') {
        expect(boxes.filter(b => b.role === 'handle')).toHaveLength(2)
        expect(boxes.some(b => b.role === 'steel')).toBe(true)
      } else if (category === 'hob') {
        expect(boxes.filter(b => b.role === 'steel')).toHaveLength(4)
        expect(boxes.filter(b => b.role === 'glass')).toHaveLength(1)
      } else if (category === 'sink') {
        // Чаша: дно + четыре стенки из нержавейки и тёмный слив.
        expect(boxes.filter(b => b.role === 'steel')).toHaveLength(5)
        expect(boxes.some(b => b.role === 'handle')).toBe(true)
      } else {
        expect(boxes.some(b => b.role === 'glass'), category).toBe(true)
        expect(boxes.some(b => b.role === 'handle'), category).toBe(true)
      }
      signatures.add(JSON.stringify(boxes))
    }
    expect(signatures.size).toBe(Object.keys(byCategory).length)
  })

  it('changes appliance finish role between white, steel and black', () => {
    const white = buildModuleVisuals(
      makeModule({
        type: 'appliance',
        dimensions: { width: 595, height: 1853, depth: 658 },
        parameters: { category: 'fridge', finish: 'white' },
      }),
    )
    const steel = buildModuleVisuals(
      makeModule({
        type: 'appliance',
        dimensions: { width: 595, height: 1853, depth: 658 },
        parameters: { category: 'fridge', finish: 'steel' },
      }),
    )
    expect(white.some(b => b.role === 'enamel')).toBe(true)
    expect(steel.some(b => b.role === 'steel')).toBe(true)
    expect(JSON.stringify(white)).not.toBe(JSON.stringify(steel))
  })

  it('renders a drawer unit with stacked fronts and handles', () => {
    const preset = modulePreset('drawer_unit')
    const mod = makeModule({
      type: 'drawer_unit',
      dimensions: preset.dimensions,
      parameters: { ...preset.parameters, drawerCount: 3 },
    })
    const boxes = buildModuleVisuals(mod)
    expect(boxes.filter(b => b.role === 'front')).toHaveLength(3)
    expect(boxes.filter(b => b.role === 'handle')).toHaveLength(3)
    // Ручка идёт сразу за своим фасадом — на это опирается анимация ящиков.
    boxes.forEach((b, i) => {
      if (b.role === 'front')
        expect(boxes[i + 1]?.role).toBe('handle')
    })
  })

  it('renders cargo with a full-height front and steel baskets', () => {
    const preset = modulePreset('cargo')
    const boxes = buildModuleVisuals(
      makeModule({
        type: 'cargo',
        dimensions: preset.dimensions,
        parameters: { ...preset.parameters, shelfCount: 4 },
      }),
    )
    expect(boxes.filter(b => b.role === 'front')).toHaveLength(1)
    expect(boxes.filter(b => b.role === 'steel').length).toBeGreaterThanOrEqual(4)
  })

  it('renders an angled corner with a 45° diagonal front', () => {
    const preset = modulePreset('corner_angled')
    const boxes = buildModuleVisuals(
      makeModule({
        type: 'corner_angled',
        dimensions: preset.dimensions,
        parameters: preset.parameters,
      }),
    )
    const fronts = boxes.filter(b => b.role === 'front')
    expect(fronts).toHaveLength(1)
    expect(fronts[0]!.rotationY).toBeCloseTo(Math.PI / 4, 6)
    // пятиугольный корпус: диагональный фасад шире прямого крыла,
    // а крышка/дно собраны из нескольких боксов
    expect(fronts[0]!.width).toBeGreaterThan(600)
    expect(boxes.filter(b => b.role === 'body').length).toBeGreaterThan(10)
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

  it('renders custom modules as one box per panel in module-local coordinates', () => {
    const panels = defaultCustomPanels(700, 900, 600, 16, 3)
    const boxes = buildModuleVisuals(
      makeModule({ type: 'custom', dimensions: { width: 700, height: 900, depth: 600 }, panels }),
    )
    expect(boxes).toHaveLength(5)
    for (const b of boxes)
      expect(b.role).toBe('body')

    // Боковина левая: локальный угол (0, 0, 3), размеры 16×900×597.
    const left = boxes.find(b => Math.abs(b.width - 16) < 1e-6 && b.height === 900)!
    expect(left.x).toBeCloseTo(8 - 350, 6) // центр: x=8 → 8 - 700/2
    expect(left.y).toBeCloseTo(450 - 450, 6)
    expect(left.z).toBeCloseTo(3 + 597 / 2 - 300, 6)

    // Пустой конструктор: габаритный короб.
    const empty = buildModuleVisuals(makeModule({ type: 'custom', dimensions: { width: 700, height: 900, depth: 600 } }))
    expect(empty).toHaveLength(1)
    expect([empty[0]!.width, empty[0]!.height, empty[0]!.depth]).toEqual([700, 900, 600])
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
        // Учтём поворот вокруг Y (диагональный фасад/крышка скошенного угла).
        const rot = b.rotationY ?? 0
        const cosR = Math.abs(Math.cos(rot))
        const sinR = Math.abs(Math.sin(rot))
        const extentX = (cosR * b.width + sinR * b.depth) / 2
        const extentZ = (sinR * b.width + cosR * b.depth) / 2
        expect(Math.abs(b.x) + extentX).toBeLessThanOrEqual(
          p.dimensions.width / 2 + 1e-6,
        )
        expect(Math.abs(b.y) + b.height / 2).toBeLessThanOrEqual(
          p.dimensions.height / 2 + 1e-6,
        )
        expect(Math.abs(b.z) + extentZ).toBeLessThanOrEqual(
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

  it('changes when doorType changes between hinged and sliding', () => {
    const hinged = makeModule({
      parameters: { thickness: 16, shelfCount: 0, doorCount: 2, doorType: 'hinged' },
    })
    const sliding = makeModule({
      parameters: { thickness: 16, shelfCount: 0, doorCount: 2, doorType: 'sliding' },
    })
    expect(visualKey(hinged)).not.toBe(visualKey(sliding))
  })

  it('changes when custom module panels change', () => {
    const withPanels = makeModule({ type: 'custom', panels: defaultCustomPanels(700, 900, 600) })
    expect(visualKey(withPanels)).not.toBe(visualKey(makeModule({ type: 'custom' })))
    // Изменение позиции одной панели должно менять ключ.
    const moved = makeModule({
      type: 'custom',
      panels: defaultCustomPanels(700, 900, 600).map((p, i) => (i === 0 ? { ...p, x: p.x + 1 } : p)),
    })
    expect(visualKey(moved)).not.toBe(visualKey(withPanels))
  })

  it('changes when an appliance category or finish changes', () => {
    const oven = makeModule({
      type: 'appliance',
      parameters: { category: 'oven', finish: 'black' },
    })
    expect(visualKey(oven)).not.toBe(
      visualKey(makeModule({
        type: 'appliance',
        parameters: { category: 'microwave', finish: 'black' },
      })),
    )
    expect(visualKey(oven)).not.toBe(
      visualKey(makeModule({
        type: 'appliance',
        parameters: { category: 'oven', finish: 'white' },
      })),
    )
  })
})
