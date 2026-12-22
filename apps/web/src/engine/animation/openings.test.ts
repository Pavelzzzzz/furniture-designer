import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { buildModuleVisuals } from '../cabinet/visuals'
import { applyOpening, collectModuleOpenings, collectOpenings } from './openings'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'cabinet',
    name: 'Тестовый модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 800, height: 2400, depth: 600 },
    parameters: { doorCount: 2, shelfCount: 0, thickness: 16 },
    children: [],
    ...overrides,
  }
}

describe('collectModuleOpenings', () => {
  it('returns no openings for a shelf', () => {
    expect(collectModuleOpenings(makeModule({ type: 'shelf' }))).toEqual([])
  })

  it('returns one hinge opening per door of a cabinet, handles follow their leaf', () => {
    const spec = collectModuleOpenings(makeModule({ parameters: { doorCount: 2 } }))
    expect(spec).toHaveLength(2)
    expect(spec[0]!.kind).toBe('hinge')
    expect(spec[0]!.hingeSide).toBe(-1)
    expect(spec[1]!.hingeSide).toBe(1)
    for (const s of spec) {
      expect(s.boxIndexes).toHaveLength(2)
      const boxes = buildModuleVisuals(makeModule({ parameters: { doorCount: 2 } }))
      expect(s.boxIndexes.every(i => boxes[i]!.role !== 'body')).toBe(true)
      expect(s.boxIndexes.map(i => boxes[i]!.role)).toEqual(['front', 'handle'])
    }
    expect(spec[0]!.key).not.toBe(spec[1]!.key)
  })

  it('treats a single door_swing as hinged on the left edge', () => {
    const spec = collectModuleOpenings(makeModule({ type: 'door_swing', parameters: {} }))
    expect(spec).toHaveLength(1)
    expect(spec[0]!.kind).toBe('hinge')
    expect(spec[0]!.maxAngleDeg).toBe(110)
  })

  it('clamps a custom hingeAngle to the maximum opening', () => {
    const spec = collectModuleOpenings(
      makeModule({ type: 'door_swing', parameters: { hingeAngle: 999 } }),
    )
    expect(spec[0]!.maxAngleDeg).toBe(170)
  })

  it('moves the front leaf of a sliding door', () => {
    const mod = makeModule({ type: 'door_sliding', parameters: {} })
    const spec = collectModuleOpenings(mod)
    expect(spec).toHaveLength(1)
    expect(spec[0]!.kind).toBe('sliding')
    expect(spec[0]!.travelMm).toBeGreaterThan(0)
    // Движется передняя створка (z > 0) и её ручка, задняя — нет.
    const boxes = buildModuleVisuals(mod)
    const moving = spec[0]!.boxIndexes
    expect(boxes[moving[0]!]!.z).toBeGreaterThan(0)
    expect(boxes.some((b, i) => b.role === 'front' && b.z < 0 && !moving.includes(i))).toBe(true)
  })

  it('slides the front leaf of a cabinet with sliding doors', () => {
    const mod = makeModule({
      parameters: { doorCount: 2, doorType: 'sliding', shelfCount: 0, thickness: 16 },
    })
    const spec = collectModuleOpenings(mod)
    expect(spec).toHaveLength(1)
    expect(spec[0]!.kind).toBe('sliding')
    expect(spec[0]!.label).toBe('Раздвижная дверь')
    const boxes = buildModuleVisuals(mod)
    const moving = spec[0]!.boxIndexes
    expect(moving.map(i => boxes[i]!.role)).toEqual(['front', 'handle'])
    const posed = applyOpening(boxes, spec[0]!, 1)
    expect(posed[moving[0]!]!.x).toBeCloseTo(boxes[moving[0]!]!.x + spec[0]!.travelMm!, 6)
    const backLeaf = boxes.findIndex((b, i) => b.role === 'front' && !moving.includes(i))
    expect(posed[backLeaf]!.x).toBeCloseTo(boxes[backLeaf]!.x, 6)
  })

  it('pulls the whole drawer box forward', () => {
    const drawer = makeModule({ type: 'drawer', dimensions: { width: 600, height: 200, depth: 500 }, parameters: {} })
    const spec = collectModuleOpenings(drawer)
    expect(spec).toHaveLength(1)
    expect(spec[0]!.kind).toBe('drawer')
    expect(spec[0]!.travelMm).toBe(Math.min(500, 500 - 40))
  })

  it('returns one drawer opening per drawer of a drawer unit', () => {
    const mod = makeModule({
      type: 'drawer_unit',
      dimensions: { width: 600, height: 850, depth: 600 },
      parameters: { drawerCount: 3 },
    })
    const spec = collectModuleOpenings(mod)
    expect(spec).toHaveLength(3)
    expect(spec.every(s => s.kind === 'drawer')).toBe(true)
    expect(spec.map(s => s.label)).toEqual(['Ящик 1', 'Ящик 2', 'Ящик 3'])
    const boxes = buildModuleVisuals(mod)
    for (const s of spec) {
      expect(s.boxIndexes.map(i => boxes[i]!.role)).toEqual(['front', 'handle'])
    }
  })

  it('pulls the cargo front, handle and all steel baskets as one block', () => {
    const mod = makeModule({
      type: 'cargo',
      dimensions: { width: 250, height: 2100, depth: 550 },
      parameters: { shelfCount: 4 },
    })
    const spec = collectModuleOpenings(mod)
    expect(spec).toHaveLength(1)
    expect(spec[0]!.kind).toBe('drawer')
    expect(spec[0]!.label).toBe('Карго')
    const boxes = buildModuleVisuals(mod)
    const moving = spec[0]!.boxIndexes
    expect(moving.some(i => boxes[i]!.role === 'front')).toBe(true)
    expect(moving.some(i => boxes[i]!.role === 'steel')).toBe(true)
    expect(moving.some(i => boxes[i]!.role === 'body')).toBe(false)
  })

  it('hinged diagonal door of the angled corner respects its base rotation', () => {
    const mod = makeModule({
      type: 'corner_angled',
      dimensions: { width: 900, height: 850, depth: 900 },
      parameters: { shelfCount: 1, doorCount: 1, chamfer: 500 },
    })
    const spec = collectModuleOpenings(mod)
    expect(spec).toHaveLength(1)
    expect(spec[0]!.kind).toBe('hinge')
    const boxes = buildModuleVisuals(mod)
    const posed = applyOpening(boxes, spec[0]!, 1)
    const panel = boxes[spec[0]!.boxIndexes[0]!]!
    expect(panel.rotationY).toBeCloseTo(Math.PI / 4, 6)
    const after = posed[spec[0]!.boxIndexes[0]!]!
    expect(after.rotationY).toBeCloseTo(Math.PI / 4 - (110 * Math.PI) / 180, 6)
    // Петля остаётся на месте: ребро полотна не смещается.
    const base = panel.rotationY ?? 0
    const hingeX = panel.x - (panel.width / 2) * Math.cos(base)
    const hingeZ = panel.z + (panel.width / 2) * Math.sin(base)
    expect(Math.hypot(after.x - hingeX, after.z - hingeZ)).toBeCloseTo(
      Math.hypot(panel.x - hingeX, panel.z - hingeZ),
      6,
    )
  })

  it('collectOpenings concatenates per module', () => {
    const a = makeModule({ id: 'a', parameters: { doorCount: 2 } })
    const b = makeModule({ id: 'b', type: 'drawer', parameters: {} })
    const all = collectOpenings([a, b])
    expect(new Set(all.map(s => s.key)).size).toBe(all.length)
    expect(all.some(s => s.moduleId === 'a')).toBe(true)
    expect(all.some(s => s.moduleId === 'b')).toBe(true)
  })
})

