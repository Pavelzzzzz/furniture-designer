// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  APPLIANCE_CATALOG,
  APPLIANCE_CATEGORIES,
  applianceById,
} from '@/engine/appliances/catalog'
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

function mountPanel() {
  return mount(AppliancePanel, {
    global: { plugins: [createPinia()] },
  })
}

beforeEach(() => {
  setActivePinia(createPinia())
  globalThis.localStorage = createStorageMock()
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
