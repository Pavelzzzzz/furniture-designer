import { describe, expect, it } from 'vitest'
import {
  countPartPieces,
  createEmptyProject,
  DEFAULT_COUNTERTOP_MATERIAL_ID,
  DEFAULT_SERVICE_RATES,
  defaultProjectMaterials,
  emptyPurchaseVariants,
  hasValidModuleDimensions,
  isValidModuleDimension,
  MODULE_DIMENSION_LIMITS,
  sanitizeModuleDimension,
  sanitizeModuleDimensions,
  sanitizeProject,
} from './project'

describe('pure project model', () => {
  it('default materials are fresh per project and priced in supplier currency', () => {
    const first = defaultProjectMaterials()
    const second = defaultProjectMaterials()
    expect(first.length).toBe(6)
    expect(first).not.toBe(second)
    expect(first[0]).not.toBe(second[0])

    first[0]!.name = 'Изменён'
    expect(second[0]!.name).not.toBe('Изменён')
    expect(first.find(m => m.id === 'ldsp-16-white')?.priceCurrency).toBe('EUR')
    expect(first.find(m => m.id === 'mdf-16-paint')?.priceCurrency).toBe('BYN')
    const countertop = first.find(m => m.id === DEFAULT_COUNTERTOP_MATERIAL_ID)
    expect(countertop?.type).toBe('countertop')
    expect(countertop?.sheetSize).toEqual({ width: 3000, height: 600 })
    expect(countertop?.supplierId).toBe('egger')
  })

  it('creates an empty project with isolated defaults', () => {
    const a = createEmptyProject()
    const b = createEmptyProject()

    expect(a.id).not.toBe(b.id)
    expect(a.name).toBe('Новый проект')
    expect(a.currency).toBe('BYN')
    expect(a.exchangeRates.BYN).toBe(1)
    expect(a.modules).toEqual([])
    expect(a.hardware).toEqual([])
    expect(a.parts).toEqual([])
    expect(a.settings).toEqual({
      defaultMaterialId: '',
      countertopMaterialId: DEFAULT_COUNTERTOP_MATERIAL_ID,
      edgeBandingThickness: 0.8,
      sawKerf: 3,
      grainDirection: 'vertical',
      serviceRates: { ...DEFAULT_SERVICE_RATES },
    })
    expect(a.purchaseVariants).toEqual(emptyPurchaseVariants())

    a.materials.push({ id: 'x', name: 'X', type: 'ldsp', thickness: 16 })
    a.settings.serviceRates.cutting = 99
    expect(b.materials.some(m => m.id === 'x')).toBe(false)
    expect(b.settings.serviceRates.cutting).toBe(DEFAULT_SERVICE_RATES.cutting)
  })

  it('empty purchase variants returns independent maps', () => {
    const a = emptyPurchaseVariants()
    const b = emptyPurchaseVariants()
    a.materials.W980 = 'egger'
    expect(a.materials.W980).toBe('egger')
    expect(b.materials.W980).toBeUndefined()
  })

  it('sanitizeProject rejects malformed values', () => {
    expect(sanitizeProject(null)).toBeNull()
    expect(sanitizeProject('{}')).toBeNull()
    expect(sanitizeProject({ modules: [], materials: [] })).toBeNull()
    expect(sanitizeProject({
      modules: [],
      materials: [],
      hardware: [],
      parts: 'nope',
    })).toBeNull()
  })

  it('sanitizeProject normalizes settings, currency and variants', () => {
    const project = sanitizeProject({
      id: 'id-1',
      name: 'Кухня',
      createdAt: 10,
      updatedAt: 20,
      currency: 'XXX',
      exchangeRates: { RUB: -5 },
      cloudId: 'cloud-1',
      modules: [],
      materials: [],
      hardware: [],
      parts: [],
      settings: {
        defaultMaterialId: 'mat-1',
        countertopMaterialId: 'top-1',
        edgeBandingThickness: 'bad',
        sawKerf: 4,
        grainDirection: 'diagonal',
        serviceRates: { cutting: 'bad', boring: -1 },
      },
      purchaseVariants: {
        materials: { W980: 'egger', bad: 42 },
        hardware: null,
        services: { cutting: 'proraspil' },
      },
    })

    expect(project).not.toBeNull()
    expect(project!.id).toBe('id-1')
    expect(project!.name).toBe('Кухня')
    expect(project!.currency).toBe('BYN')
    expect(project!.exchangeRates.RUB).toBeGreaterThan(0)
    expect(project!.cloudId).toBe('cloud-1')
    expect(project!.settings.defaultMaterialId).toBe('mat-1')
    expect(project!.settings.countertopMaterialId).toBe('top-1')
    expect(project!.settings.edgeBandingThickness).toBe(0.8)
    expect(project!.settings.sawKerf).toBe(4)
    expect(project!.settings.grainDirection).toBe('vertical')
    expect(project!.settings.serviceRates).toEqual(DEFAULT_SERVICE_RATES)
    expect(project!.purchaseVariants).toEqual({
      materials: { W980: 'egger' },
      hardware: {},
      services: { cutting: 'proraspil' },
    })
  })

  it('sanitizeProject drops an empty cloudId', () => {
    const project = sanitizeProject({
      modules: [],
      materials: [],
      hardware: [],
      parts: [],
      cloudId: '',
    })
    expect(project).not.toBeNull()
    expect(project!.cloudId).toBeUndefined()
  })

  it('sanitizeProject defaults countertopMaterialId for legacy projects', () => {
    const project = sanitizeProject({
      modules: [],
      materials: [],
      hardware: [],
      parts: [],
      settings: { countertopMaterialId: 42 },
    })
    expect(project).not.toBeNull()
    expect(project!.settings.countertopMaterialId).toBe('')
  })

  it('sanitizeProject перенумеровывает модули и детали 1..N при импорте', () => {
    const project = sanitizeProject({
      modules: [
        { id: 'a', number: 7, type: 'cabinet', name: 'A', position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, dimensions: { width: 1, height: 1, depth: 1 }, parameters: {}, children: [] },
        { id: 'b', number: 99, type: 'cabinet', name: 'B', position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, dimensions: { width: 1, height: 1, depth: 1 }, parameters: {}, children: [] },
      ],
      materials: [],
      hardware: [],
      parts: [
        { id: 'p1', name: 'Боковина', width: 1, height: 1, depth: 1, materialId: 'm', quantity: 1, edgeBanding: { top: false, right: false, bottom: false, left: false }, grainDirection: 'vertical' },
        { id: 'p2', number: 42, moduleId: 'old', name: 'Дверь 1', width: 1, height: 1, depth: 1, materialId: 'm', quantity: 1, edgeBanding: { top: false, right: false, bottom: false, left: false }, grainDirection: 'vertical' },
      ],
    })
    expect(project).not.toBeNull()
    expect(project!.modules.map(m => m.number)).toEqual([1, 2])
    expect(project!.parts.map(p => p.number)).toEqual([1, 2])
    // Legacy-деталь без moduleId получает пустую привязку
    expect(project!.parts[0]!.moduleId).toBe('')
    expect(project!.parts[1]!.moduleId).toBe('old')
  })
})

