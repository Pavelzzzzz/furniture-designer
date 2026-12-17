import { describe, expect, it } from 'vitest'
import { CURRENCIES } from '@/engine/pricing/currency'
import { getSupplier } from '@/engine/pricing/suppliers'
import {
  catalogBySection,
  MATERIAL_CATALOG,
  MATERIAL_SECTIONS,
} from './catalog'

const CURRENCY_CODES = CURRENCIES.map(c => c.code)

describe('material catalog', () => {
  it('covers every SPEC 3.5 section', () => {
    const sections = new Set(MATERIAL_CATALOG.map(e => e.section))
    for (const s of MATERIAL_SECTIONS) expect(sections.has(s.id)).toBe(true)
  })

  it('has unique ids', () => {
    const ids = MATERIAL_CATALOG.map(e => e.material.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('prices carry a valid currency', () => {
    for (const { material } of MATERIAL_CATALOG) {
      expect(material.pricePerSheet).toBeGreaterThan(0)
      expect(CURRENCY_CODES).toContain(material.priceCurrency)
    }
  })

  it('supplier references resolve to material suppliers', () => {
    for (const { material } of MATERIAL_CATALOG) {
      if (!material.supplierId)
        continue
      const s = getSupplier(material.supplierId)
      expect(s, `unknown supplier ${material.supplierId}`).toBeDefined()
      expect(s!.kind).toBe('material')
      // Price currency must match the supplier's quoting currency.
      expect(material.priceCurrency).toBe(s!.currency)
    }
  })

  it('lDSP entries follow SPEC thicknesses (10/16/18/22/25)', () => {
    const allowed = new Set([10, 16, 18, 22, 25])
    for (const { material } of catalogBySection('ldsp').map(m => ({
      material: m,
    })))
      expect(allowed.has(material.thickness)).toBe(true)
  })

  it('catalogBySection filters by section', () => {
    expect(catalogBySection('edge').length).toBeGreaterThan(0)
    expect(catalogBySection('edge').every(m => m.type === 'edge')).toBe(true)
    expect(
      catalogBySection('countertop').every(m => m.type === 'countertop'),
    ).toBe(true)
  })

  it('sheet materials default to the standard 2800×2070 sheet', () => {
    const sheet = catalogBySection('ldsp').find(
      m => m.id === 'cat-egger-w980-16',
    )
    expect(sheet?.sheetSize).toEqual({ width: 2800, height: 2070 })
  })
})
