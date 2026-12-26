import type { QuoteResponseDto } from '@/engine/pricing/quote'
import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@/engine/model/project'
import { buildPresentationDocument } from './presentationPdf'
import { buildProposalDocument } from './proposalPdf'

const quote: QuoteResponseDto = {
  currency: 'BYN',
  best_total: 1500,
  materials: [
    {
      name: 'ЛДСП 16мм Белый',
      sheets: 2,
      best_total: 1000,
      variants: [],
    },
  ],
  hardware: [
    {
      category: 'hinge',
      quantity: 4,
      best_total: 120,
      variants: [],
    },
    {
      category: 'appliance:samsung-rb34t602eww',
      quantity: 1,
      best_total: 300,
      variants: [],
    },
  ],
  services: [
    {
      service: 'cutting',
      quantity: 3.5,
      unit: 'm2',
      best_total: 80,
      variants: [],
    },
  ],
}

describe('buildProposalDocument', () => {
  it('builds sections, modules and totals from project and quote', () => {
    const project = createEmptyProject()
    project.name = 'Кухня-2026'
    project.modules = [
      {
        id: 'm1',
        number: 1,
        type: 'base_cabinet',
        name: 'Тумба 600',
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        dimensions: { width: 600, height: 850, depth: 600 },
        parameters: {},
        children: [],
      },
    ]
    project.parts = [{ id: 'p1', number: 1, moduleId: 'm1', name: 'Боковина', width: 600, height: 720, depth: 16, materialId: 'x', quantity: 2, edgeBanding: { top: false, right: false, bottom: false, left: false }, grainDirection: 'vertical' }]
    const doc = buildProposalDocument({
      project,
      quote,
      totals: { best: 1500, selected: 1450 },
      date: new Date(2026, 0, 5),
    })
    expect(doc.date).toBe('05.01.2026')
    expect(doc.hasQuote).toBe(true)
    expect(doc.currency).toBe('BYN')
    expect(doc.modules).toHaveLength(1)
    expect(doc.modules[0]!.dimensions).toBe('600×850×600 мм')
    expect(doc.room).toEqual({ width: 5000, depth: 4000, height: 2700 })
    expect(doc.partsCount).toBe(2)
    expect(doc.sections.map(s => s.title)).toEqual([
      'Материалы',
      'Фурнитура и техника',
      'Услуги производства',
    ])
    expect(doc.sections[1]!.rows[0]!.label).toBe('Петли')
    expect(doc.sections[1]!.rows[1]!.label).toContain('Холодильник')
    expect(doc.sections[2]!.rows[0]!.label).toBe('Распил плитных материалов')
    expect(doc.sections[2]!.rows[0]!.unit).toBe('м²')
    expect(doc.bestTotal).toBe(1500)
    expect(doc.selectedTotal).toBe(1450)
  })

  it('пересчитывает смету и итоги в валюту проекта по курсам', () => {
    const project = createEmptyProject()
    project.currency = 'RUB'
    project.exchangeRates = { ...project.exchangeRates, RUB: 27 }
    const doc = buildProposalDocument({
      project,
      quote,
      totals: { best: 1500, selected: 1450 },
      date: new Date(2026, 0, 5),
    })
    expect(doc.currency).toBe('RUB')
    // Смета пришла в BYN; 1 BYN = 27 RUB.
    expect(doc.sections[0]!.rows[0]!.total).toBe(27000)
    expect(doc.sections[1]!.rows[0]!.total).toBe(3240)
    expect(doc.sections[1]!.rows[1]!.total).toBe(8100)
    expect(doc.sections[2]!.rows[0]!.total).toBe(2160)
    expect(doc.bestTotal).toBe(40500)
    expect(doc.selectedTotal).toBe(39150)

    const presentation = buildPresentationDocument({
      project,
      quote,
      totals: { best: 1500, selected: 1450 },
      date: new Date(2026, 0, 5),
    })
    expect(presentation.currency).toBe('RUB')
    expect(presentation.selectedTotal).toBe(39150)
    expect(presentation.sections[0]!.rows[0]!.total).toBe(27000)
  })

  it('works without a quote and hides disabled room', () => {
    const project = createEmptyProject()
    project.room.enabled = false
    const doc = buildProposalDocument({
      project,
      quote: null,
      totals: { best: 0, selected: 0 },
      date: new Date(2026, 10, 3),
    })
    expect(doc.hasQuote).toBe(false)
    expect(doc.sections).toEqual([])
    expect(doc.room).toBeNull()
    expect(doc.date).toBe('03.11.2026')
  })
})

describe('buildPresentationDocument', () => {
  it('includes plan svg, materials, room facts and filters screenshots', () => {
    const project = createEmptyProject()
    project.name = 'Гардеробная'
    const doc = buildPresentationDocument({
      project,
      quote,
      totals: { best: 1500, selected: 1500 },
      screenshots: ['data:image/png;base64,AAA', 'http://evil', ''],
      date: new Date(2026, 2, 8),
    })
    expect(doc.projectName).toBe('Гардеробная')
    expect(doc.room?.windows).toBe(1)
    expect(doc.room?.lighting).toBe('day')
    expect(doc.materials.length).toBeGreaterThan(0)
    expect(doc.planSvg).toContain('<svg')
    expect(doc.screenshots).toEqual(['data:image/png;base64,AAA'])
    expect(doc.hasQuote).toBe(true)
    expect(doc.sections).toHaveLength(3)
  })
})
