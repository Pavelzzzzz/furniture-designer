import type { Box2D } from './collision'
import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import {
  collectMovedElements,
  collectStaticElements,
  findCollisions,
  moduleElement,
  obbOverlapDepth,
} from './collision'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'cabinet',
    name: 'Модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 600, height: 2000, depth: 600 },
    parameters: { doorCount: 1, thickness: 16, backThickness: 0, shelfCount: 0 },
    children: [],
    ...overrides,
  }
}

describe('obbOverlapDepth', () => {
  const a: Box2D = { cx: 0, cz: 0, hw: 100, hd: 100, angle: 0 }

  it('is zero for separated boxes', () => {
    const b: Box2D = { cx: 300, cz: 0, hw: 100, hd: 100, angle: 0 }
    expect(obbOverlapDepth(a, b)).toBe(0)
  })

  it('returns the minimal penetration depth', () => {
    // Пересечение по X: 100+100-150=50, по Z: 200 → минимальная глубина 50.
    const b: Box2D = { cx: 150, cz: 0, hw: 100, hd: 100, angle: 0 }
    expect(obbOverlapDepth(a, b)).toBe(50)
  })

  it('accounts for rotation', () => {
    // Повёрнутый на 45° прямоугольник проектируется на оси иначе.
    const b: Box2D = { cx: 141.4, cz: 0, hw: 100, hd: 100, angle: Math.PI / 4 }
    expect(obbOverlapDepth(a, b)).toBeGreaterThan(0)
    expect(obbOverlapDepth(a, { ...b, cx: 400 })).toBe(0)
  })
})

describe('moduleElement / collectStaticElements', () => {
  it('places the module footprint in world coordinates with rotation', () => {
    const mod = makeModule({
      position: { x: 1000, y: 0, z: 500 },
      rotation: { x: 0, y: 90, z: 0 },
      dimensions: { width: 600, height: 2000, depth: 400 },
    })
    const el = moduleElement(mod)
    expect(el.parts).toHaveLength(1)
    const [p] = el.parts
    expect(p!.cx).toBeCloseTo(1000, 6)
    expect(p!.cz).toBeCloseTo(500, 6)
    // После поворота 90° ширина идёт вдоль Z.
    expect(p!.angle).toBeCloseTo(Math.PI / 2, 6)
    expect(el.minY).toBe(0)
    expect(el.maxY).toBe(2000)
  })

  it('collectStaticElements maps every module', () => {
    const els = collectStaticElements([makeModule({ id: 'a' }), makeModule({ id: 'b' })])
    expect(els).toHaveLength(2)
    expect(els.map(e => e.moduleId).sort()).toEqual(['a', 'b'])
  })
})

describe('collectMovedElements', () => {
  it('ignores closed openings', () => {
    const mod = makeModule()
    expect(collectMovedElements([mod], {})).toEqual([])
    expect(collectMovedElements([mod], { 'mod-1#0': 0 })).toEqual([])
  })

  it('produces one element per opened opening with world-space parts', () => {
    const mod = makeModule({ position: { x: 2000, y: 0, z: 0 } })
    const els = collectMovedElements([mod], { 'mod-1#0': 1 })
    expect(els).toHaveLength(1)
    const el = els[0]!
    expect(el.key).toBe('mod-1#0')
    expect(el.parts.length).toBeGreaterThan(0)
    // Дверь открыта на 110° — ушла вбок от фасада, центр в мире рядом с модулем.
    const p = el.parts[0]!
    expect(Math.abs(p.cx - 2000)).toBeLessThan(1000)
    expect(el.maxY).toBeGreaterThan(el.minY)
  })

  it('does not treat a door opening at a different height as colliding', () => {
    const low = makeModule({ id: 'low', position: { x: 0, y: 0, z: 0 } })
    const high = makeModule({ id: 'high', position: { x: 0, y: 3000, z: 0 } })
    const moved = collectMovedElements([low], { 'low#0': 1 })
    const statics = collectStaticElements([high])
    expect(findCollisions(moved, statics)).toEqual([])
  })
})

describe('findCollisions', () => {
  const drawerDims = { width: 600, height: 200, depth: 500 }
  const drawer = (id: string, z: number, rotY: number) =>
    makeModule({ id, type: 'drawer', position: { x: 0, y: 0, z }, rotation: { x: 0, y: rotY, z: 0 }, dimensions: drawerDims, parameters: {} })

  it('detects a pulled-out drawer hitting a cabinet in front of it', () => {
    // Ящик выдвигается в +Z; перед ним — высокий шкаф.
    const dr = drawer('dr', 0, 0)
    const cabinet = makeModule({ id: 'cab', position: { x: 0, y: 0, z: 600 } })
    const moved = collectMovedElements([dr], { 'dr#0': 1 })
    const statics = collectStaticElements([cabinet])
    const collisions = findCollisions(moved, statics)
    expect(collisions.length).toBeGreaterThan(0)
    expect(collisions[0]!.aKey).toBe('dr#0')
    expect(collisions[0]!.bKey).toBe('module:cab')
    expect(collisions[0]!.depthMm).toBeGreaterThan(0)
  })

  it('does not collide a drawer with its own module', () => {
    const dr = drawer('dr', 0, 0)
    const moved = collectMovedElements([dr], { 'dr#0': 1 })
    const statics = collectStaticElements([dr])
    expect(findCollisions(moved, statics)).toEqual([])
  })

  it('detects two opposing open drawers meeting in a narrow passage', () => {
    // Фронты смотрят друг на друга, зазор 200 мм; ход каждого ящика 460 мм.
    const a = drawer('a', 0, 0)
    const b = drawer('b', 800, 180)
    const moved = [...collectMovedElements([a], { 'a#0': 1 }), ...collectMovedElements([b], { 'b#0': 1 })]
    expect(moved).toHaveLength(2)
    const collisions = findCollisions(moved, [])
    expect(collisions).toHaveLength(1)
    expect(collisions[0]!.depthMm).toBeGreaterThan(0)
  })

  it('reports nothing when everything is closed', () => {
    const a = drawer('a', 0, 0)
    const b = drawer('b', 800, 180)
    expect(findCollisions(collectMovedElements([a], {}), collectStaticElements([b]))).toEqual([])
  })

  it('reports nothing for a drawer pulled into free space', () => {
    const a = drawer('a', 0, 0)
    const far = makeModule({ id: 'far', position: { x: 0, y: 0, z: 3000 } })
    const moved = collectMovedElements([a], { 'a#0': 1 })
    expect(findCollisions(moved, collectStaticElements([far]))).toEqual([])
  })
})
