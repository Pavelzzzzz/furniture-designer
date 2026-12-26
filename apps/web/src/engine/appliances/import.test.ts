import { describe, expect, it } from 'vitest'
import { applianceById } from './catalog'
import {
  defaultDimensions,
  detectStoreId,
  dimensionsFromHtmlTable,
  extractJsonLdBlocks,
  findProductGroupNode,
  findProductNode,
  ImportError,
  inferCategory,
  inferFinish,
  metaFallback,
  parseDimensionValue,
  parseImportedAppliance,
  parseJsonLdBlocks,
  parsePriceValue,
  pickVariantForUrl,
  slugFromUrl,
} from './import'

// === Фикстуры: реальная структура страниц магазинов (проверено вручную) ===

/** 5element.by: один ld+json Product, brand — объект, цена — строка. */
const FIVEELEMENT_HTML = `<!DOCTYPE html><html><head>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "Холодильник Atlant ХМ 4624-101",
  "brand": { "@type": "Brand", "name": "Atlant" },
  "sku": "483961",
  "description": "Двухкамерный холодильник, No Frost",
  "additionalProperty": [
    { "name": "Ширина", "value": "59.5 см" },
    { "name": "Высота", "value": "185 см" },
    { "name": "Глубина", "value": "60 см" },
    { "name": "Класс энергопотребления", "value": "A+" },
    { "name": "Максимальная мощность", "value": "200 Вт" }
  ],
  "offers": {
    "@type": "Offer",
    "price": "1299.00",
    "priceCurrency": "BYN",
    "availability": "https://schema.org/InStock",
    "url": "https://5element.by/products/483961-holodilnik-atlant-hm-4624-101"
  }
}
</script>
</head><body><table>
<tr><td>Ширина</td><td>59.5 см</td></tr>
<tr><td>Высота</td><td>185 см</td></tr>
<tr><td>Глубина</td><td>60 см</td></tr>
</table></body></html>`

/** 21vek.by: ld+json массив [BreadcrumbList, Product], brand — строка. */
const TWELVEVEK_HTML = `<!DOCTYPE html><html><head>
<script type="application/ld+json">
[
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Главная" },
      { "@type": "ListItem", "position": 2, "name": "Холодильники" }
    ]
  },
  {
    "@context": "https://schema.org",
    "@type": "Product",
    "name": "Холодильник ATLANT 282280",
    "brand": "ATLANT",
    "model": "ХМ 4624-101",
    "sku": "282280",
    "description": "Двухкамерный холодильник",
    "offers": { "@type": "Offer", "price": 1449, "priceCurrency": "BYN" }
  }
]
</script>
<meta property="og:title" content="Холодильник ATLANT 282280 — 21vek.by">
<meta property="og:description" content="Купить холодильник ATLANT">
</head><body></body></html>`

const FIVEELEMENT_URL = 'https://5element.by/products/483961-holodilnik-atlant-hm-4624-101'
const TWELVEVEK_URL = 'https://www.21vek.by/refrigerators/atlant_282280.html'

/**
 * 5element.by: реальный layout — ProductGroup (без цены/габаритов/sku)
 * с единственным вариантом в `hasVariant`, который может быть ДРУГОЙ
 * моделью, чем в URL. Габариты варианта неполные (только Высота),
 * полные — в HTML-таблице характеристик.
 */
const FIVEELEMENT_GROUP_HTML = `<!DOCTYPE html><html><head>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "ProductGroup",
  "name": "Холодильник ATLANT ХМ-4624-101",
  "brand": { "@type": "Brand", "name": "Atlant" },
  "productGroupID": "b7c64b69-6d3c-11ec-bb91-005056012465",
  "hasVariant": [
    {
      "@type": "Product",
      "name": "Холодильник ATLANT ХМ-4624-181",
      "brand": { "@type": "Brand", "name": "Atlant" },
      "additionalProperty": [{ "name": "Высота", "value": "196.8 см" }],
      "offers": { "@type": "Offer", "price": "1578.00", "priceCurrency": "BYN" }
    }
  ]
}
</script>
</head><body><table>
<tr><td>Ширина</td><td>59.5 см</td></tr>
<tr><td>Высота</td><td>196.8 см</td></tr>
<tr><td>Глубина</td><td>62.9 см</td></tr>
</table></body></html>`

