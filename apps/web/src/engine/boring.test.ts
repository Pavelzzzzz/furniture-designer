import type { Part } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import {
  boringMapsForParts,
  classifyPartRole,
  countBoringHoles,
  HINGE_CUP,
  hingeCupPositions,
  holesForPart,
  system32Positions,
} from './boring'

describe('system32Positions', () => {
  it('строит колонну с первым отверстием 37 мм и шагом 32 мм', () => {
    const pos = system32Positions(720)
    expect(pos[0]).toBe(37)
    expect(pos[1]).toBe(69)
    expect(pos.at(-1)!).toBe(37 + 32 * Math.floor((720 - 74) / 32))
    // Все позиции с шагом 32 и в пределах панели (отступ 37 с обеих сторон)
    for (const y of pos) {
      expect(y).toBeGreaterThanOrEqual(37)
      expect(y).toBeLessThanOrEqual(720 - 37 + 1e-9)
    }
  })

  it('для короткой панели (< 74 мм) отверстий нет', () => {
    expect(system32Positions(50)).toEqual([])
    expect(system32Positions(0)).toEqual([])
    expect(system32Positions(74)).toEqual([37])
  })

  it('уважает переопределённые шаг и отступ', () => {
    expect(system32Positions(200, 50, 25)).toEqual([25, 75, 125, 175])
  })
})

describe('hingeCupPositions', () => {
  it('две петли: по 100 мм от краёв, X = 20.5 мм, Ø35', () => {
    const holes = hingeCupPositions(700, 2)
    expect(holes).toHaveLength(2)
    expect(holes[0]!.y).toBe(100)
    expect(holes[1]!.y).toBe(600)
    for (const h of holes) {
      expect(h.x).toBe(HINGE_CUP.edgeDistance)
      expect(h.diameter).toBe(35)
      expect(h.kind).toBe('hinge_cup')
    }
  })

  it('три петли: крайние 100 мм, средняя — по центру', () => {
    const ys = hingeCupPositions(700, 3).map(h => h.y)
    expect(ys).toEqual([100, 350, 600])
  })

  it('одна петля — по центру фасада; ноль петель — пусто', () => {
    expect(hingeCupPositions(700, 1).map(h => h.y)).toEqual([350])
    expect(hingeCupPositions(700, 0)).toEqual([])
  })
})

describe('classifyPartRole', () => {
  it('боковина -> side, дверь -> door, раздвижная и прочие -> plain', () => {
    expect(classifyPartRole('Боковина')).toBe('side')
    expect(classifyPartRole('Дверь 1')).toBe('door')
    expect(classifyPartRole('Дверь раздвижная')).toBe('plain')
    expect(classifyPartRole('Полка 1')).toBe('plain')
    expect(classifyPartRole('Задняя стенка')).toBe('plain')
  })
})

describe('holesForPart', () => {
  it('боковина: колонна Ø5 по высоте', () => {
    const holes = holesForPart(560, 720, 'Боковина')
    expect(holes.length).toBeGreaterThan(0)
    expect(holes.every(h => h.diameter === 5 && h.kind === 'system32')).toBe(true)
    expect(holes.every(h => h.x === 37)).toBe(true)
  })

  it('дверь высотой 2100: три чашки; 700 — две', () => {
    expect(holesForPart(400, 2100, 'Дверь 1')).toHaveLength(3)
    expect(holesForPart(400, 700, 'Дверь 1')).toHaveLength(2)
  })

  it('plain-деталь без отверстий', () => {
    expect(holesForPart(500, 500, 'Полка 1')).toEqual([])
  })
})

describe('boringMapsForParts / countBoringHoles', () => {
  function part(overrides: Partial<Part> = {}): Part {
    return {
      id: 'p1',
      number: 1,
      moduleId: 'mat-1',
      name: 'Боковина',
      width: 560,
      height: 720,
      depth: 16,
      materialId: 'm',
      quantity: 2,
      edgeBanding: { top: false, right: false, bottom: false, left: false },
      grainDirection: 'none',
      ...overrides,
    }
  }

  it('группирует карты по имени и суммирует quantity', () => {
    const maps = boringMapsForParts([
      part({ id: 'a', name: 'Боковина', quantity: 2, number: 1 }),
      part({ id: 'b', name: 'Боковина', quantity: 3, number: 2 }),
      part({ id: 'c', name: 'Дверь 1', width: 400, height: 700, quantity: 1, number: 3 }),
    ])
    expect(maps).toHaveLength(2)
    const side = maps.find(m => m.name === 'Боковина')!
    expect(side.quantity).toBe(5)
    expect(side.numbers).toEqual([1, 2])
    expect(side.holes.length).toBe(system32Positions(720).length)
    const door = maps.find(m => m.name === 'Дверь 1')!
    expect(door.holes).toHaveLength(2)
    expect(door.numbers).toEqual([3])
  })

  it('numbers собирает номера всех деталей при объединении по имени', () => {
    const maps = boringMapsForParts([
      part({ id: 'a', name: 'Боковина', quantity: 1, number: 1 }),
      part({ id: 'b', name: 'Боковина', quantity: 1, number: 4 }),
      part({ id: 'c', name: 'Боковина', quantity: 1, number: 7 }),
    ])
    expect(maps).toHaveLength(1)
    expect(maps[0]!.numbers).toEqual([1, 4, 7])
  })

  it('countBoringHoles учитывает quantity и роли', () => {
    const parts = [
      part({ name: 'Боковина', quantity: 2 }),
      part({ name: 'Дверь 1', width: 400, height: 700, quantity: 1 }),
      part({ name: 'Полка 1', quantity: 5 }),
    ]
    const expected = 2 * system32Positions(720).length + 2
    expect(countBoringHoles(parts)).toBe(expected)
  })
})
