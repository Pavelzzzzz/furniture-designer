import type { ExchangeRates } from './currency'
import type { Module, Part, Project, ServiceRates } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { applianceById } from '@/engine/appliances/catalog'
import { clearImportedModels, registerImportedModel } from '@/engine/appliances/imported'
import { countBoringHoles } from '@/engine/boring'
import {
  buildQuoteRequest,
  collectProjectAppliances,
  cuttingAreaM2,
  localQuote,
  quoteTotals,
  ratesToBynMultipliers,
  sheetsNeeded,
} from './quote'

function applianceMod(id: string, applianceId: string): Module {
  return {
    id,
    number: 1,
    type: 'appliance',
    name: 'Техника',
    position: { x: 0, y: 750, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 594, height: 595, depth: 570 },
    parameters: { applianceId, category: 'oven' },
    children: [],
  }
}

function part(overrides: Partial<Part> = {}): Part {
  return {
    id: 'p1',
    number: 1,
    moduleId: 'mat-1',
    name: 'Боковина',
    width: 1000,
    height: 2000,
    depth: 16,
    materialId: 'ldsp-white',
    quantity: 1,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    grainDirection: 'none',
    ...overrides,
  }
}

function projectFixture(parts: Part[], modules: Module[] = []): Project {
  return {
    id: 'proj-1',
    name: 'Тест',
    modules,
    parts,
    materials: [],
    hardware: [],
    currency: 'BYN',
    exchangeRates: {},
    purchaseVariants: { materials: {}, hardware: {}, services: {} },
    settings: {
      sawKerf: 0,
      serviceRates: {
        cutting: 1,
        edgeBanding: 2,
        boring: 0.5,
      } as ServiceRates,
    },
  } as unknown as Project
}

describe('buildQuoteRequest', () => {
  it('groups materials by materialId and computes service quantities', () => {
    const p1 = part({ id: 'a', materialId: 'ldsp-white', quantity: 2 })
    const p2 = part({ id: 'b', materialId: 'ldsp-white' })
    const p3 = part({ id: 'c', materialId: 'ldsp-oak' })
    const project = projectFixture([p1, p2, p3])

    const req = buildQuoteRequest(project)

    // Материалы сгруппированы по materialId (2 группы)
    expect(req.materials).toHaveLength(2)
    const white = req.materials.find(m => m.name === 'ldsp-white')
    const oak = req.materials.find(m => m.name === 'ldsp-oak')
    expect(white?.sheets).toBeGreaterThan(0)
    expect(oak?.sheets).toBeGreaterThan(0)

    // Услуги: cutting в м², edge_banding в п.м, boring в отверстиях
    expect(req.services.cutting_m2).toBeCloseTo(cuttingAreaM2([p1, p2, p3]), 2)
    expect(req.services.edge_banding_m).toBe(0) // кромка не назначена
    expect(req.services.boring_holes).toBe(countBoringHoles([p1, p2, p3]))
  })

  it('counts edge banding meters from part edges', () => {
    const p = part({
      width: 1000,
      height: 2000,
      edgeBanding: { top: true, bottom: true, left: true, right: true },
    })
    const project = projectFixture([p])
    const req = buildQuoteRequest(project)
    // (1000 + 1000 + 2000 + 2000) мм = 6 м
    expect(req.services.edge_banding_m).toBeCloseTo(6, 2)
  })

  it('adds catalog appliances as appliance:<id> hardware lines', () => {
    const modules = [
      applianceMod('a1', 'bosch-hbf014br0m'),
      applianceMod('a2', 'bosch-hbf014br0m'),
      applianceMod('a3', 'hansa-boew68111'),
    ]
    const req = buildQuoteRequest(projectFixture([], modules))
    expect(req.hardware).toEqual([
      { category: 'appliance:bosch-hbf014br0m', quantity: 2 },
      { category: 'appliance:hansa-boew68111', quantity: 1 },
    ])
    expect(req.materials).toHaveLength(0)
  })

  it('ignores appliance modules without a catalog id', () => {
    const modules = [
      applianceMod('a1', ''),
      applianceMod('a2', 'bosch-hbf014br0m'),
    ]
    const counts = collectProjectAppliances(modules)
    expect([...counts.entries()]).toEqual([['bosch-hbf014br0m', 1]])
    const req = buildQuoteRequest(projectFixture([], modules))
    expect(req.hardware).toEqual([
      { category: 'appliance:bosch-hbf014br0m', quantity: 1 },
    ])
  })

  it('uses the injected hardware catalog (БЗ) instead of project.hardware', () => {
    const module: Module = {
      id: 'd1',
      number: 1,
      type: 'door_swing',
      name: 'Шкаф с фасадом',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      dimensions: { width: 600, height: 1800, depth: 560 },
      parameters: { doorCount: 2 },
      children: [],
    }
    const project = projectFixture([], [module])
    const kbCatalog = [
      {
        id: 'blum-71t3550',
        name: 'Петля Blum CLIP top 110°',
        category: 'hinge' as const,
        brand: 'blum' as const,
        article: '71T3550',
        specs: {},
        compatibleWith: ['door_swing'],
      },
    ]

    // Без каталога (пустой project.hardware) петель в смете нет.
    const without = buildQuoteRequest(project)
    expect(without.hardware.every(h => h.category !== 'hinge')).toBe(true)

    // С каталогом БЗ петли появляются: 2 фасада × 2 петли = 4.
    const withKb = buildQuoteRequest(project, kbCatalog)
    expect(without.hardware).not.toEqual(withKb.hardware)
    expect(withKb.hardware).toContainEqual(
      expect.objectContaining({ category: 'hinge', quantity: 4 }),
    )
  })
})

