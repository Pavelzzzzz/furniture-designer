// @vitest-environment happy-dom
import type { KbMaterial } from '@/engine/cloud/kbApi'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AdminView from './AdminView.vue'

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

const MATERIAL: KbMaterial = {
  id: 'ldsp-white',
  section: 'ldsp',
  name: 'Белый ЛДСП',
  type: 'ldsp',
  thickness_mm: 16,
  color: '#fff',
  price_per_sheet: 42.5,
  currency: 'BYN',
  sheet_width_mm: 2800,
  sheet_height_mm: 2070,
  vendor: null,
  supplier_id: null,
  decor_code: null,
  sort_order: 10,
}

/** Сидит сохранённую сессию в localStorage до монтирования сторов. */
function seedSession(isAdmin: boolean) {
  globalThis.localStorage.setItem(
    'furniture-cloud',
    JSON.stringify({
      apiBase: '/api',
      token: isAdmin ? 'admin-tok' : 'user-tok',
      user: {
        id: 'u1',
        email: isAdmin ? 'boss@example.com' : 'alice@example.com',
        created_at: '2026-01-01',
        is_admin: isAdmin,
      },
    }),
  )
}

const fetchCalls: string[] = []

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase()
      const url = String(input)
      fetchCalls.push(`${method} ${url}`)
      if (method === 'GET') {
        if (url.endsWith('/kb/materials'))
          return Response.json([MATERIAL])
        if (
          url.endsWith('/kb/appliances')
          || url.endsWith('/kb/hardware')
          || url.endsWith('/kb/presets')
        ) {
          return Response.json([])
        }
      }
      // Любая запись от админ-стора считаем успешной.
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }),
  )
}

function mountAdmin() {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(AdminView, { global: { plugins: [pinia] } })
}

beforeEach(() => {
  fetchCalls.length = 0
  globalThis.localStorage = createStorageMock()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('админ-страница базы знаний', () => {
  it('без входа просит авторизоваться и не показывает каталоги', async () => {
    stubFetch()
    const wrapper = mountAdmin()
    await flushPromises()
    expect(wrapper.text()).toContain('Требуется вход')
    expect(wrapper.find('[data-testid="kb-materials"]').exists()).toBe(false)
  })

  it('не-администратор видит запрет', async () => {
    seedSession(false)
    stubFetch()
    const wrapper = mountAdmin()
    await flushPromises()
    expect(wrapper.get('[data-testid="admin-denied"]').text())
      .toContain('нет прав администратора')
    expect(fetchCalls.some(c => c.includes('/kb/'))).toBe(false)
  })

  it('администратор видит четыре вкладки и каталог материалов', async () => {
    seedSession(true)
    stubFetch()
    const wrapper = mountAdmin()
    await flushPromises()
    expect(wrapper.findAll('[data-testid="kb-tab"]')).toHaveLength(4)
    expect(wrapper.get('[data-testid="kb-materials"]').text())
      .toContain('Белый ЛДСП')

    // Переключение на вкладку фурнитуры не ломает страницу.
    const tabs = wrapper.findAll('[data-testid="kb-tab"]')
    await tabs[2]!.trigger('click')
    expect(wrapper.find('[data-testid="kb-hardware"]').exists()).toBe(true)
  })

  it('добавление материала шлёт PUT /api/kb/materials с токеном', async () => {
    seedSession(true)
    stubFetch()
    const wrapper = mountAdmin()
    await flushPromises()

    fetchCalls.length = 0
    await wrapper.get('[data-testid="kb-material-new"]').trigger('click')
    await flushPromises()
    expect(fetchCalls.some(c => c.startsWith('PUT /api/kb/materials/')))
      .toBe(true)
  })
})