describe('applyOpening', () => {
  const cabinet = makeModule({ parameters: { doorCount: 2 } })
  const boxes = buildModuleVisuals(cabinet)

  it('open=0 returns the original boxes', () => {
    const spec = collectModuleOpenings(cabinet)[0]!
    expect(applyOpening(boxes, spec, 0)).toEqual(boxes)
  })

  it('hinge rotates the leaf around the hinge edge without stretching it', () => {
    const spec = collectModuleOpenings(cabinet)[0]!
    const posed = applyOpening(boxes, spec, 1)
    const panel = boxes[spec.boxIndexes[0]!]!
    const hingeX = panel.x - panel.width / 2 // side=-1 → левое ребло
    const hingeZ = panel.z // ось петли — в плоскости полотна
    for (const i of spec.boxIndexes) {
      const before = boxes[i]!
      const after = posed[i]!
      const rBefore = Math.hypot(before.x - hingeX, before.z - hingeZ)
      const rAfter = Math.hypot(after.x - hingeX, after.z - hingeZ)
      expect(rAfter).toBeCloseTo(rBefore, 6)
      expect(after.rotationY).toBeCloseTo((-110 * Math.PI) / 180, 6)
    }
    // Полотно распахнулось наружу, в плоскость перед фронтом.
    const moved = posed[spec.boxIndexes[0]!]!
    expect(moved.z).toBeGreaterThan(boxes[spec.boxIndexes[0]!]!.z)
  })

  it('hinge respects the hinge side', () => {
    const right = collectModuleOpenings(cabinet)[1]!
    const posed = applyOpening(boxes, right, 1)
    expect(posed[right.boxIndexes[0]!]!.rotationY).toBeCloseTo((110 * Math.PI) / 180, 6)
  })

  it('drawer translates forward only', () => {
    const drawer = makeModule({ type: 'drawer', dimensions: { width: 600, height: 200, depth: 500 }, parameters: {} })
    const spec = collectModuleOpenings(drawer)[0]!
    const db = buildModuleVisuals(drawer)
    const posed = applyOpening(db, spec, 1)
    for (const i of spec.boxIndexes) {
      expect(posed[i]!.x).toBeCloseTo(db[i]!.x, 6)
      expect(posed[i]!.z).toBeCloseTo(db[i]!.z + spec.travelMm!, 6)
      expect(posed[i]!.rotationY).toBeUndefined()
    }
  })

  it('sliding translates sideways only', () => {
    const mod = makeModule({ type: 'door_sliding', parameters: {} })
    const spec = collectModuleOpenings(mod)[0]!
    const sb = buildModuleVisuals(mod)
    const posed = applyOpening(sb, spec, 1)
    for (const i of spec.boxIndexes) {
      expect(posed[i]!.z).toBeCloseTo(sb[i]!.z, 6)
      expect(posed[i]!.x).toBeCloseTo(sb[i]!.x + spec.travelMm!, 6)
    }
  })

  it('clamps out-of-range open values', () => {
    const spec = collectModuleOpenings(cabinet)[0]!
    expect(applyOpening(boxes, spec, -1)).toEqual(boxes)
    const full = applyOpening(boxes, spec, 1)
    expect(applyOpening(boxes, spec, 5)).toEqual(full)
  })
})
