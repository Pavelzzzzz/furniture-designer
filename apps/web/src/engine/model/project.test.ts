import { describe, expect, it } from 'vitest'
import {
  createEmptyProject,
  DEFAULT_SERVICE_RATES,
  defaultProjectMaterials,
  emptyPurchaseVariants,
  sanitizeProject,
} from './project'

describe('pure project model', () => {
  it('default materials are fresh per project and priced in supplier currency', () => {
    const first = defaultProjectMaterials()
    const second = defaultProjectMaterials()
    expect(first.length).toBe(5)
    expect(first).not.toBe(second)
    expect(first[0]).not.toBe(second[0])

    first[0]!.name = 'Изменён'
    expect(second[0]!.name).not.toBe('Изменён')
    expect(first.find(m => m.id === 'ldsp-16-white')?.priceCurrency).toBe('EUR')
    expect(first.find(m => m.id === 'mdf-16-paint')?.priceCurrency).toBe('BYN')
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
})
