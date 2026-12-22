import type { KbAppliance, KbMaterial } from '@/engine/cloud/kbApi'
import { describe, expect, it } from 'vitest'
import { toEngineAppliance, toEngineMaterial } from './kb'

describe('маппинг базы знаний в движок', () => {
  it('переносит цену материала из прайс-листа', () => {
    const row: KbMaterial = {
      id: 'm1',
      section: 'ldsp',
      name: 'ЛДСП',
      type: 'ldsp',
      thickness_mm: 16,
      color: '#fff',
      price_per_sheet: 68,
      currency: 'EUR',
      sheet_width_mm: 2800,
      sheet_height_mm: 2070,
      vendor: 'EGGER',
      supplier_id: 'egger',
      decor_code: 'W980',
      sort_order: 0,
    }
    expect(toEngineMaterial(row)).toMatchObject({
      pricePerSheet: 68,
      priceCurrency: 'EUR',
      supplierId: 'egger',
      decorCode: 'W980',
    })
  })

  it('сохраняет валюту предложений техники и подставляет BYN при отсутствии', () => {
    const row: KbAppliance = {
      id: 'a1',
      category: 'fridge',
      brand: 'ATLANT',
      model: 'X1',
      name: 'Холодильник',
      width_mm: 600,
      height_mm: 1700,
      depth_mm: 600,
      finish: 'white',
      energy_class: null,
      power_w: null,
      features: [],
      elevation_mm: 0,
      offers: [
        { storeId: '5element', storeName: '5element.by', url: '', price: 100, currency: 'EUR' },
        { storeId: '21vek', storeName: '21vek.by', url: '' },
      ],
      sort_order: 0,
    }
    const model = toEngineAppliance(row)
    expect(model.offers[0]).toMatchObject({ currency: 'EUR', price: 100 })
    expect(model.offers[1]).toMatchObject({ currency: 'BYN', price: 0 })
  })
})