describe('detectStoreId', () => {
  it('maps whitelisted hosts to store ids', () => {
    expect(detectStoreId(FIVEELEMENT_URL)).toBe('5element')
    expect(detectStoreId('https://www.5element.by/products/1')).toBe('5element')
    expect(detectStoreId(TWELVEVEK_URL)).toBe('21vek')
    expect(detectStoreId('https://21vek.by/x.html')).toBe('21vek')
  })

  it('rejects unknown hosts and malformed urls', () => {
    expect(detectStoreId('https://evil.example.com/products/1')).toBeNull()
    expect(detectStoreId('not a url')).toBeNull()
  })
})

describe('extractJsonLdBlocks / parseJsonLdBlocks', () => {
  it('extracts all ld+json blocks', () => {
    const html = '<script type="application/ld+json">{"a":1}</script>'
      + '<script type="application/ld+json">[1,2]</script>'
      + '<script type="text/javascript">var x = 1</script>'
    expect(extractJsonLdBlocks(html)).toHaveLength(2)
  })

  it('skips broken json blocks', () => {
    expect(parseJsonLdBlocks(['{"a":1}', '{oops', '[1,2]'])).toEqual([
      { a: 1 },
      [1, 2],
    ])
  })
})

describe('findProductNode', () => {
  it('finds Product in a top-level array (@graph / 21vek layout)', () => {
    const nodes = parseJsonLdBlocks(['[{"@type":"BreadcrumbList"},{"@type":"Product","name":"X"}]'])
    const product = findProductNode(nodes)
    expect(product?.name).toBe('X')
  })

  it('finds Product nested via mainEntity / @graph', () => {
    const nodes = parseJsonLdBlocks([
      '{"@type":"ItemList","mainEntity":{"@type":"Product","name":"Deep"}}',
    ])
    expect(findProductNode(nodes)?.name).toBe('Deep')
  })

  it('returns undefined when there is no Product', () => {
    const nodes = parseJsonLdBlocks(['{"@type":"BreadcrumbList"}', 'null', '42'])
    expect(findProductNode(nodes)).toBeUndefined()
  })
})

describe('parsePriceValue', () => {
  it('parses strings and numbers to a positive price', () => {
    expect(parsePriceValue('1299.00')).toBe(1299)
    expect(parsePriceValue('1 299,00')).toBe(1299)
    expect(parsePriceValue(1449)).toBe(1449)
  })

  it('returns 0 for missing, zero or negative values', () => {
    expect(parsePriceValue(undefined)).toBe(0)
    expect(parsePriceValue('0.00')).toBe(0)
    expect(parsePriceValue(-5)).toBe(0)
    expect(parsePriceValue(null)).toBe(0)
  })
})

describe('parseDimensionValue', () => {
  it('converts cm strings to mm', () => {
    expect(parseDimensionValue('59.5 см')).toBe(595)
    expect(parseDimensionValue('59.5 cm')).toBe(595)
  })

  it('keeps mm strings as-is', () => {
    expect(parseDimensionValue('595 мм')).toBe(595)
  })

  it('treats bare numbers as centimeters', () => {
    expect(parseDimensionValue(59.5)).toBe(595)
    expect(parseDimensionValue('85')).toBe(850)
  })

  it('returns null for junk', () => {
    expect(parseDimensionValue(null)).toBeNull()
    expect(parseDimensionValue('нет данных')).toBeNull()
    expect(parseDimensionValue('0 см')).toBeNull()
  })
})

describe('inferCategory', () => {
  it('classifies appliances by text', () => {
    expect(inferCategory('Холодильник Atlant ХМ 4624')).toBe('fridge')
    expect(inferCategory('Микроволновая печь Samsung MS23K3513AK')).toBe('microwave')
    expect(inferCategory('Духовой шкаф Bosch HBF014BR0M')).toBe('oven')
    expect(inferCategory('Варочная панель индукционная')).toBe('hob')
    expect(inferCategory('Мойка кухонная нержавеющая Franke')).toBe('sink')
  })

  it('falls back to fridge for unknown text', () => {
    expect(inferCategory('какой-то непонятный прибор')).toBe('fridge')
  })
})

describe('inferFinish', () => {
  it('detects steel and black finishes', () => {
    expect(inferFinish('нержавеющая сталь')).toBe('steel')
    expect(inferFinish('Черный корпус')).toBe('black')
    expect(inferFinish('белый холодильник')).toBe('white')
  })
})

describe('slugFromUrl', () => {
  it('takes the last path segment without extension', () => {
    expect(slugFromUrl(FIVEELEMENT_URL)).toBe('483961-holodilnik-atlant-hm-4624-101')
    expect(slugFromUrl(TWELVEVEK_URL)).toBe('atlant_282280')
    expect(slugFromUrl('not a url')).toBe('')
  })
})

