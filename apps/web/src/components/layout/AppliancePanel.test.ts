import type { KbAppliance } from '@/engine/cloud/kbApi'
// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import {
  APPLIANCE_CATALOG,
  APPLIANCE_CATEGORIES,
  applianceById,
} from '@/engine/appliances/catalog'
import { clearImportedModels } from '@/engine/appliances/imported'
import { formatPrice } from '@/engine/pricing/currency'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'
import AppliancePanel from './AppliancePanel.vue'

function createStorageMock(): Storage {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value))
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size
    },
  }
}

/** Фикстура kb-каталога из статического справочника движка (backend в юнит-тестах нет). */
function fixtureKbAppliances(): KbAppliance[] {
  return APPLIANCE_CATALOG.map((m, i) => ({
    id: m.id,
    category: m.category,
    brand: m.brand,
    model: m.model,
    name: m.name,
    width_mm: m.dimensions.width,
    height_mm: m.dimensions.height,
    depth_mm: m.dimensions.depth,
    finish: m.finish,
    energy_class: m.energyClass ?? null,
    power_w: m.powerW ?? null,
    features: [...m.features],
    elevation_mm: 0,
    offers: m.offers.map(o => ({
      storeId: o.storeId,
      storeName: o.storeName,
      url: o.url,
      price: o.price,
      currency: 'BYN',
    })),
    sort_order: i,
  }))
}

function mountPanel() {
  const pinia = createPinia()
  setActivePinia(pinia)
  useKbStore().appliances = fixtureKbAppliances()
  return mount(AppliancePanel, {
    global: { plugins: [pinia] },
  })
}

beforeEach(() => {
  globalThis.localStorage = createStorageMock()
  clearImportedModels()
  vi.unstubAllGlobals()
})

describe('панель техники', () => {
  it('renders every catalog model by default', () => {
    const wrapper = mountPanel()
    expect(wrapper.get('[data-testid="appliance-count"]').text())
      .toContain(`${APPLIANCE_CATALOG.length} из ${APPLIANCE_CATALOG.length}`)
    for (const model of APPLIANCE_CATALOG)
      expect(wrapper.find(`[data-testid="appliance-card-${model.id}"]`).exists()).toBe(true)
  })

  it('shows both store offers and marks the cheapest as best', () => {
    const wrapper = mountPanel()
    const model = applianceById('samsung-ms23k3513ak')!
    const card = wrapper.get(`[data-testid="appliance-card-${model.id}"]`)
    const rows = card.findAll('.offer-row')
    expect(rows).toHaveLength(model.offers.length)
    const best = card.findAll('.offer-row.best')
    expect(best).toHaveLength(1)
    expect(best[0]!.text()).toContain('лучшая')
    expect(best[0]!.text()).toContain('21vek.by')
  })

  it('показывает цены предложений в валюте проекта с пересчётом по курсам', async () => {
    const wrapper = mountPanel()
    const project = useProjectStore()
    project.setProjectCurrency('RUB')
    await nextTick()
    const model = applianceById('samsung-ms23k3513ak')!
    const card = wrapper.get(`[data-testid="appliance-card-${model.id}"]`)
    const prices = card.findAll('.offer-price')
    expect(prices).toHaveLength(model.offers.length)
    model.offers.forEach((o, i) => {
      expect(prices[i]!.text()).toBe(
        formatPrice(project.convertPrice(o.price, o.currency), 'RUB'),
      )
    })
    // BYN-цены пересчитаны в рубли (курс 27), а не показаны как BYN.
    expect(card.text()).toContain('₽')
    expect(card.text()).not.toContain(' Br')
  })

  it('filters models by category', async () => {
    const wrapper = mountPanel()
    for (const cat of APPLIANCE_CATEGORIES) {
      await wrapper.get(`[data-testid="appliance-filter-${cat.id}"]`).trigger('click')
      const cards = wrapper.findAll('.appliance-card')
      expect(cards.length, cat.id).toBeGreaterThanOrEqual(3)
      for (const model of APPLIANCE_CATALOG.filter(m => m.category === cat.id))
        expect(wrapper.find(`[data-testid="appliance-card-${model.id}"]`).exists()).toBe(true)
      expect(wrapper.get('[data-testid="appliance-count"]').text())
        .toContain(`${cards.length} из ${APPLIANCE_CATALOG.length}`)
    }
    await wrapper.get('[data-testid="appliance-filter-all"]').trigger('click')
    expect(wrapper.findAll('.appliance-card')).toHaveLength(APPLIANCE_CATALOG.length)
  })

  it('adds a module to the project when clicking «Добавить в проект»', async () => {
    const wrapper = mountPanel()
    const project = useProjectStore()
    const ui = useUIStore()
    const model = applianceById('lg-ga-b509smum')!

    await wrapper.get(`[data-testid="appliance-add-${model.id}"]`).trigger('click')

    expect(project.modules).toHaveLength(1)
    const mod = project.modules[0]!
    expect(mod.type).toBe('appliance')
    expect(mod.parameters.applianceId).toBe(model.id)
    expect(mod.parameters.category).toBe('fridge')
    expect(mod.position.y).toBe(0)
    expect(project.currentModuleId).toBe(mod.id)
    expect(ui.toasts.at(-1)?.message).toContain(model.name)
  })

  it('places each added appliance to the right of the previous one', async () => {
    const wrapper = mountPanel()
    const project = useProjectStore()
    const fridge = applianceById('samsung-rb34t602eww')!
    const oven = applianceById('bosch-hbf014br0m')!

    await wrapper.get(`[data-testid="appliance-add-${fridge.id}"]`).trigger('click')
    await wrapper.get(`[data-testid="appliance-add-${oven.id}"]`).trigger('click')

    expect(project.modules).toHaveLength(2)
    const [a, b] = project.modules as [typeof project.modules[0], typeof project.modules[0]]
    expect(b.position.x - b.dimensions.width / 2)
      .toBeCloseTo(a.position.x + a.dimensions.width / 2, 5)
  })
})