describe('localQuote', () => {
  it('computes totals using project service rates', () => {
    const p = part({
      edgeBanding: { top: true, right: true, bottom: true, left: true },
    })
    const project = projectFixture([p])
    const quote = localQuote(project, {
      cutting: 2,
      edgeBanding: 1.5,
      boring: 0.5,
    })
    expect(quote.currency).toBe('BYN')

    const cutting = quote.services.find(s => s.service === 'cutting')
    const edge = quote.services.find(s => s.service === 'edge_banding')
    // cutting: 1000×2000 мм = 2 м² * 2 BYN/м² = 4
    expect(cutting?.best_total).toBeCloseTo(4, 2)
    // edge: 6 п.м * 1.5 BYN/п.м = 9
    expect(edge?.best_total).toBeCloseTo(9, 2)
    // boring: отверстия 32-й системы по боковине (первое 37 мм, шаг 32)
    const boring = quote.services.find(s => s.service === 'boring')
    expect(boring?.quantity).toBe(countBoringHoles([p]))
    expect(boring?.best_total).toBeCloseTo(countBoringHoles([p]) * 0.5, 2)
  })

  it('returns empty quote for empty project', () => {
    const project = projectFixture([])
    const quote = localQuote(project, { cutting: 1, edgeBanding: 2, boring: 0.5 })
    expect(quote.materials).toHaveLength(0)
    expect(quote.hardware).toHaveLength(0)
    expect(quote.services).toHaveLength(0)
    expect(quote.best_total).toBe(0)
  })

  it('prices catalog appliances with both store offers and marks the best', () => {
    const model = applianceById('samsung-ms23k3513ak')!
    const modules = [
      applianceMod('a1', model.id),
      applianceMod('a2', model.id),
    ]
    const project = projectFixture([], modules)
    const quote = localQuote(project, { cutting: 1, edgeBanding: 2, boring: 0.5 })
    const line = quote.hardware.find(
      h => h.category === `appliance:${model.id}`,
    )
    expect(line).toBeDefined()
    expect(line!.quantity).toBe(2)
    expect(line!.variants).toHaveLength(2)
    const cheapest = Math.min(...model.offers.map(o => o.price))
    const best = line!.variants.find(v => v.is_best)!
    expect(best.price).toBe(cheapest)
    expect(line!.best_total).toBeCloseTo(cheapest * 2, 2)
    expect(quote.best_total).toBeCloseTo(cheapest * 2, 2)
  })

  it('converts imported appliance offer currency to BYN', () => {
    registerImportedModel({
      id: 'import:21vek:eur-oven',
      category: 'oven',
      brand: 'Test',
      model: 'EUR1',
      name: 'Тест EUR',
      dimensions: { width: 594, height: 595, depth: 570 },
      finish: 'black',
      features: [],
      offers: [{
        storeId: '21vek',
        storeName: '21vek.by',
        url: '',
        price: 100,
        currency: 'EUR',
      }],
    })
    try {
      const project = projectFixture([], [applianceMod('a1', 'import:21vek:eur-oven')])
      project.exchangeRates = { BYN: 1, RUB: 27, USD: 0.33, EUR: 0.3 }
      const quote = localQuote(project, { cutting: 1, edgeBanding: 2, boring: 0.5 })
      const line = quote.hardware.find(h => h.category === 'appliance:import:21vek:eur-oven')
      expect(line).toBeDefined()
      // 100 EUR * (1 / 0.3) BYN/EUR = 333.33 BYN
      expect(line!.variants[0]).toMatchObject({ price: 100, currency: 'EUR', price_byn: 333.33 })
      expect(line!.best_total).toBeCloseTo(333.33, 2)
    } finally {
      clearImportedModels()
    }
  })
})

describe('sheetsNeeded', () => {
  it('counts sheets via guillotine nesting', () => {
    // Лист 2800×2070: деталь 1000×2000 -> 2 шт. на лист (1000+1000 по ширине)
    const p = part({ width: 1000, height: 2000 })
    expect(sheetsNeeded([], undefined, 0)).toBe(0)
    expect(sheetsNeeded([p], undefined, 0)).toBeGreaterThanOrEqual(1)
    expect(sheetsNeeded([p, p, p], undefined, 0)).toBeGreaterThanOrEqual(2)
  })
})

describe('quoteTotals', () => {
  it('sums best and selected totals', () => {
    const quote = {
      currency: 'BYN',
      materials: [],
      hardware: [],
      services: [],
      best_total: 100,
    }
    const totals = quoteTotals(quote, {
      materials: {},
      hardware: {},
      services: {},
    })
    expect(totals.best).toBe(0)
    expect(totals.selected).toBe(0)
  })

  it('handles missing quote', () => {
    const totals = quoteTotals(null, undefined)
    expect(totals.best).toBe(0)
    expect(totals.selected).toBe(0)
  })
})

describe('ratesToBynMultipliers', () => {
  it('includes BYN=1 and inverts exchange rates', () => {
    const map = ratesToBynMultipliers({ USD: 2 } as never)
    expect(map.BYN).toBe(1)
    expect(map.USD).toBeCloseTo(0.5, 6)
  })

  it('returns only BYN when no exchange rates', () => {
    const map = ratesToBynMultipliers({} as ExchangeRates)
    expect(Object.keys(map)).toEqual(['BYN'])
  })
})