describe('countPartPieces', () => {
  it('sums quantities across part positions (штуки, не позиции)', () => {
    expect(countPartPieces([])).toBe(0)
    expect(countPartPieces([{ quantity: 2 }, { quantity: 1 }, { quantity: 4 }])).toBe(7)
    // Защита от битых значений в legacy-деталях.
    expect(countPartPieces([{ quantity: Number.NaN }, { quantity: -3 }, { quantity: 2 }])).toBe(2)
  })
})

describe('module dimension limits', () => {
  it('limits are integers 10…6000 mm', () => {
    expect(MODULE_DIMENSION_LIMITS).toEqual({ min: 10, max: 6000 })
    expect(isValidModuleDimension(10)).toBe(true)
    expect(isValidModuleDimension(6000)).toBe(true)
    expect(isValidModuleDimension(9)).toBe(false)
    expect(isValidModuleDimension(6001)).toBe(false)
    expect(isValidModuleDimension(12.5)).toBe(false)
    expect(isValidModuleDimension(Number.NaN)).toBe(false)
  })

  it('sanitizeModuleDimension rounds and clamps', () => {
    expect(sanitizeModuleDimension(0)).toBe(10)
    expect(sanitizeModuleDimension(-100)).toBe(10)
    expect(sanitizeModuleDimension(99999)).toBe(6000)
    expect(sanitizeModuleDimension(595.6)).toBe(596)
    expect(sanitizeModuleDimension(Number.NaN)).toBe(10)
  })

  it('sanitizeModuleDimensions fills missing axes with fallback and clamps', () => {
    expect(sanitizeModuleDimensions({ width: 5, height: 9000, depth: 600.4 })).toEqual({
      width: 10,
      height: 6000,
      depth: 600,
    })
    expect(sanitizeModuleDimensions({})).toEqual({ width: 600, height: 800, depth: 600 })
    expect(hasValidModuleDimensions({ width: 10, height: 6000, depth: 500 })).toBe(true)
    expect(hasValidModuleDimensions({ width: 10, height: 6000, depth: 0 })).toBe(false)
  })

  it('sanitizeProject clamps module dimensions of imported projects', () => {
    const project = sanitizeProject({
      modules: [
        {
          id: 'a',
          number: 1,
          type: 'cabinet',
          name: 'A',
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          dimensions: { width: 0, height: 99999, depth: 599.6 },
          parameters: {},
          children: [],
        },
      ],
      materials: [],
      hardware: [],
      parts: [],
    })
    expect(project).not.toBeNull()
    expect(project!.modules[0]!.dimensions).toEqual({ width: 10, height: 6000, depth: 600 })
  })
})
