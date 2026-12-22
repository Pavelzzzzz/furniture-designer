import type { Material } from '@/engine/model/project'
import type { PriceBookDto } from '@/engine/pricing/quote'
import { describe, expect, it } from 'vitest'
import {
  countertopSlabSizes,
  FALLBACK_COUNTERTOP_SLAB,
  materialIdentity,
  materialMatchesPrice,
  resolveBaseMaterial,
  resolveCountertopMaterial,
  supplierOptionsForMaterial,
  supplierPriceFor,
} from './countertop'

function material(overrides: Partial<Material> = {}): Material {
  return {
    id: 'mat',
    name: 'Материал',
    type: 'ldsp',
    thickness: 16,
    ...overrides,
  }
}

const priceBook: PriceBookDto = {
  suppliers: [
    { id: 'egger', name: 'EGGER', kind: 'material', currency: 'EUR' },
    { id: 'lamarty', name: 'Lamarty', kind: 'material', currency: 'BYN' },
    { id: 'caesarstone', name: 'Caesarstone', kind: 'material', currency: 'BYN' },
  ],
  material_prices: [
    {
      id: 1,
      supplier_id: 'egger',
      article: 'TOP-PF-WHITE-38',
      name: 'Столешница постформинг 38мм белая',
      thickness_mm: 38,
      price: 70,
      currency: 'EUR',
      unit: 'sheet',
    },
    {
      id: 2,
      supplier_id: 'lamarty',
      article: 'TOP-PF-WHITE-38',
      name: 'Столешница постформинг 38мм белая',
      thickness_mm: 38,
      price: 235,
      currency: 'BYN',
      unit: 'sheet',
    },
    {
      id: 3,
      supplier_id: 'lamarty',
      article: 'TOP-PF-WHITE-38',
      name: 'Столешница постформинг 38мм белая',
      thickness_mm: 20,
      price: 100,
      currency: 'BYN',
      unit: 'sheet',
    },
    {
      id: 4,
      supplier_id: 'caesarstone',
      article: 'TOP-QZ-GREY-20',
      name: 'Столешница кварц 20мм серая',
      thickness_mm: 20,
      price: 740,
      currency: 'BYN',
      unit: 'sheet',
    },
  ],
  hardware_prices: [],
  service_rates: [],
}

describe('resolveCountertopMaterial', () => {
  const materials = [
    material({ id: 'base', type: 'ldsp' }),
    material({ id: 'top-1', type: 'countertop' }),
    material({ id: 'top-2', type: 'countertop' }),
  ]

  it('returns the selected countertop', () => {
    expect(resolveCountertopMaterial(materials, 'top-2')?.id).toBe('top-2')
  })

  it('falls back to the first countertop for a missing or wrong-type id', () => {
    expect(resolveCountertopMaterial(materials, 'base')?.id).toBe('top-1')
    expect(resolveCountertopMaterial(materials, 'missing')?.id).toBe('top-1')
    expect(resolveCountertopMaterial(materials, '')).toBe(materials[1])
  })

  it('returns undefined when there are no countertops', () => {
    expect(resolveCountertopMaterial([material()], 'top-1')).toBeUndefined()
  })
})

describe('resolveBaseMaterial', () => {
  const materials = [
    material({ id: 'edge', type: 'edge' }),
    material({ id: 'top', type: 'countertop' }),
    material({ id: 'base-1', type: 'ldsp' }),
    material({ id: 'base-2', type: 'mdf' }),
  ]

  it('returns the selected base material', () => {
    expect(resolveBaseMaterial(materials, 'base-2')?.id).toBe('base-2')
  })

  it('never returns a countertop or edge material as the base', () => {
    expect(resolveBaseMaterial(materials, 'top')?.id).toBe('base-1')
    expect(resolveBaseMaterial(materials, 'edge')?.id).toBe('base-1')
    expect(resolveBaseMaterial(materials, 'missing')?.id).toBe('base-1')
  })
})

