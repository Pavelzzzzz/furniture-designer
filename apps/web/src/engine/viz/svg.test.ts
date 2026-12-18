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
        { partId: 'a', name: 'Боковина', x: 0, y: 0, width: 560, height: 720, rotated: false },
        { partId: 'b', name: 'Дверь <1>', x: 600, y: 0, width: 400, height: 700, rotated: true },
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
  it('рисует отверстия как кружки, чашки крупнее', () => {
    const svg = boringMapSvg(boredFixture())
    expect(svg).toContain('<circle')
    expect((svg.match(/<circle /g) ?? []).length).toBe(3)
    // Чашка Ø35*0.1/2 = 1.75px, 32-система Ø5 -> min radius 1
    expect(svg).toContain('r="1.75"')
    expect(svg).toContain('Боковина')
    expect(svg).toContain('2 отв. × 2')
  })

  it('пустой вход -> валидный пустой svg', () => {
    expect(boringMapSvg([])).toContain('<svg')
  })
})