describe('dimensionsFromHtmlTable', () => {
  it('reads width/height/depth rows in cm as mm', () => {
    const dims = dimensionsFromHtmlTable(FIVEELEMENT_HTML)
    expect(dims.width).toBe(595)
    expect(dims.height).toBe(1850)
    expect(dims.depth).toBe(600)
  })
})

describe('metaFallback', () => {
  it('extracts og:title / og:description', () => {
    const meta = metaFallback(TWELVEVEK_HTML)
    expect(meta.name).toContain('ATLANT')
    expect(meta.description).toContain('ATLANT')
  })

  it('returns empty strings when meta is missing', () => {
    expect(metaFallback('<html></html>')).toEqual({ name: '', description: '' })
  })
})

describe('defaultDimensions', () => {
  it('provides sane defaults per category', () => {
    expect(defaultDimensions('fridge')).toEqual({ width: 595, height: 1850, depth: 600 })
    expect(defaultDimensions('oven')).toEqual({ width: 595, height: 595, depth: 560 })
    expect(defaultDimensions('hob')).toEqual({ width: 590, height: 50, depth: 510 })
    expect(defaultDimensions('microwave')).toEqual({ width: 480, height: 270, depth: 350 })
    expect(defaultDimensions('sink')).toEqual({ width: 780, height: 200, depth: 440 })
  })
})

describe('parseImportedAppliance', () => {
  it('parses a 5element.by product page end to end', () => {
    const model = parseImportedAppliance(FIVEELEMENT_HTML, FIVEELEMENT_URL)
    expect(model.id).toBe('import:5element:483961')
    expect(model.name).toBe('Холодильник Atlant ХМ 4624-101')
    expect(model.brand).toBe('Atlant')
    expect(model.model).toBe('483961')
    expect(model.category).toBe('fridge')
    expect(model.finish).toBe('white')
    expect(model.dimensions).toEqual({ width: 595, height: 1850, depth: 600 })
    expect(model.energyClass).toBe('A+')
    expect(model.powerW).toBe(200)
    expect(model.offers).toHaveLength(1)
    expect(model.offers[0]).toMatchObject({
      storeId: '5element',
      storeName: '5element.by',
      price: 1299,
      currency: 'BYN',
    })
  })

  it('parses a 21vek.by product page and falls back to default dimensions', () => {
    const model = parseImportedAppliance(TWELVEVEK_HTML, TWELVEVEK_URL)
    expect(model.id).toBe('import:21vek:282280')
    expect(model.brand).toBe('ATLANT')
    expect(model.model).toBe('ХМ 4624-101')
    expect(model.category).toBe('fridge')
    expect(model.dimensions).toEqual(defaultDimensions('fridge'))
    expect(model.offers[0]).toMatchObject({ storeId: '21vek', price: 1449 })
  })

  it('throws ImportError for unsupported hosts', () => {
    expect(() =>
      parseImportedAppliance(FIVEELEMENT_HTML, 'https://evil.example.com/x'),
    ).toThrow(ImportError)
  })

  it('throws ImportError when the page has no schema.org Product', () => {
    expect(() =>
      parseImportedAppliance('<html><head><title>Пусто</title></head></html>', FIVEELEMENT_URL),
    ).toThrow(/Product/)
  })

  it('throws ImportError when the product name is empty', () => {
    const html = '<script type="application/ld+json">'
      + '{"@type":"Product","sku":"1","offers":{"price":10}}'
      + '</script>'
    expect(() => parseImportedAppliance(html, FIVEELEMENT_URL)).toThrow(ImportError)
  })

  it('deduplicates offers per store keeping the cheapest', () => {
    const html = `<script type="application/ld+json">${
      JSON.stringify({
        '@type': 'Product',
        'name': 'Духовой шкаф Test T1',
        'brand': 'Test',
        'sku': 't-1',
        'offers': [
          { '@type': 'Offer', 'price': '100.00' },
          { '@type': 'Offer', 'price': '90.50' },
          { '@type': 'AggregateOffer', 'lowPrice': 1, 'highPrice': 9 },
        ],
      })
    }</script>`
    const model = parseImportedAppliance(html, FIVEELEMENT_URL)
    expect(model.offers).toHaveLength(1)
    expect(model.offers[0]!.price).toBe(90.5)
    expect(model.category).toBe('oven')
  })

  it('produces ids that do not collide with builtin catalog ids', () => {
    const model = parseImportedAppliance(FIVEELEMENT_HTML, FIVEELEMENT_URL)
    expect(model.id.startsWith('import:')).toBe(true)
    // Реестр импорта ещё пуст в этом файле — модель видна только после регистрации.
    expect(applianceById(model.id)).toBeUndefined()
  })
})

