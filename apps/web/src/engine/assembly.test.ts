import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { assemblySvg } from './assembly'
import { defaultCustomPanels } from './cabinet/custom'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'base_cabinet',
    name: 'Шкаф низкий',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 600, height: 720, depth: 600 },
    parameters: { thickness: 16, backThickness: 3, shelfCount: 1, doorCount: 2 },
    children: [],
    ...overrides,
  }
}

describe('assemblySvg', () => {
  it('renders a valid svg with all carcass panel labels', () => {
    const svg = assemblySvg(makeModule())
    expect(svg).toContain('<svg')
    expect(svg).toContain('viewBox=')
    expect(svg).toContain('Боковина ×2')
    expect(svg).toContain('Дно')
    expect(svg).toContain('Крышка')
    expect(svg).toContain('Задняя стенка')
    expect(svg).toContain('Полка 1')
    // Панели + выносные линии.
    expect((svg.match(/<polygon /g) ?? []).length).toBeGreaterThanOrEqual(5 * 3)
    expect((svg.match(/<line /g) ?? []).length).toBeGreaterThanOrEqual(6)
  })

  it('draws confirmat glyphs and a summary for carcass modules', () => {
    const svg = assemblySvg(makeModule({ dimensions: { width: 600, height: 720, depth: 300 } }))
    // 4 угловых соединения.
    expect((svg.match(/<circle /g) ?? []).length).toBe(4)
    // Глубина 300 → 2 конфирмата на соединение × 4 = 8.
    expect(svg).toContain('Конфирмат 7×50 — 8 шт.')
  })

  it('mentions eccentrics for tall cabinets', () => {
    const svg = assemblySvg(makeModule({ type: 'cabinet', dimensions: { width: 600, height: 2200, depth: 300 } }))
    expect(svg).toContain('Экцентрик 15 мм — 4 шт.')
  })

  it('escapes module names in the aria label', () => {
    const svg = assemblySvg(makeModule({ name: 'Угол <A>' }))
    expect(svg).toContain('aria-label="Схема сборки: Угол &lt;A&gt;"')
  })

  it('renders custom modules from their actual panels without fasteners', () => {
    const mod = makeModule({ type: 'custom', panels: defaultCustomPanels(700, 900, 600) })
    const svg = assemblySvg(mod)
    expect(svg).toContain('Боковина левая')
    expect(svg).toContain('Задняя стенка')
    // У свободного конструктора нет выведенных соединений — ни значков.
    expect((svg.match(/<circle /g) ?? []).length).toBe(0)
    expect(svg).not.toContain('Конфирмат')
  })

  it('returns an empty svg for a custom module without panels', () => {
    const svg = assemblySvg(makeModule({ type: 'custom' }))
    expect(svg).toContain('<svg')
    expect(svg).not.toContain('<polygon')
  })
})
