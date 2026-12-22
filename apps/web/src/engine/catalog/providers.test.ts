import type {
  KbAppliance,
  KbHardware,
  KbMaterial,
  KbModulePreset,
} from '@/engine/cloud/kbApi'
import { describe, expect, it } from 'vitest'
import { APPLIANCE_CATALOG } from '@/engine/appliances/catalog'
import { MODULE_PRESETS } from '@/engine/cabinet/presets'
import { MATERIAL_CATALOG } from '@/engine/materials/catalog'
import {
  createKbCatalogProvider,
  toEngineAppliance,
  toEngineHardware,
  toEngineMaterial,
  toEnginePreset,
} from './kbBackend'
import {
  createStaticFixturesCatalogProvider,
  STATIC_CATALOG_PROVIDER,
  staticApplianceById,
} from './staticFixtures'

function kbMaterial(overrides: Partial<KbMaterial> = {}): KbMaterial {
  return {
    id: 'wb-16-white',
    section: 'ldsp',
    name: 'ЛДСП 16 Белый',
    type: 'ldsp',
    thickness_mm: 16,
    color: '#ffffff',
    price_per_sheet: 120,
    currency: 'BYN',
    sheet_width_mm: 2800,
    sheet_height_mm: 2070,
    vendor: 'EGGER',
    supplier_id: 'egger',
    decor_code: 'W980',
    sort_order: 0,
    ...overrides,
  }
}

function kbAppliance(overrides: Partial<KbAppliance> = {}): KbAppliance {
  return {
    id: 'oven-1',
    category: 'oven',
    brand: 'Bosch',
    model: 'HBG',
    name: 'Духовой шкаф Bosch HBG',
    width_mm: 595,
    height_mm: 595,
    depth_mm: 550,
    finish: 'steel',
    energy_class: 'A+',
    power_w: 3600,
    features: ['Конвекция'],
    elevation_mm: 750,
    offers: [
      { storeId: '5element', storeName: '5element.by', url: 'https://5element.by/x', price: 1299, currency: 'BYN' },
    ],
    sort_order: 0,
    ...overrides,
  }
}

function kbHardware(overrides: Partial<KbHardware> = {}): KbHardware {
  return {
    id: 'hinge-1',
    name: 'Петля',
    category: 'hinge',
    brand: 'blum',
    article: '71T3550',
    specs: { angle: 110, softClose: true, ignored: null, nested: { a: 1 } },
    price: 4.2,
    currency: 'EUR',
    compatible_with: ['door_swing'],
    sort_order: 0,
    ...overrides,
  }
}

function kbPreset(overrides: Partial<KbModulePreset> = {}): KbModulePreset {
  return {
    type: 'base_cabinet',
    label: 'Напольный',
    icon: '🗄️',
    width_mm: 800,
    height_mm: 850,
    depth_mm: 600,
    elevation_mm: 0,
    parameters: { thickness: 16, shelfCount: 1 },
    sort_order: 0,
    ...overrides,
  }
}

describe('staticFixtures CatalogProvider', () => {
  it('exposes engine static material/appliance/preset fixtures', () => {
    const provider = createStaticFixturesCatalogProvider()
    expect(provider.materials().map(m => m.id)).toEqual(
      MATERIAL_CATALOG.map(entry => entry.material.id),
    )
    expect(provider.appliances().map(a => a.id)).toEqual(
      APPLIANCE_CATALOG.map(a => a.id),
    )
    expect(provider.presets().map(p => p.type)).toEqual(
      MODULE_PRESETS.map(p => p.type),
    )
    expect(STATIC_CATALOG_PROVIDER.hardware()).toEqual([])
    expect(staticApplianceById('samsung-rb34t602eww')?.category).toBe('fridge')
    expect(staticApplianceById('missing')).toBeUndefined()
  })

  it('filters materials by section and looks up presets by type', () => {
    const provider = createStaticFixturesCatalogProvider()
    const edges = provider.materialsBySection('edge')
    expect(edges.length).toBeGreaterThan(0)
    expect(edges.every(m => m.type === 'edge')).toBe(true)
    expect(provider.presetFor('base_cabinet')?.type).toBe('base_cabinet')
    expect(provider.presetFor('unknown-type')).toBeUndefined()
  })

  it('accepts injected hardware fixtures', () => {
    const fixture = {
      id: 'h1',
      name: 'Петля',
      category: 'hinge' as const,
      brand: 'blum' as const,
      article: 'A1',
      specs: {},
      compatibleWith: ['door_swing'],
    }
    const provider = createStaticFixturesCatalogProvider([fixture])
    expect(provider.hardware()).toEqual([fixture])
  })
})