describe('countertopSlabSizes', () => {
  it('deduplicates and sorts slab sizes from catalog and project materials', () => {
    const materials = [
      material({ id: 'top-b', type: 'countertop', sheetSize: { width: 3200, height: 600 } }),
      material({ id: 'top-a', type: 'countertop', sheetSize: { width: 3000, height: 600 } }),
      material({ id: 'top-dup', type: 'countertop', sheetSize: { width: 3000, height: 600 } }),
      material({ id: 'ldsp', type: 'ldsp', sheetSize: { width: 2800, height: 2070 } }),
    ]
    expect(countertopSlabSizes(materials)).toEqual([
      { width: 3000, height: 600 },
      { width: 3200, height: 600 },
    ])
  })

  it('includes a custom selected size and ignores invalid sizes', () => {
    const selected = material({
      id: 'top',
      type: 'countertop',
      sheetSize: { width: 4100, height: 650 },
    })
    expect(countertopSlabSizes([
      material({ id: 'bad', type: 'countertop', sheetSize: { width: 0, height: 600 } }),
      selected,
    ], selected)).toEqual([{ width: 4100, height: 650 }])
  })

  it('exposes the documented fallback slab', () => {
    expect(FALLBACK_COUNTERTOP_SLAB).toEqual({ width: 3000, height: 600 })
  })
})

describe('material identity and price matching', () => {
  it('prefers decorCode over name and normalizes case', () => {
    expect(materialIdentity(material({ name: 'Name', decorCode: ' W980 ' }))).toBe('w980')
    expect(materialIdentity(material({ name: ' Name ' }))).toBe('name')
  })

  it('matches by article and thickness when decorCode is present', () => {
    const m = material({ decorCode: 'top-pf-white-38', thickness: 38 })
    expect(materialMatchesPrice(m, priceBook.material_prices[0]!)).toBe(true)
    expect(materialMatchesPrice(m, priceBook.material_prices[2]!)).toBe(false)
    expect(materialMatchesPrice(m, priceBook.material_prices[3]!)).toBe(false)
  })

  it('matches by exact name when decorCode is absent', () => {
    const m = material({ name: 'Столешница постформинг 38мм белая', thickness: 38 })
    expect(materialMatchesPrice(m, priceBook.material_prices[0]!)).toBe(true)
    expect(materialMatchesPrice({ ...m, name: 'Другое' }, priceBook.material_prices[0]!)).toBe(false)
  })
})

describe('supplierOptionsForMaterial', () => {
  const selected = material({
    id: 'cat-top-postform-white-38',
    name: 'Столешница постформинг 38мм белая',
    type: 'countertop',
    thickness: 38,
    decorCode: 'TOP-PF-WHITE-38',
    vendor: 'Egger',
    supplierId: 'egger',
  })

  it('combines price-book suppliers with catalog vendor without duplicates', () => {
    const options = supplierOptionsForMaterial(selected, priceBook, [selected])
    expect(options.map(o => ({ id: o.id, name: o.name, fromPriceBook: o.fromPriceBook }))).toEqual([
      { id: 'egger', name: 'EGGER', fromPriceBook: true },
      { id: 'lamarty', name: 'Lamarty', fromPriceBook: true },
    ])
    expect(options[0]!.currency).toBe('EUR')
    expect(options[1]!.currency).toBe('BYN')
  })

  it('adds a catalog vendor and a vendor fallback when price book is empty', () => {
    const catalog = [
      selected,
      material({
        id: 'cat-top-quartz',
        name: 'Кварц',
        type: 'countertop',
        thickness: 20,
        decorCode: 'QZ',
        vendor: 'Caesarstone',
        supplierId: 'caesarstone',
      }),
    ]
    const projectMaterial = material({
      id: 'custom-top',
      name: 'Кварц',
      type: 'countertop',
      thickness: 20,
      decorCode: 'QZ',
      vendor: 'Местный поставщик',
    })
    const options = supplierOptionsForMaterial(projectMaterial, null, catalog)
    expect(new Set(options.map(o => o.id))).toEqual(
      new Set(['caesarstone', 'vendor:Местный поставщик']),
    )
    expect(options.every(o => !o.fromPriceBook)).toBe(true)
  })

  it('deduplicates a vendor fallback that has the same name as a price-book supplier', () => {
    const noSupplierId = material({
      id: 'top-no-id',
      name: selected.name,
      type: 'countertop',
      thickness: 38,
      decorCode: selected.decorCode,
      vendor: 'Egger',
    })
    const options = supplierOptionsForMaterial(noSupplierId, priceBook, [])
    expect(options.map(o => o.id)).toEqual(['egger', 'lamarty'])
  })

  it('supplierPriceFor returns the matching price row for the chosen supplier', () => {
    const price = supplierPriceFor(selected, 'lamarty', priceBook)
    expect(price?.id).toBe(2)
    expect(supplierPriceFor(selected, 'caesarstone', priceBook)).toBeUndefined()
    expect(supplierPriceFor(selected, 'lamarty', null)).toBeUndefined()
  })
})
