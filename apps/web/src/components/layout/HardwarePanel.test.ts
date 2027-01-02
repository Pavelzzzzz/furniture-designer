import type { KbHardware } from '@/engine/cloud/kbApi'
// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import HardwarePanel from './HardwarePanel.vue'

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

/** Фикстура kb-каталога фурнитуры (backend в юнит-тестах нет). */
function fixtureKbHardware(): KbHardware[] {
  return [
    {
      id: 'blum-clip-top-110',
      name: 'Петля Blum CLIP top 110°',
      category: 'hinge',
      brand: 'blum',
      article: '71T3550',
      specs: { angle: 110, softClose: true },
      price: 4.2,
      currency: 'EUR',
      compatible_with: ['door_swing'],
      sort_order: 0,
    },
    {
      id: 'boyard-tandem-500',
      name: 'Направляющие Boyard TANDEM 500',
      category: 'drawer_slide',
      brand: 'boyard',
      article: 'BY-TAN-500',
      specs: { length: 500 },
      price: 18.5,
      currency: 'BYN',
      compatible_with: ['drawer', 'drawer_unit'],
      sort_order: 1,
    },
    {
      id: 'generic-leg-100',
      name: 'Ножка регулируемая 100 мм',
      category: 'leg',
      brand: 'generic',
      article: 'LEG-100',
      specs: { height: 100 },
      price: null,
      currency: null,
      compatible_with: ['base_cabinet', 'drawer_unit'],
      sort_order: 2,
    },
    {
      id: 'generic-handle-bar',
      name: 'Ручка-профиль 160 мм',
      category: 'handle',
      brand: 'generic',
      article: 'HANDLE-160',
      specs: { length: 160 },
      price: null,
      currency: null,
      compatible_with: ['door_swing'],
      sort_order: 3,
    },
  ]
}

function mountPanel() {
  const pinia = createPinia()
  setActivePinia(pinia)
  useKbStore().hardware = fixtureKbHardware()
  return mount(HardwarePanel, {
    global: { plugins: [pinia] },
  })
}

beforeEach(() => {
  globalThis.localStorage = createStorageMock()
  vi.unstubAllGlobals()
})

describe('панель фурнитуры', () => {
  it('рендерит каталог из базы знаний, а не из проекта', () => {
    const wrapper = mountPanel()
    // Баг: панель читала project.hardware (после отказа от хардкод-пресета — пуст).
    // Источник истины — kbStore.engineHardware.
    const projectStore = useProjectStore()
    expect(projectStore.project.hardware).toEqual([])

    expect(wrapper.get('[data-testid="hardware-count"]').text()).toContain('(4)')
    for (const hw of fixtureKbHardware())
      expect(wrapper.find(`[data-testid="hardware-item-${hw.id}"]`).exists()).toBe(true)
  })

  it('показывает цены фурнитуры в валюте проекта', async () => {
    const wrapper = mountPanel()
    const projectStore = useProjectStore()
    projectStore.setProjectCurrency('USD')
    await nextTick()
    const item = wrapper.get('[data-testid="hardware-item-blum-clip-top-110"]')
    // 4.2 EUR → BYN (÷0.3) → USD (×0.33) = 4.62 USD.
    expect(item.text()).toContain('4,62 $')
  })

  it('показывает секции по категориям каталога БЗ', () => {
    const wrapper = mountPanel()
    expect(wrapper.find('[data-testid="hardware-section-hinge"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="hardware-section-drawer_slide"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="hardware-section-hinge"]').text()).toContain('Петли')
    // Позиция с null-ценой не падает: цена отображается как «—».
    expect(wrapper.get('[data-testid="hardware-item-generic-leg-100"]').text()).toContain('—')
  })

  it('позволяет выбрать модель фурнитуры для проекта и вернуть автоподбор', async () => {
    const wrapper = mountPanel()
    const projectStore = useProjectStore()
    const select = wrapper.get('[data-testid="hardware-select-hinge"]')
    await select.setValue('blum-clip-top-110')
    expect(projectStore.project.hardwareSelection.hinge).toBe('blum-clip-top-110')
    await select.setValue('')
    expect(projectStore.project.hardwareSelection.hinge).toBeUndefined()
  })

  it('показывает пустое состояние, когда каталога нет и ошибки нет', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(HardwarePanel, { global: { plugins: [pinia] } })
    expect(wrapper.find('[data-testid="kb-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="kb-error"]').exists()).toBe(false)
  })

  it('показывает ошибку загрузки с кнопкой «Повторить» и перезагружает каталог', async () => {
    const fetchMock = vi.fn(async () =>
      new Response('Backend недоступен', { status: 500, statusText: 'error' }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const pinia = createPinia()
    setActivePinia(pinia)
    const kbStore = useKbStore()
    kbStore.error = 'Backend недоступен'

    const wrapper = mount(HardwarePanel, { global: { plugins: [pinia] } })
    expect(wrapper.find('[data-testid="kb-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="kb-retry"]').exists()).toBe(true)

    // Ретрай вызывает kbStore.load(); backend отвечает 500 — ошибка остаётся,
    // но повторный запрос реально уходит (fallback отсутствует).
    await wrapper.get('[data-testid="kb-retry"]').trigger('click')
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalled()
      expect(kbStore.loading).toBe(false)
    })
    expect(kbStore.error).toBeTruthy()
    expect(wrapper.find('[data-testid="kb-error"]').exists()).toBe(true)
  })
})