describe('kbBackend CatalogProvider', () => {
  it('maps nullable kb material fields into engine Material', () => {
    expect(toEngineMaterial(kbMaterial())).toEqual({
      id: 'wb-16-white',
      name: 'ЛДСП 16 Белый',
      type: 'ldsp',
      thickness: 16,
      color: '#ffffff',
      pricePerSheet: 120,
      priceCurrency: 'BYN',
      sheetSize: { width: 2800, height: 2070 },
      vendor: 'EGGER',
      supplierId: 'egger',
      decorCode: 'W980',
    })

    expect(toEngineMaterial(kbMaterial({
      id: 'no-price',
      color: null,
      price_per_sheet: null,
      currency: null,
      sheet_width_mm: null,
      sheet_height_mm: null,
      vendor: null,
      supplier_id: null,
      decor_code: null,
    }))).toEqual({
      id: 'no-price',
      name: 'ЛДСП 16 Белый',
      type: 'ldsp',
      thickness: 16,
    })
  })

  it('maps appliance offers and optional fields', () => {
    const model = toEngineAppliance(kbAppliance())
    expect(model.dimensions).toEqual({ width: 595, height: 595, depth: 550 })
    expect(model.energyClass).toBe('A+')
    expect(model.powerW).toBe(3600)
    expect(model.offers).toEqual([{
      storeId: '5element',
      storeName: '5element.by',
      url: 'https://5element.by/x',
      price: 1299,
      currency: 'BYN',
    }])

    const minimal = toEngineAppliance(kbAppliance({
      offers: [{ price: 10, currency: 'BYN' }],
      energy_class: null,
      power_w: null,
    }))
    expect(minimal.energyClass).toBeUndefined()
    expect(minimal.powerW).toBeUndefined()
    expect(minimal.offers[0]).toEqual({
      storeId: '',
      storeName: '',
      url: '',
      price: 10,
      currency: 'BYN',
    })
  })

  it('maps hardware specs keeping only primitives', () => {
    const hw = toEngineHardware(kbHardware())
    expect(hw.specs).toEqual({ angle: 110, softClose: true })
    expect(hw.price).toBe(4.2)
    expect(hw.priceCurrency).toBe('EUR')
    expect(hw.compatibleWith).toEqual(['door_swing'])

    const minimal = toEngineHardware(kbHardware({ price: null, currency: null }))
    expect(minimal.price).toBeUndefined()
    expect(minimal.priceCurrency).toBeUndefined()
  })

  it('maps presets', () => {
    const preset = toEnginePreset(kbPreset())
    expect(preset).toEqual({
      type: 'base_cabinet',
      label: 'Напольный',
      icon: '🗄️',
      dimensions: { width: 800, height: 850, depth: 600 },
      elevation: 0,
      parameters: { thickness: 16, shelfCount: 1 },
    })
  })

  it('sorts rows by sort_order and id, filters sections, and resolves lookups', () => {
    const provider = createKbCatalogProvider({
      materials: () => [
        kbMaterial({ id: 'b', sort_order: 1, section: 'ldsp' }),
        kbMaterial({ id: 'a', sort_order: 1, section: 'edge', type: 'edge' }),
        kbMaterial({ id: 'c', sort_order: 0, section: 'ldsp' }),
      ],
      appliances: () => [
        kbAppliance({ id: 'z', sort_order: 2 }),
        kbAppliance({ id: 'a', sort_order: 1 }),
        kbAppliance({ id: 'b', sort_order: 1 }),
      ],
      hardware: () => [
        kbHardware({ id: 'z', sort_order: 2 }),
        kbHardware({ id: 'a', sort_order: 1 }),
      ],
      presets: () => [
        kbPreset({ type: 'second', sort_order: 2 }),
        kbPreset({ type: 'first', sort_order: 1 }),
      ],
    })

    expect(provider.materials().map(m => m.id)).toEqual(['c', 'a', 'b'])
    expect(provider.materialsBySection('ldsp').map(m => m.id)).toEqual(['c', 'b'])
    expect(provider.appliances().map(a => a.id)).toEqual(['a', 'b', 'z'])
    expect(provider.applianceById('b')?.id).toBe('b')
    expect(provider.applianceById('missing')).toBeUndefined()
    expect(provider.hardware().map(h => h.id)).toEqual(['a', 'z'])
    expect(provider.presets().map(p => p.type)).toEqual(['first', 'second'])
    expect(provider.presetFor('second')?.label).toBe('Напольный')
    expect(provider.presetFor('missing')).toBeUndefined()
  })

  it('has no local fallback when kb source is empty', () => {
    const provider = createKbCatalogProvider({
      materials: () => [],
      appliances: () => [],
      hardware: () => [],
      presets: () => [],
    })
    expect(provider.materials()).toEqual([])
    expect(provider.materialsBySection('ldsp')).toEqual([])
    expect(provider.appliances()).toEqual([])
    expect(provider.applianceById('samsung-rb34t602eww')).toBeUndefined()
    expect(provider.hardware()).toEqual([])
    expect(provider.presets()).toEqual([])
    expect(provider.presetFor('base_cabinet')).toBeUndefined()
  })
})
