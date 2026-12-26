import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { defaultCustomPanels } from './custom'
import { generateAllParts, generateCabinetParts } from './generator'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'cabinet',
    name: 'Тестовый модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 800, height: 720, depth: 400 },
    parameters: {},
    children: [],
    ...overrides,
  }
}

describe('generateCabinetParts', () => {
  it('generates sides, top/bottom and back for a basic cabinet', () => {
    const parts = generateCabinetParts(makeModule(), 'mat-1')
    // Боковина x2, Верх/Низ x2, Задняя стенка x1
    expect(parts).toHaveLength(3)
    const totalQty = parts.reduce((sum, p) => sum + p.quantity, 0)
    expect(totalQty).toBe(5)
  })

  it('sizes parts from module dimensions and thickness', () => {
    const mod = makeModule({
      dimensions: { width: 800, height: 720, depth: 400 },
      parameters: { thickness: 16, backThickness: 3 },
    })
    const parts = generateCabinetParts(mod, 'mat-1')

    const side = parts.find(p => p.name === 'Боковина')
    expect(side).toBeDefined()
    expect(side!.width).toBe(400) // depth
    expect(side!.height).toBe(720)
    expect(side!.depth).toBe(16)
    expect(side!.quantity).toBe(2)

    const topBottom = parts.find(p => p.name === 'Верх/Низ')
    expect(topBottom).toBeDefined()
    expect(topBottom!.width).toBe(768) // 800 - 2*16
    expect(topBottom!.height).toBe(400)
    expect(topBottom!.quantity).toBe(2)

    const back = parts.find(p => p.name === 'Задняя стенка')
    expect(back).toBeDefined()
    expect(back!.width).toBe(800)
    expect(back!.height).toBe(720)
    expect(back!.depth).toBe(3)
    expect(back!.quantity).toBe(1)

    for (const p of parts) expect(p.materialId).toBe('mat-1')

    // Авто-кромка по роли: передний торец боковины и горизонтальных панелей.
    expect(side!.edgeBanding).toEqual({ top: false, right: true, bottom: false, left: false })
    expect(topBottom!.edgeBanding).toEqual({ top: true, right: false, bottom: false, left: false })
    expect(back!.edgeBanding).toEqual({ top: false, right: false, bottom: false, left: false })
  })

  it('adds shelves and doors from parameters', () => {
    const mod = makeModule({
      parameters: { thickness: 16, backThickness: 3, shelfCount: 2, doorCount: 2 },
    })
    const parts = generateCabinetParts(mod, 'mat-1')
    // 3 базовые записи + 2 полки + 2 двери
    expect(parts).toHaveLength(7)

    const shelves = parts.filter(p => p.name.startsWith('Полка'))
    expect(shelves).toHaveLength(2)
    expect(shelves[0]!.width).toBe(768) // inner width
    expect(shelves[0]!.height).toBe(397) // innerD = depth - backThickness
    expect(shelves[0]!.edgeBanding).toEqual({ top: true, right: false, bottom: false, left: false })

    const doors = parts.filter(p => p.name.startsWith('Дверь'))
    expect(doors).toHaveLength(2)
    expect(doors[0]!.width).toBe(401) // (800 + 2) / 2
    expect(doors[0]!.height).toBe(722) // h + 2 overlay
    expect(doors[0]!.edgeBanding).toEqual({ top: true, right: true, bottom: true, left: true })
  })

  it('coerces string parameters from imported projects', () => {
    const mod = makeModule({
      parameters: { thickness: '16', backThickness: '3', shelfCount: '1', doorCount: '1' },
    })
    const parts = generateCabinetParts(mod, 'mat-1')
    const side = parts.find(p => p.name === 'Боковина')
    expect(side!.depth).toBe(16)
    expect(parts.filter(p => p.name.startsWith('Полка'))).toHaveLength(1)
    expect(parts.filter(p => p.name.startsWith('Дверь'))).toHaveLength(1)
  })

  it('assigns unique ids to every part', () => {
    const parts = generateCabinetParts(makeModule({ parameters: { shelfCount: 2, doorCount: 1 } }), 'mat-1')
    const ids = new Set(parts.map(p => p.id))
    expect(ids.size).toBe(parts.length)
  })
})

