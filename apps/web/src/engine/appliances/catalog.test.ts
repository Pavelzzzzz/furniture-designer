import { describe, expect, it } from 'vitest'
import {
  APPLIANCE_CATALOG,
  APPLIANCE_CATEGORIES,
  APPLIANCE_CATEGORY_PREFIX,
  APPLIANCE_ELEVATION,
  applianceBestOffer,
  applianceById,
  applianceCategoryKey,
  applianceCategoryMeta,
  applianceIdFromCategory,
  applianceLabelFromCategory,
  appliancePrice,
  appliancesByCategory,
} from './catalog'

describe('appliance catalog data', () => {
  it('contains real models for every category with at least 3 models', () => {
    for (const cat of APPLIANCE_CATEGORIES) {
      const models = appliancesByCategory(cat.id)
      expect(models.length, cat.id).toBeGreaterThanOrEqual(3)
      for (const m of models)
        expect(m.category).toBe(cat.id)
    }
    expect(appliancesByCategory('all')).toHaveLength(APPLIANCE_CATALOG.length)
  })

  it('has unique ids, names and valid offers in BYN', () => {
    const ids = new Set(APPLIANCE_CATALOG.map(m => m.id))
    expect(ids.size).toBe(APPLIANCE_CATALOG.length)
    for (const m of APPLIANCE_CATALOG) {
      expect(m.id.trim().length).toBeGreaterThan(0)
      expect(m.brand.trim().length).toBeGreaterThan(0)
      expect(m.model.trim().length).toBeGreaterThan(0)
      expect(m.name.trim().length).toBeGreaterThan(0)
      expect(['white', 'steel', 'black']).toContain(m.finish)
      expect(m.features.length).toBeGreaterThan(0)
      expect(m.offers.length).toBeGreaterThanOrEqual(2)
      const stores = new Set(m.offers.map(o => o.storeId))
      expect(stores.size).toBe(m.offers.length)
      for (const o of m.offers) {
        expect(o.currency).toBe('BYN')
        expect(o.price).toBeGreaterThan(0)
        expect(o.storeName.trim().length).toBeGreaterThan(0)
        expect(o.url).toMatch(/^https:\/\//)
      }
    }
  })

  it('uses realistic dimensions for each appliance category', () => {
    for (const m of APPLIANCE_CATALOG) {
      expect(m.dimensions.width).toBeGreaterThan(300)
      expect(m.dimensions.height).toBeGreaterThan(20)
      expect(m.dimensions.depth).toBeGreaterThan(300)
      switch (m.category) {
        case 'fridge':
          expect(m.dimensions.height).toBeGreaterThanOrEqual(1400)
          expect(m.dimensions.width).toBeLessThanOrEqual(1000)
          break
        case 'oven':
          expect(m.dimensions.width).toBeGreaterThanOrEqual(560)
          expect(m.dimensions.width).toBeLessThanOrEqual(610)
          expect(m.dimensions.height).toBeGreaterThanOrEqual(560)
          expect(m.dimensions.height).toBeLessThanOrEqual(620)
          break
        case 'hob':
          expect(m.dimensions.height).toBeLessThanOrEqual(100)
          expect(m.dimensions.width).toBeGreaterThanOrEqual(500)
          break
        case 'microwave':
          expect(m.dimensions.width).toBeGreaterThanOrEqual(400)
          expect(m.dimensions.width).toBeLessThanOrEqual(650)
          expect(m.dimensions.depth).toBeLessThanOrEqual(450)
          break
        case 'sink':
          // Чаша мойки: широкая, неглубокая (высота габарита — глубина чаши).
          expect(m.dimensions.width).toBeGreaterThanOrEqual(500)
          expect(m.dimensions.height).toBeLessThanOrEqual(300)
          break
      }
    }
  })

  it('gives every category a default elevation', () => {
    for (const cat of APPLIANCE_CATEGORIES)
      expect(APPLIANCE_ELEVATION[cat.id]).toBeGreaterThanOrEqual(0)
    expect(APPLIANCE_ELEVATION.fridge).toBe(0)
    expect(APPLIANCE_ELEVATION.hob).toBeGreaterThanOrEqual(850)
  })
})

describe('appliance helpers', () => {
  it('finds a model by id and category meta', () => {
    const first = APPLIANCE_CATALOG[0]!
    expect(applianceById(first.id)).toBe(first)
    expect(applianceById('missing')).toBeUndefined()
    expect(applianceCategoryMeta('oven').singular).toBe('Духовой шкаф')
    expect(applianceCategoryMeta('unknown').id).toBe('fridge')
  })

  it('picks the cheapest store offer as best', () => {
    for (const m of APPLIANCE_CATALOG) {
      const best = applianceBestOffer(m)
      expect(best?.price).toBe(Math.min(...m.offers.map(o => o.price)))
      expect(appliancePrice(m)).toBe(best?.price)
    }
    const samsung = applianceById('samsung-ms23k3513ak')!
    expect(applianceBestOffer(samsung)?.storeId).toBe('21vek')
  })

  it('handles models without offers', () => {
    const bare = {
      ...APPLIANCE_CATALOG[0]!,
      id: 'no-offers-test',
      offers: [],
    }
    expect(applianceBestOffer(bare)).toBeUndefined()
    expect(appliancePrice(bare)).toBe(0)
  })

  it('round-trips appliance quote categories', () => {
    const key = applianceCategoryKey('bosch-hbf014br0m')
    expect(key).toBe(`${APPLIANCE_CATEGORY_PREFIX}bosch-hbf014br0m`)
    expect(applianceIdFromCategory(key)).toBe('bosch-hbf014br0m')
    expect(applianceLabelFromCategory(key)).toContain('Bosch')
    expect(applianceIdFromCategory('hinge')).toBeNull()
    expect(applianceIdFromCategory(`${APPLIANCE_CATEGORY_PREFIX}  `)).toBeNull()
    expect(applianceLabelFromCategory('hinge')).toBeUndefined()
    expect(applianceLabelFromCategory('appliance:missing')).toBeUndefined()
  })
})
