import type { BoredPart } from '@/engine/boring'
import type { Part } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { buildDrawingPages, buildIndexSvg } from '@/engine/export/drawingsPdf'
import { drawingsIndexSvg, partDrawingSvg, partToBoredPart } from './drawings'

function part(overrides: Partial<Part> = {}): Part {
  return {
    id: 'p1',
    number: 1,
    moduleId: 'm1',
    name: 'Боковина',
    width: 600,
    height: 720,
    depth: 16,
    materialId: 'mat1',
    quantity: 2,
    edgeBanding: { top: true, right: false, bottom: false, left: true },
    grainDirection: 'vertical',
    ...overrides,
  }
}

const bored: BoredPart = {
  partId: 'p1',
  name: 'Боковина',
  numbers: [1],
  width: 600,
  height: 720,
  quantity: 2,
  holes: [{ x: 37, y: 32, diameter: 5, kind: 'system32' }],
}

describe('partDrawingSvg', () => {
  it('renders dimensions, title block, edge banding and holes', () => {
    const svg = partDrawingSvg(bored, part(), { materialName: 'ЛДСП 16 мм' })
    expect(svg).toContain('<svg')
    expect(svg).toContain('600 мм')
    expect(svg).toContain('720 мм')
    expect(svg).toContain('Деталь №1')
    expect(svg).toContain('ЛДСП 16 мм')
    expect(svg).toContain('Кол-во: 2 шт')
    expect(svg).toContain('Отверстия: 1 шт (Ø5)')
    // подсветка кромки: две стороны (top + left)
    expect((svg.match(/stroke="#2563eb" stroke-width="4"/g) ?? []).length).toBe(2)
    // отверстие
    expect(svg).toContain('stroke="#1d4ed8"')
  })

  it('renders without meta and marks hinge cup holes with a cross', () => {
    const cupPart: BoredPart = {
      ...bored,
      name: 'Фасад',
      numbers: [2],
      holes: [{ x: 100, y: 100, diameter: 35, kind: 'hinge_cup' }],
    }
    const svg = partDrawingSvg(cupPart, undefined)
    expect(svg).toContain('Деталь №2')
    expect(svg).toContain('stroke="#b91c1c"')
    expect(svg).toContain('Отверстия: 1 шт (Ø35)')
  })
})

describe('partToBoredPart', () => {
  it('creates an empty-hole bored part from a part', () => {
    const bp = partToBoredPart(part())
    expect(bp.holes).toEqual([])
    expect(bp.width).toBe(600)
    expect(bp.quantity).toBe(2)
  })
})

describe('buildDrawingPages / index', () => {
  it('matches bored parts by name and fills missing ones', () => {
    const parts = [part(), part({ id: 'p2', number: 2, name: 'Полка', width: 564, height: 500, moduleId: 'mat1' })]
    const pages = buildDrawingPages(parts, [bored], id => id === 'mat1' ? 'ЛДСП' : id)
    expect(pages).toHaveLength(2)
    expect(pages[0]!.part.holes).toHaveLength(1)
    expect(pages[0]!.svg).toContain('Отверстия: 1 шт')
    expect(pages[1]!.part.holes).toHaveLength(0)
    const index = buildIndexSvg(parts, [bored], () => 'ЛДСП', 'Кухня')
    expect(index).toContain('Кухня')
    expect(index).toContain('Полка')
  })

  it('drawingsIndexSvg lists all positions', () => {
    const svg = drawingsIndexSvg(
      [{ part: bored, materialName: 'ЛДСП', depth: 16 }],
      'Шкаф',
    )
    expect(svg).toContain('Спецификация деталей · Шкаф')
    expect(svg).toContain('Всего позиций: 1')
    expect(svg).toContain('Боковина')
    expect(svg).toContain('600×720×16')
  })
})
