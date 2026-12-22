import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import {
  checkErgonomics,
  PASSAGE_MIN_MM,
  WORKTOP_MIN_MM,
} from './ergonomics'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'base_cabinet',
    name: 'Модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 600, height: 720, depth: 600 },
    parameters: { doorCount: 1, thickness: 16, backThickness: 0, shelfCount: 0 },
    children: [],
    ...overrides,
  }
}

describe('checkErgonomics — рабочая поверхность', () => {
  it('warns when the worktop is below 850 mm', () => {
    const issues = checkErgonomics([makeModule({ dimensions: { width: 600, height: 720, depth: 600 } })])
    const worktop = issues.filter(i => i.id.startsWith('worktop:'))
    expect(worktop).toHaveLength(1)
    expect(worktop[0]!.level).toBe('warning')
    expect(worktop[0]!.message).toContain('720')
  })

  it('warns when the worktop is above 910 mm', () => {
    const issues = checkErgonomics([
      makeModule({ position: { x: 0, y: 200, z: 0 }, dimensions: { width: 600, height: 720, depth: 600 } }),
    ])
    expect(issues.filter(i => i.id.startsWith('worktop:'))).toHaveLength(1)
  })

  it('accepts a worktop within 850–910 mm', () => {
    const mod = makeModule({ position: { x: 0, y: WORKTOP_MIN_MM - 720, z: 0 } })
    expect(checkErgonomics([mod]).filter(i => i.id.startsWith('worktop:'))).toEqual([])
  })

  it('ignores tall cabinets and wall cabinets (not worktops)', () => {
    const tall = makeModule({ type: 'cabinet', dimensions: { width: 600, height: 2000, depth: 600 } })
    const wall = makeModule({ type: 'wall_cabinet', position: { x: 0, y: 1500, z: 0 }, dimensions: { width: 600, height: 720, depth: 350 } })
    expect(checkErgonomics([tall, wall]).filter(i => i.id.startsWith('worktop:'))).toEqual([])
  })
})

describe('checkErgonomics — проход', () => {
  // Высокие шкафы как ряды: не дают предупреждений о столешнице.
  const row = (id: string, z: number, rotY: number) =>
    makeModule({ id, type: 'cabinet', name: `Ряд ${id}`, position: { x: 0, y: 0, z }, rotation: { x: 0, y: rotY, z: 0 }, dimensions: { width: 600, height: 2000, depth: 400 } })

  it('warns about a passage narrower than 900 mm between facing rows', () => {
    // Зазор между fronts: (800-200) - 200 = 400 мм.
    const issues = checkErgonomics([row('a', 0, 0), row('b', 800, 180)])
    const passage = issues.filter(i => i.id.startsWith('passage:'))
    expect(passage).toHaveLength(1)
    expect(passage[0]!.level).toBe('warning')
    expect(passage[0]!.message).toContain('400')
  })

  it('accepts a passage of at least 900 mm', () => {
    // Зазор: (1600-200) - 200 = 1200 мм ≥ 900.
    expect(checkErgonomics([row('a', 0, 0), row('b', 1600, 180)]).filter(i => i.id.startsWith('passage:'))).toEqual([])
  })

  it('does not warn for rows facing the same direction', () => {
    // Оба фронта в +Z: это не встречный проход.
    expect(checkErgonomics([row('a', 0, 0), row('b', 800, 0)]).filter(i => i.id.startsWith('passage:'))).toEqual([])
  })

  it('measures X-facing passages after 90° rotation', () => {
    // Зазор вдоль X: (800-200) - 200 = 400 мм.
    const a = makeModule({ id: 'a', type: 'cabinet', position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 90, z: 0 }, dimensions: { width: 600, height: 2000, depth: 400 } })
    const b = makeModule({ id: 'b', type: 'cabinet', position: { x: 800, y: 0, z: 0 }, rotation: { x: 0, y: 270, z: 0 }, dimensions: { width: 600, height: 2000, depth: 400 } })
    const passage = checkErgonomics([a, b]).filter(i => i.id.startsWith('passage:'))
    expect(passage).toHaveLength(1)
    expect(passage[0]!.message).toContain(String(PASSAGE_MIN_MM))
  })

  it('ignores wall-hung rows (elevation above the floor)', () => {
    const high = makeModule({ id: 'high', type: 'wall_cabinet', position: { x: 0, y: 1500, z: 800 }, rotation: { x: 0, y: 180, z: 0 }, dimensions: { width: 600, height: 720, depth: 400 } })
    expect(checkErgonomics([row('a', 0, 0), high]).filter(i => i.id.startsWith('passage:'))).toEqual([])
  })
})

describe('checkErgonomics — коллизии открытых элементов', () => {
  const drawer = (id: string, z: number, rotY: number) =>
    makeModule({ id, type: 'drawer', name: `Ящик ${id}`, position: { x: 0, y: 0, z }, rotation: { x: 0, y: rotY, z: 0 }, dimensions: { width: 600, height: 200, depth: 500 }, parameters: {} })

  it('reports an error when an open drawer hits a cabinet', () => {
    const dr = drawer('dr', 0, 0)
    const cab = makeModule({ id: 'cab', type: 'cabinet', name: 'Шкаф', position: { x: 0, y: 0, z: 600 }, dimensions: { width: 600, height: 2000, depth: 600 } })
    const issues = checkErgonomics([dr, cab], { 'dr#0': 1 })
    const collisions = issues.filter(i => i.id.startsWith('collision:'))
    expect(collisions).toHaveLength(1)
    expect(collisions[0]!.level).toBe('error')
    expect(collisions[0]!.message).toContain('сталкивается')
  })

  it('reports nothing while the drawer is closed', () => {
    const dr = drawer('dr', 0, 0)
    const cab = makeModule({ id: 'cab', type: 'cabinet', position: { x: 0, y: 0, z: 600 }, dimensions: { width: 600, height: 2000, depth: 600 } })
    expect(checkErgonomics([dr, cab], { 'dr#0': 0 }).filter(i => i.id.startsWith('collision:'))).toEqual([])
    expect(checkErgonomics([dr, cab]).filter(i => i.id.startsWith('collision:'))).toEqual([])
  })
})