describe('generateAllParts', () => {
  it('includes only cabinet-like module types', () => {
    const modules = [
      makeModule({ id: 'a', type: 'base_cabinet' }),
      makeModule({ id: 'b', type: 'wall_cabinet' }),
      makeModule({ id: 'c', type: 'shelf' }),
      makeModule({ id: 'd', type: 'door_swing' }),
      makeModule({ id: 'e', type: 'corner_cabinet' }),
    ]
    const parts = generateAllParts(modules, 'mat-1')
    // 3 cabinet modules x 3 base records each (no shelves/doors configured)
    expect(parts).toHaveLength(9)
  })

  it('returns empty list for empty input', () => {
    expect(generateAllParts([], 'mat-1')).toEqual([])
  })

  it('проставляет глобальную нумерацию 1..N и привязку к модулю-владельцу', () => {
    const modules = [
      makeModule({ id: 'a', number: 1, type: 'base_cabinet' }),
      makeModule({ id: 'b', number: 2, type: 'wall_cabinet' }),
    ]
    const parts = generateAllParts(modules, 'mat-1')
    expect(parts.map(p => p.number)).toEqual(parts.map((_, i) => i + 1))
    // Каждый детальный номер привязан к id модуля-источника
    for (const p of parts) {
      expect(['a', 'b']).toContain(p.moduleId)
    }
    expect(parts.filter(p => p.moduleId === 'a').length).toBe(parts.filter(p => p.moduleId === 'b').length)
  })

  it('generates parts for cargo, drawer unit and angled corner', () => {
    const modules = [
      makeModule({ id: 'cargo', type: 'cargo', dimensions: { width: 250, height: 2100, depth: 550 }, parameters: { thickness: 16, backThickness: 3, shelfCount: 4, doorCount: 1 } }),
      makeModule({ id: 'unit', type: 'drawer_unit', dimensions: { width: 600, height: 850, depth: 600 }, parameters: { thickness: 16, backThickness: 3, shelfCount: 0, doorCount: 0, drawerCount: 3 } }),
      makeModule({ id: 'angle', type: 'corner_angled', dimensions: { width: 900, height: 850, depth: 900 }, parameters: { thickness: 16, backThickness: 3, shelfCount: 1, doorCount: 1, chamfer: 500 } }),
    ]
    const parts = generateAllParts(modules, 'mat-1')

    // Карго: корпус + 4 корзины + дверь
    expect(parts.filter(p => p.name.startsWith('Корзина'))).toHaveLength(4)
    // Тумба: 3 фасада + 3*(2 боковины + зад + дно)
    expect(parts.filter(p => p.name.startsWith('Фасад ящика'))).toHaveLength(3)
    expect(parts.filter(p => p.name.startsWith('Боковина ящика'))).toHaveLength(3)
    expect(parts.filter(p => p.name.startsWith('Дно ящика'))).toHaveLength(3)
    // Кромка деталей ящика: фасад — со всех сторон, боковина/зад — верх,
    // дно — без кромки.
    expect(parts.find(p => p.name === 'Фасад ящика 1')!.edgeBanding).toEqual({
      top: true,
      right: true,
      bottom: true,
      left: true,
    })
    expect(parts.find(p => p.name === 'Боковина ящика 1')!.edgeBanding).toEqual({
      top: true,
      right: false,
      bottom: false,
      left: false,
    })
    expect(parts.find(p => p.name === 'Задняя стенка ящика 1')!.edgeBanding).toEqual({
      top: true,
      right: false,
      bottom: false,
      left: false,
    })
    expect(parts.find(p => p.name === 'Дно ящика 1')!.edgeBanding).toEqual({
      top: false,
      right: false,
      bottom: false,
      left: false,
    })
    // У корпуса тумбы с ящиками кромка тоже назначается автоматически.
    const unitSide = parts.find(p => p.moduleId === 'unit' && p.name === 'Боковина')!
    expect(unitSide.edgeBanding).toEqual({ top: false, right: true, bottom: false, left: false })
    // Скошенный угол: диагональная дверь = chamfer*sqrt(2) - 6
    // (в списке также есть дверь карго с именем «Дверь 1» — берём последнюю).
    const doors = parts.filter(p => p.name === 'Дверь 1')
    expect(doors.at(-1)?.width).toBeCloseTo(500 * Math.SQRT2 - 6, 1)
  })

  it('generates one part per panel for a custom module', () => {
    const panels = defaultCustomPanels(700, 900, 600, 16, 3)
    const mod = makeModule({ id: 'custom', type: 'custom', dimensions: { width: 700, height: 900, depth: 600 }, panels })
    const parts = generateAllParts([mod], 'mat-1')

    expect(parts).toHaveLength(5) // ровно панели модуля
    // Боковины (толщина по X): плоскость ZY.
    const side = parts.find(p => p.name === 'Боковина левая')!
    expect(side.width).toBe(597) // 600 - 3
    expect(side.height).toBe(900)
    expect(side.depth).toBe(16)
    expect(side.grainDirection).toBe('vertical')
    // Авто-кромка панелей конструктора по имени роли.
    expect(side.edgeBanding).toEqual({ top: false, right: true, bottom: false, left: false })
    expect(parts.find(p => p.name === 'Дно')!.edgeBanding).toEqual({
      top: true,
      right: false,
      bottom: false,
      left: false,
    })
    expect(parts.find(p => p.name === 'Задняя стенка')!.edgeBanding).toEqual({
      top: false,
      right: false,
      bottom: false,
      left: false,
    })
    // Дно (толщина по Y): плоскость XZ, волокно вдоль ширины.
    const bottom = parts.find(p => p.name === 'Дно')!
    expect(bottom.width).toBe(668) // 700 - 2*16
    expect(bottom.height).toBe(597)
    expect(bottom.depth).toBe(16)
    expect(bottom.grainDirection).toBe('horizontal')
    // Задняя стенка (толщина по Z): плоскость XY.
    const back = parts.find(p => p.name === 'Задняя стенка')!
    expect(back.width).toBe(700)
    expect(back.height).toBe(900)
    expect(back.depth).toBe(3)
  })

  it('produces no parts for a custom module without panels', () => {
    const mod = makeModule({ id: 'empty-custom', type: 'custom' })
    expect(generateAllParts([mod], 'mat-1')).toEqual([])
  })

  it('adds countertop parts only when the countertop material is provided', () => {
    const modules = [
      makeModule({
        id: 'base-a',
        type: 'base_cabinet',
        position: { x: 300, y: 0, z: 0 },
        dimensions: { width: 600, height: 850, depth: 560 },
      }),
      makeModule({
        id: 'base-b',
        type: 'base_cabinet',
        position: { x: 900, y: 0, z: 0 },
        dimensions: { width: 600, height: 850, depth: 560 },
      }),
      makeModule({ id: 'wall', type: 'wall_cabinet' }),
    ]
    const without = generateAllParts(modules, 'mat-1')
    expect(without.some(p => p.metadata?.kind === 'countertop')).toBe(false)

    const withTop = generateAllParts(modules, 'mat-1', {
      countertopMaterial: {
        id: 'top-1',
        thickness: 38,
        sheetSize: { width: 3000, height: 600 },
      },
    })
    const tops = withTop.filter(p => p.metadata?.kind === 'countertop')
    expect(tops).toHaveLength(1)
    expect(tops[0]).toMatchObject({
      name: 'Столешница 1',
      width: 1200,
      height: 560,
      depth: 38,
      materialId: 'top-1',
      metadata: { kind: 'countertop', moduleIds: ['base-a', 'base-b'] },
    })
    // Корпусные детали остаются на основном материале.
    expect(
      withTop
        .filter(p => p.metadata?.kind !== 'countertop')
        .every(p => p.materialId === 'mat-1'),
    ).toBe(true)
  })
})
