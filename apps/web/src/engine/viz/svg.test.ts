import type { BoredPart } from '@/engine/boring'
import type { SheetLayout } from '@/engine/nesting/guillotine'
import { describe, expect, it } from 'vitest'
import { boringMapSvg, sheetMapSvg } from './svg'

function sheetFixture(): SheetLayout[] {
  return [
    {
      sheetWidth: 2800,
      sheetHeight: 2070,
      utilization: 42.5,
      parts: [
        { partId: 'a', name: 'Боковина', number: 1, x: 0, y: 0, width: 560, height: 720, rotated: false },
        { partId: 'b', name: 'Дверь <1>', number: 2, x: 600, y: 0, width: 400, height: 700, rotated: true },
      ],
    },
    {
      sheetWidth: 2800,
      sheetHeight: 2070,
      utilization: 10,
      parts: [],
    },
  ]
}

function boredFixture(): BoredPart[] {
  return [
    {
      partId: 's1',
      name: 'Боковина',
      numbers: [1, 2],
      width: 560,
      height: 720,
      quantity: 2,
      holes: [
        { x: 37, y: 37, diameter: 5, kind: 'system32' },
        { x: 37, y: 69, diameter: 5, kind: 'system32' },
      ],
    },
    {
      partId: 'd1',
      name: 'Дверь 1',
      numbers: [3],
      width: 400,
      height: 700,
      quantity: 1,
      holes: [
        { x: 20.5, y: 100, diameter: 35, kind: 'hinge_cup' },
      ],
    },
  ]
}

describe('sheetMapSvg', () => {
  it('рисует по листу с позициями деталей и пустой лист', () => {
    const svg = sheetMapSvg(sheetFixture())
    expect(svg).toContain('<svg')
    expect(svg).toContain('data-sheet="0"')
    expect(svg).toContain('data-sheet="1"')
    // 2 листа + 2 детали = минимум 4 rect
    expect((svg.match(/<rect /g) ?? []).length).toBeGreaterThanOrEqual(4)
    expect(svg).toContain('Боковина')
  })

  it('экранирует спецсимволы в подписях', () => {
    const svg = sheetMapSvg(sheetFixture())
    expect(svg).toContain('Дверь &lt;1&gt;')
    expect(svg).not.toContain('Дверь <1>')
  })

  it('отключает подписи и уважает scale', () => {
    const svg = sheetMapSvg(sheetFixture(), { labels: false, scale: 0.2 })
    expect(svg).not.toContain('Боковина')
    // ширина листа 2800мм * 0.2 = 560px на лист, 2 листа + gap 24
    expect(svg).toContain('width="1144"')
  })

  it('пустой вход -> валидный пустой svg', () => {
    expect(sheetMapSvg([])).toContain('<svg')
  })
})

describe('boringMapSvg', () => {
  it('рисует отверстия крупными кружками, чашки крупнее и с подписями', () => {
    const svg = boringMapSvg(boredFixture())
    expect(svg).toContain('<circle')
    expect((svg.match(/<circle /g) ?? []).length).toBe(3)
    // Минимальный читаемый радиус: Ø5 32-й системы — 2.5px, чашка Ø35 — 5px.
    expect(svg).toContain('r="2.5"')
    expect(svg).toContain('r="5"')
    expect(svg).toContain('Боковина')
    expect(svg).toContain('2 отв. × 2')
    expect(svg).toContain('Ø5')
    expect(svg).toContain('Ø35')
    expect(svg).toContain('32-я система')
    expect(svg).toContain('чашки петель')
  })

  it('масштабирует панель и значки под переданный scale', () => {
    const small = boringMapSvg(boredFixture().slice(0, 1), { scale: 0.1 })
    const large = boringMapSvg(boredFixture().slice(0, 1), { scale: 0.4 })
    // Ширина панели 560 мм: 56px против 224px внутри холста (плюс поля).
    expect(large).toContain('width="224"')
    expect(small).not.toContain('width="224"')
  })

  it('пустой вход -> валидный пустой svg', () => {
    expect(boringMapSvg([])).toContain('<svg')
  })
})