function productHtml(opts: { name: string, price: unknown, sku: string, brand?: string }): string {
  return `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Product',
    'name': opts.name,
    'brand': opts.brand ?? 'Atlant',
    'sku': opts.sku,
    'additionalProperty': [
      { name: 'Ширина', value: '59.5 см' },
      { name: 'Высота', value: '185 см' },
      { name: 'Глубина', value: '60 см' },
    ],
    'offers': { '@type': 'Offer', 'price': opts.price, 'priceCurrency': 'BYN' },
  })}</script>`
}

describe('панель техники — импорт по ссылке', () => {
  const FIVEELEMENT_URL = 'https://5element.by/products/483961-holodilnik-atlant-hm-4624-101'

  it('disables the import button while the url is empty', () => {
    const wrapper = mountPanel()
    expect(wrapper.get<HTMLButtonElement>('[data-testid="import-url-btn"]').attributes('disabled')).toBeDefined()
  })

  it('imports a model and shows it with an «импорт» badge and delete button', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      return new Response(JSON.stringify({
        url: body.url,
        html: productHtml({ name: 'Холодильник Atlant ХМ 4624-101', price: '1299.00', sku: '483961' }),
      }), { status: 200 })
    }))
    const wrapper = mountPanel()
    const before = wrapper.get('[data-testid="appliance-count"]').text()
    expect(before).toContain(`${APPLIANCE_CATALOG.length} из ${APPLIANCE_CATALOG.length}`)

    await wrapper.get('[data-testid="import-url-input"]').setValue(FIVEELEMENT_URL)
    await wrapper.get('[data-testid="import-url-btn"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="appliance-card-import:5element:483961"]').exists()).toBe(true)
    })

    expect(wrapper.find('[data-testid="appliance-card-import:5element:483961"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="appliance-imported-badge-import:5element:483961"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="appliance-remove-import:5element:483961"]').exists()).toBe(true)
    // Счётчик отчитывает импортированную модель.
    expect(wrapper.get('[data-testid="appliance-count"]').text())
      .toContain(`${APPLIANCE_CATALOG.length + 1} из ${APPLIANCE_CATALOG.length + 1}`)
  })

  it('surfaces a parser error when the page has no Product', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      return new Response(JSON.stringify({ url: body.url, html: '<html><head><title>404</title></head></html>' }), { status: 200 })
    }))
    const wrapper = mountPanel()

    await wrapper.get('[data-testid="import-url-input"]').setValue(FIVEELEMENT_URL)
    await wrapper.get('[data-testid="import-url-btn"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="import-error"]').exists()).toBe(true)
    })
    expect(wrapper.get('[data-testid="import-error"]').text()).toContain('Product')
    expect(wrapper.find('[data-testid="appliance-card-import:5element:483961"]').exists()).toBe(false)
  })

  it('removes an imported model from the catalog', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      return new Response(JSON.stringify({
        url: body.url,
        html: productHtml({ name: 'Духовой шкаф Test T1', price: 500, sku: 't-1' }),
      }), { status: 200 })
    }))
    const wrapper = mountPanel()

    await wrapper.get('[data-testid="import-url-input"]').setValue(FIVEELEMENT_URL)
    await wrapper.get('[data-testid="import-url-btn"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="appliance-card-import:5element:t-1"]').exists()).toBe(true)
    })

    await wrapper.get('[data-testid="appliance-remove-import:5element:t-1"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="appliance-card-import:5element:t-1"]').exists()).toBe(false)
    })
    expect(wrapper.get('[data-testid="appliance-count"]').text())
      .toContain(`${APPLIANCE_CATALOG.length} из ${APPLIANCE_CATALOG.length}`)
  })

  it('adds an imported model to the project', async () => {
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {}
      return new Response(JSON.stringify({
        url: body.url,
        html: productHtml({ name: 'Холодильник Atlant ХМ 4624-101', price: '1299.00', sku: '483961' }),
      }), { status: 200 })
    }))
    const wrapper = mountPanel()
    const project = useProjectStore()

    await wrapper.get('[data-testid="import-url-input"]').setValue(FIVEELEMENT_URL)
    await wrapper.get('[data-testid="import-url-btn"]').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="appliance-card-import:5element:483961"]').exists()).toBe(true)
    })

    await wrapper.get('[data-testid="appliance-add-import:5element:483961"]').trigger('click')
    expect(project.modules).toHaveLength(1)
    expect(project.modules[0]!.type).toBe('appliance')
    expect(project.modules[0]!.parameters.applianceId).toBe('import:5element:483961')
  })
})