describe('findProductGroupNode', () => {
  it('finds ProductGroup in a top-level block', () => {
    const nodes = parseJsonLdBlocks(extractJsonLdBlocks(FIVEELEMENT_GROUP_HTML))
    const group = findProductGroupNode(nodes)
    expect(group?.name).toBe('Холодильник ATLANT ХМ-4624-101')
  })

  it('returns undefined when there is no ProductGroup', () => {
    const nodes = parseJsonLdBlocks(extractJsonLdBlocks(FIVEELEMENT_HTML))
    expect(findProductGroupNode(nodes)).toBeUndefined()
  })
})

describe('pickVariantForUrl', () => {
  const nodes = parseJsonLdBlocks(extractJsonLdBlocks(FIVEELEMENT_GROUP_HTML))
  const group = findProductGroupNode(nodes)!

  it('rejects a variant of another model than the URL (mismatch case)', () => {
    // Вариант «...-181» не соответствует модели «...-101» из URL:
    // общих цифровых последовательностей ≥5 цифр нет.
    expect(pickVariantForUrl(group, FIVEELEMENT_URL)).toBeUndefined()
  })

  it('does not match on short digit runs (<5 digits)', () => {
    // И в URL, и в варианте есть «4624» (4 цифры) — совпадения нет,
    // порог ≥5 цифр отсекает ложное срабатывание.
    const variant = { '@type': 'Product', 'name': 'Холодильник ATLANT ХМ-4624-181' }
    expect(pickVariantForUrl({ hasVariant: [variant] }, FIVEELEMENT_URL)).toBeUndefined()
  })

  it('matches a variant whose model digits appear in the URL', () => {
    const variant = { '@type': 'Product', 'name': 'Холодильник ATLANT', 'sku': '483961' }
    expect(pickVariantForUrl({ hasVariant: [variant] }, FIVEELEMENT_URL)).toBe(variant)
  })

  it('handles a single (non-array) hasVariant and skips junk entries', () => {
    const variant = { '@type': 'Product', 'name': 'X', 'sku': '12345678' }
    expect(pickVariantForUrl({ hasVariant: variant }, 'https://5element.by/products/12345678-x'))
      .toBe(variant)
    expect(pickVariantForUrl({ hasVariant: [null, 42, variant] }, 'https://5element.by/products/12345678-x'))
      .toBe(variant)
    expect(pickVariantForUrl({}, FIVEELEMENT_URL)).toBeUndefined()
  })
})

describe('parseImportedAppliance (ProductGroup, 5element layout)', () => {
  it('uses the group as identity and hides offers of a foreign variant', () => {
    const model = parseImportedAppliance(FIVEELEMENT_GROUP_HTML, FIVEELEMENT_URL)
    // Идентичность — группа: её name совпадает с запрошенной моделью из URL.
    expect(model.name).toBe('Холодильник ATLANT ХМ-4624-101')
    expect(model.brand).toBe('Atlant')
    // У группы нет sku → id из слага URL.
    expect(model.id).toBe('import:5element:483961-holodilnik-atlant-hm-4624-101')
    expect(model.model).toBe('483961-holodilnik-atlant-hm-4624-101')
    expect(model.category).toBe('fridge')
    // Вариант — другая модель: чужую цену не выдаём.
    expect(model.offers).toEqual([])
    expect(model.features).toEqual([])
    expect(model.energyClass).toBeUndefined()
  })

  it('fills dimensions per key: variant additionalProperty + HTML table', () => {
    const model = parseImportedAppliance(FIVEELEMENT_GROUP_HTML, FIVEELEMENT_URL)
    // Высота есть в additionalProperty варианта, ширина/глубина — в таблице.
    expect(model.dimensions).toEqual({ width: 595, height: 1968, depth: 629 })
  })

  it('uses variant offers and specs when the variant matches the URL model', () => {
    const html = FIVEELEMENT_GROUP_HTML.replace(
      'Холодильник ATLANT ХМ-4624-181',
      'Холодильник ATLANT ХМ-4624-101,sku 483961',
    )
    const model = parseImportedAppliance(html, FIVEELEMENT_URL)
    expect(model.offers).toHaveLength(1)
    expect(model.offers[0]).toMatchObject({
      storeId: '5element',
      price: 1578,
      currency: 'BYN',
      url: FIVEELEMENT_URL,
    })
    expect(model.features).toEqual(['Импорт: 5element.by'])
  })
})
