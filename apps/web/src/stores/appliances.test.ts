import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearImportedModels } from '@/engine/appliances/imported'
import { useApplianceStore } from './appliances'
import { useCloudStore } from './cloud'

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

interface RouteResult {
  status?: number
  body?: unknown
}

function mockFetch(routes: Record<string, (body?: any) => RouteResult>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const handler = routes[`${method} ${url}`]
    if (!handler) {
      return new Response(JSON.stringify({ error: `unhandled ${method} ${url}` }), {
        status: 404,
      })
    }
    const result = handler(body)
    const status = result.status ?? 200
    return new Response(
      result.body === undefined ? null : JSON.stringify(result.body),
      { status },
    )
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

const FIVEELEMENT_URL = 'https://5element.by/products/483961-holodilnik-atlant-hm-4624-101'
const TWELVEVEK_URL = 'https://www.21vek.by/refrigerators/atlant_282280.html'

function productHtml(opts: { name: string, price: unknown, sku: string }): string {
  return `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Product',
    'name': opts.name,
    'brand': 'Atlant',
    'sku': opts.sku,
    'offers': { '@type': 'Offer', 'price': opts.price },
  })}</script>`
}

beforeEach(() => {
  setActivePinia(createPinia())
  globalThis.localStorage = createStorageMock()
  clearImportedModels()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('appliances store import', () => {
  it('imports a model from a store page and mirrors it in the registry', async () => {
    const fetchMock = mockFetch({
      'POST /api/import/appliance': body => ({
        body: {
          url: body.url,
          html: productHtml({ name: 'Холодильник Atlant ХМ 4624-101', price: '1299.00', sku: '483961' }),
        },
      }),
    })
    const store = useApplianceStore()

    const model = await store.importFromUrl(FIVEELEMENT_URL)

    expect(model?.id).toBe('import:5element:483961')
    expect(model?.offers[0]?.price).toBe(1299)
    expect(store.imported.map(m => m.id)).toEqual(['import:5element:483961'])
    expect(store.importing).toBe(false)
    expect(store.error).toBeNull()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/import/appliance',
      expect.objectContaining({ method: 'POST' }),
    )
    // Реестр персистится и видит модель через lookup каталога.
    expect(JSON.parse(globalThis.localStorage.getItem('furniture-imported-appliances')!)).toHaveLength(1)
  })

  it('rejects empty urls without calling the backend', async () => {
    const fetchMock = mockFetch({})
    const store = useApplianceStore()

    expect(await store.importFromUrl('   ')).toBeUndefined()
    expect(store.error).toBe('Укажите ссылку на страницу товара')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('surfaces backend errors (e.g. host not whitelisted)', async () => {
    mockFetch({
      'POST /api/import/appliance': () => ({
        status: 400,
        body: { error: 'Импорт разрешён только для 5element.by и 21vek.by' },
      }),
    })
    const store = useApplianceStore()

    expect(await store.importFromUrl('https://evil.example.com/x')).toBeUndefined()
    expect(store.error).toContain('Импорт разрешён только')
    expect(store.imported).toHaveLength(0)
  })

  it('surfaces parser errors when the page has no Product', async () => {
    mockFetch({
      'POST /api/import/appliance': body => ({
        body: { url: body.url, html: '<html><head><title>404</title></head></html>' },
      }),
    })
    const store = useApplianceStore()

    expect(await store.importFromUrl(TWELVEVEK_URL)).toBeUndefined()
    expect(store.error).toContain('Product')
    expect(store.imported).toHaveLength(0)
    expect(store.importing).toBe(false)
  })

  it('handles backend unavailability', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('network down')
    }))
    const store = useApplianceStore()

    expect(await store.importFromUrl(FIVEELEMENT_URL)).toBeUndefined()
    expect(store.error).toBe('Сервер недоступен')
  })

  it('removes and clears imported models', async () => {
    mockFetch({
      'POST /api/import/appliance': body => ({
        body: {
          url: body.url,
          html: productHtml({ name: 'Духовой шкаф Test T1', price: 500, sku: 't-1' }),
        },
      }),
    })
    const store = useApplianceStore()

    const model = await store.importFromUrl(FIVEELEMENT_URL)
    expect(model).toBeDefined()
    expect(store.imported).toHaveLength(1)

    store.removeImported('import:5element:t-1')
    expect(store.imported).toHaveLength(0)

    await store.importFromUrl(FIVEELEMENT_URL)
    expect(store.imported).toHaveLength(1)
    store.clearImported()
    expect(store.imported).toHaveLength(0)
  })

  it('uses the cloud store api base when configured', async () => {
    const fetchMock = mockFetch({
      'POST http://example.test/api/import/appliance': body => ({
        body: {
          url: body.url,
          html: productHtml({ name: 'Холодильник Test T1', price: 10, sku: 'x' }),
        },
      }),
    })
    const cloud = useCloudStore()
    cloud.apiBase = 'http://example.test/api'
    const store = useApplianceStore()

    await store.importFromUrl(FIVEELEMENT_URL)
    expect(fetchMock.mock.calls.some(c => String(c[0]).includes('http://example.test/api'))).toBe(true)
  })
})
