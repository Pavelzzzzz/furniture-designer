import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_COUNTERTOP_MATERIAL_ID } from '@/engine/model/project'
import { useCloudStore } from './cloud'
import { useProjectStore } from './project'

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

function baseModule(overrides: Record<string, unknown> = {}) {
  return {
    type: 'cabinet' as const,
    name: 'Модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 800, height: 720, depth: 400 },
    parameters: {},
    children: [] as string[],
    ...overrides,
  }
}

beforeEach(() => {
  setActivePinia(createPinia())
  globalThis.localStorage = createStorageMock()
})

describe('project store', () => {
  it('starts with default materials and empty hardware (источник фурнитуры — БД)', () => {
    const store = useProjectStore()
    expect(store.project.modules).toHaveLength(0)
    expect(store.project.materials.length).toBeGreaterThan(0)
    // Фурнитура больше не хардкодится в проекте: каталог приходит из базы знаний.
    expect(store.project.hardware).toEqual([])
  })

  it('addModule assigns an id and appends', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule())
    expect(id).toBeTruthy()
    expect(store.project.modules).toHaveLength(1)
    expect(store.project.modules[0]!.id).toBe(id)
  })

  it('updateModule merges partial updates', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule())
    store.updateModule(id, { name: 'Новое имя' })
    expect(store.project.modules[0]!.name).toBe('Новое имя')
    // dimensions preserved
    expect(store.project.modules[0]!.dimensions).toEqual({
      width: 800,
      height: 720,
      depth: 400,
    })
  })

  it('updateModule on unknown id is a no-op', () => {
    const store = useProjectStore()
    store.updateModule('missing', { name: 'x' })
    expect(store.project.modules).toHaveLength(0)
  })

  it('updateModule sanitizes module dimensions to integer 10…6000 мм', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule())
    store.updateModule(id, { dimensions: { width: 5, height: 99999, depth: 599.6 } })
    expect(store.project.modules[0]!.dimensions).toEqual({ width: 10, height: 6000, depth: 600 })
  })

  it('generateParts is blocked while module dimensions are invalid', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule({ dimensions: { width: 0, height: 720, depth: 400 } }))
    expect(store.generateParts()).toBe(0)
    expect(store.project.parts).toEqual([])
    store.updateModule(id, { dimensions: { width: 800, height: 720, depth: 400 } })
    expect(store.generateParts()).toBeGreaterThan(0)
  })

  it('deleteModule removes children recursively', () => {
    const store = useProjectStore()
    const parentId = store.addModule(baseModule())
    const childId = store.addModule(baseModule({ parentId }))
    const grandChildId = store.addModule(baseModule({ parentId: childId }))
    const otherId = store.addModule(baseModule())

    store.deleteModule(parentId)

    const ids = store.project.modules.map(m => m.id)
    expect(ids).not.toContain(parentId)
    expect(ids).not.toContain(childId)
    expect(ids).not.toContain(grandChildId)
    expect(ids).toContain(otherId)
  })

  it('generateParts produces parts for cabinet modules', () => {
    const store = useProjectStore()
    store.addModule(baseModule())
    const count = store.generateParts()
    expect(count).toBeGreaterThan(0)
    // Возвращается количество деталей в штуках (сумма quantity), а не позиций.
    expect(count).toBe(store.project.parts.reduce((sum, p) => sum + p.quantity, 0))
    // material id resolved from defaults
    expect(store.project.parts[0]!.materialId).toBeTruthy()
  })

  it('cloud roundtrip: mutate → serialize → loadCloudProject preserves modules', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule({ name: 'Сохранённый' }))
    // Так проект уходит в облако: сериализация текущего состояния.
    const snapshot = JSON.parse(JSON.stringify(store.project))

    setActivePinia(createPinia())
    const reloaded = useProjectStore()
    expect(reloaded.loadCloudProject(snapshot, 'cloud-1')).toBe(true)
    expect(reloaded.project.modules).toHaveLength(1)
    expect(reloaded.project.modules[0]!.name).toBe('Сохранённый')
    expect(reloaded.project.modules[0]!.id).toBe(id)
  })

  it('loadCloudProject rejects structurally invalid projects and keeps defaults', () => {
    // modules/materials/hardware/parts must be arrays
    const store = useProjectStore()
    expect(
      store.loadCloudProject(
        { id: 'x', modules: 'nope', materials: [], hardware: [], parts: [] },
        'cloud-1',
      ),
    ).toBe(false)
    // defaults kept: modules empty, materials populated
    expect(store.project.modules).toHaveLength(0)
    expect(store.project.materials.length).toBeGreaterThan(0)
  })

  it('importProject rejects invalid or structurally broken JSON', () => {
    const store = useProjectStore()
    expect(store.importProject('%%%')).toBe(false)
    expect(store.importProject('{"id":"x"}')).toBe(false) // missing required arrays
    expect(
      store.importProject(
        JSON.stringify({ modules: [], materials: [], hardware: [], parts: [] }),
      ),
    ).toBe(true)
    expect(store.project.modules).toHaveLength(0)
  })
})

describe('project store undo/redo history', () => {
  it('undo reverts addModule and redo restores it', () => {
    const store = useProjectStore()
    expect(store.canUndo).toBe(false)
    expect(store.canRedo).toBe(false)
    expect(store.undo()).toBe(false)
    expect(store.redo()).toBe(false)

    const id = store.addModule(baseModule())
    expect(store.canUndo).toBe(true)
    expect(store.project.modules).toHaveLength(1)

    expect(store.undo()).toBe(true)
    expect(store.project.modules).toHaveLength(0)
    expect(store.canRedo).toBe(true)

    expect(store.redo()).toBe(true)
    expect(store.project.modules).toHaveLength(1)
    expect(store.project.modules[0]!.id).toBe(id)
  })

  it('undo restores a deleted module', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule())
    store.deleteModule(id)
    expect(store.project.modules).toHaveLength(0)

    store.undo()
    expect(store.project.modules).toHaveLength(1)
    expect(store.project.modules[0]!.id).toBe(id)
  })

  it('rapid moveModule calls coalesce into a single undo step', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule())
    // one entry from addModule, then a burst of moves collapses into one
    for (const x of [100, 200, 300, 400]) {
      store.moveModule(id, { x, y: 0, z: 0 })
    }
    expect(store.project.modules[0]!.position.x).toBe(400)

    store.undo() // collapses the whole drag burst
    expect(store.project.modules[0]!.position.x).toBe(0)
  })

  it('rapid rotateModuleY calls coalesce into a single undo step', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule())
    store.rotateModuleY(id, 30)
    store.rotateModuleY(id, 60)
    store.rotateModuleY(id, 90)
    expect(store.project.modules[0]!.rotation.y).toBe(90)

    store.undo()
    expect(store.project.modules[0]!.rotation.y).toBe(0)
  })

  it('a new mutation clears the redo stack', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule())
    store.undo()
    expect(store.canRedo).toBe(true)

    store.addModule(baseModule({ name: 'Другой' }))
    expect(store.canRedo).toBe(false)
    expect(store.redo()).toBe(false)
    expect(store.project.modules).toHaveLength(1)
    expect(id).toBeTruthy()
  })

  it('history is capped at HISTORY_LIMIT steps', () => {
    const store = useProjectStore()
    for (let i = 0; i < 105; i++) {
      store.addModule(baseModule({ name: `M${i}` }))
    }
    expect(store.project.modules).toHaveLength(105)

    let undos = 0
    while (store.undo()) {
      undos++
    }
    expect(undos).toBe(100)
    expect(store.project.modules).toHaveLength(5)
  })

  it('loadCloudProject and importProject reset the history', () => {
    const store = useProjectStore()
    store.addModule(baseModule())
    expect(store.canUndo).toBe(true)

    store.loadCloudProject(
      { modules: [], materials: [], hardware: [], parts: [] },
      'cloud-1',
    )
    expect(store.canUndo).toBe(false)
    expect(store.canRedo).toBe(false)

    store.addModule(baseModule())
    expect(
      store.importProject(
        JSON.stringify({ modules: [], materials: [], hardware: [], parts: [] }),
      ),
    ).toBe(true)
    expect(store.canUndo).toBe(false)
  })
})

describe('project store currency/pricing', () => {
  it('defaults to BYN with editable rates', () => {
    const store = useProjectStore()
    expect(store.project.currency).toBe('BYN')
    expect(store.project.exchangeRates.BYN).toBe(1)
    expect(store.project.exchangeRates.RUB).toBeGreaterThan(0)
  })

  it('convertPrice converts supplier prices into the project currency', () => {
    const store = useProjectStore()
    // default rates: 27 RUB per 1 BYN
    expect(store.convertPrice(27, 'RUB')).toBe(1)
    expect(store.convertPrice(100, 'BYN')).toBe(100)
    expect(store.convertPrice(undefined)).toBe(0)
  })

  it('setProjectCurrency changes the display currency', () => {
    const store = useProjectStore()
    store.setProjectCurrency('RUB')
    expect(store.project.currency).toBe('RUB')
    expect(store.convertPrice(100, 'BYN')).toBe(2700)
  })

  it('setExchangeRate updates conversion; the BYN rate stays 1', () => {
    const store = useProjectStore()
    store.setExchangeRate('USD', 0.5)
    expect(store.project.exchangeRates.USD).toBe(0.5)
    expect(store.convertPrice(50, 'USD')).toBe(100)

    store.setExchangeRate('BYN', 999)
    expect(store.project.exchangeRates.BYN).toBe(1)

    store.setExchangeRate('EUR', -1) // invalid — ignored
    expect(store.project.exchangeRates.EUR).toBeGreaterThan(0)
  })

  it('migrates legacy projects without currency fields', () => {
    const store = useProjectStore()
    expect(
      store.loadCloudProject(
        { id: 'legacy', modules: [], materials: [], hardware: [], parts: [] },
        'cloud-1',
      ),
    ).toBe(true)
    expect(store.project.currency).toBe('BYN')
    expect(store.project.exchangeRates.RUB).toBeGreaterThan(0)
  })
})

describe('project store purchase variants / service rates', () => {
  it('defaults service rates', () => {
    const store = useProjectStore()
    expect(store.project.settings.serviceRates.cutting).toBe(0.9)
    expect(store.project.settings.serviceRates.edgeBanding).toBe(1.5)
    expect(store.project.settings.serviceRates.boring).toBe(0.5)
    expect(store.project.purchaseVariants).toEqual({
      materials: {},
      hardware: {},
      services: {},
    })
  })

  it('setServiceRate updates and ignores invalid values', () => {
    const store = useProjectStore()
    store.setServiceRate('cutting', 1.25)
    expect(store.project.settings.serviceRates.cutting).toBe(1.25)

    store.setServiceRate('boring', -1)
    expect(store.project.settings.serviceRates.boring).toBe(0.5)

    store.setServiceRate('edgeBanding', Number.NaN)
    expect(store.project.settings.serviceRates.edgeBanding).toBe(1.5)
  })

  it('setVariantSelection sets and clears supplier choice', () => {
    const store = useProjectStore()
    store.setVariantSelection('materials', 'W1000', 'supplier-1')
    expect(store.project.purchaseVariants.materials.W1000).toBe('supplier-1')

    store.setVariantSelection('services', 'cutting', 'proraspil')
    expect(store.project.purchaseVariants.services.cutting).toBe('proraspil')

    // Пустой id — сброс на «лучший вариант» (удаление ключа)
    store.setVariantSelection('materials', 'W1000', '')
    expect(store.project.purchaseVariants.materials.W1000).toBeUndefined()
  })

  it('sanitizes corrupt purchaseVariants/serviceRates from cloud data', () => {
    const store = useProjectStore()
    expect(
      store.loadCloudProject(
        {
          id: 'dirty',
          modules: [],
          materials: [],
          hardware: [],
          parts: [],
          purchaseVariants: {
            materials: { W1000: 'supplier-1', bad: 42, empty: '' },
            hardware: null,
            services: { cutting: 'x' },
          },
          settings: { serviceRates: { cutting: 'nope', boring: -5 } },
        },
        'cloud-1',
      ),
    ).toBe(true)
    expect(store.project.purchaseVariants.materials.W1000).toBe('supplier-1')
    expect(store.project.purchaseVariants.materials.bad).toBeUndefined()
    expect(store.project.purchaseVariants.materials.empty).toBeUndefined()
    expect(store.project.purchaseVariants.hardware).toEqual({})
    expect(store.project.settings.serviceRates.cutting).toBe(0.9)
    expect(store.project.settings.serviceRates.boring).toBe(0.5)
  })
})

describe('project store reactive updates', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('updateModule replaces the modules array reference (immutable)', () => {
    const store = useProjectStore()
    const id = store.addModule(baseModule())
    const before = store.project.modules
    store.updateModule(id, { name: 'Новое' })
    expect(store.project.modules).not.toBe(before)
    expect(store.project.modules).toHaveLength(1)
    expect(store.project.modules[0]!.name).toBe('Новое')
  })

  it('addModule replaces the modules array reference (immutable)', () => {
    const store = useProjectStore()
    const before = store.project.modules
    store.addModule(baseModule())
    expect(store.project.modules).not.toBe(before)
    expect(store.project.modules).toHaveLength(1)
  })

  it('setCloudId links and unlinks the cloud id without autosaving', () => {
    const store = useProjectStore()
    const cloud = useCloudStore()
    const spy = vi.spyOn(cloud, 'scheduleAutosave')

    store.setCloudId('cloud-123')
    expect(store.project.cloudId).toBe('cloud-123')
    expect(spy).not.toHaveBeenCalled() // облачные мутации не триггерят автосейв

    store.setCloudId(undefined)
    expect(store.project.cloudId).toBeUndefined()
  })

  it('loadCloudProject sanitizes cloud data and links the cloud id', () => {
    const store = useProjectStore()
    const ok = store.loadCloudProject(
      {
        id: 'local-1',
        name: 'Из облака',
        createdAt: 1,
        updatedAt: 2,
        modules: [],
        materials: [],
        hardware: [],
        parts: [],
      },
      'cloud-7',
    )
    expect(ok).toBe(true)
    expect(store.project.name).toBe('Из облака')
    expect(store.project.currency).toBe('BYN')
    expect(store.project.cloudId).toBe('cloud-7')
  })

  it('loadCloudProject rejects malformed data', () => {
    const store = useProjectStore()
    const before = store.project.id
    expect(store.loadCloudProject({ name: 'broken' }, 'cloud-7')).toBe(false)
    expect(store.project.id).toBe(before)
  })

  it('mutations save a guest draft locally without sign-in', () => {
    vi.useFakeTimers()
    try {
      const store = useProjectStore()
      const cloud = useCloudStore()
      const spy = vi.spyOn(cloud, 'scheduleAutosave')

      store.addModule(baseModule({ name: 'Черновик' }))
      expect(spy).not.toHaveBeenCalled()
      vi.advanceTimersByTime(350)
      const saved = JSON.parse(globalThis.localStorage.getItem('furniture-draft')!)
      expect(saved.modules).toHaveLength(1)
      expect(saved.modules[0].name).toBe('Черновик')
    } finally {
      vi.useRealTimers()
    }
  })

  it('flushGuestDraft записывает отложенный черновик сразу (pagehide/visibilitychange)', () => {
    vi.useFakeTimers()
    try {
      const store = useProjectStore()
      store.addModule(baseModule({ name: 'Срочный черновик' }))
      // До истечения debounce в localStorage ещё пусто.
      expect(globalThis.localStorage.getItem('furniture-draft')).toBeNull()
      expect(store.flushGuestDraft()).toBe(true)
      expect(store.guestDraftSavedAt).not.toBeNull()
      const saved = JSON.parse(globalThis.localStorage.getItem('furniture-draft')!)
      expect(saved.modules).toHaveLength(1)
      expect(saved.modules[0].name).toBe('Срочный черновик')
      // Повторный flush без отложенной записи ничего не делает.
      expect(store.flushGuestDraft()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('mutations schedule a debounced cloud autosave when authenticated', () => {
    globalThis.localStorage.setItem(
      'furniture-cloud',
      JSON.stringify({
        apiBase: '/api',
        token: 'tok',
        user: { id: 'u1', email: 'alice@example.com', created_at: '2026-01-01' },
      }),
    )
    setActivePinia(createPinia())
    const store = useProjectStore()
    const spy = vi.spyOn(useCloudStore(), 'scheduleAutosave')

    store.addModule(baseModule())
    expect(spy).toHaveBeenCalledTimes(1)

    // Пачка move-вызовов тоже дёргает автосейв — коалесцирует его таймер.
    const id = store.project.modules[0]!.id
    for (const x of [100, 200, 300])
      store.moveModule(id, { x, y: 0, z: 0 })
    expect(spy).toHaveBeenCalledTimes(4) // add + 3 move
  })

  it('migrates a guest draft when the user signs in', () => {
    const guest = useProjectStore()
    guest.addModule(baseModule({ name: 'Гостевой проект' }))
    // Черновик уже лежит в localStorage (как после debounce).
    globalThis.localStorage.setItem(
      'furniture-draft',
      JSON.stringify(guest.project),
    )
    setActivePinia(createPinia())
    const store = useProjectStore()
    expect(store.migrateGuestDraft()).toBe(true)
    expect(store.project.modules[0]!.name).toBe('Гостевой проект')
    expect(globalThis.localStorage.getItem('furniture-draft')).toBeNull()
    // Повторная миграция не срабатывает.
    expect(store.migrateGuestDraft()).toBe(false)
  })
})

describe('project store countertops', () => {
  function addBaseCabinet(store: ReturnType<typeof useProjectStore>, leftMm: number, id?: string) {
    return store.addModule(baseModule({
      ...(id ? { id } : {}),
      type: 'base_cabinet',
      position: { x: leftMm + 300, y: 0, z: 0 },
      dimensions: { width: 600, height: 850, depth: 560 },
    }))
  }

  it('generates countertop parts with the selected countertop material, not the body material', () => {
    const store = useProjectStore()
    addBaseCabinet(store, 0)
    addBaseCabinet(store, 600)
    store.setDefaultMaterial('ldsp-18-oak')
    store.generateParts()

    const tops = store.project.parts.filter(p => p.metadata?.kind === 'countertop')
    expect(tops).toHaveLength(1)
    expect(tops[0]).toMatchObject({
      width: 1200,
      height: 560,
      depth: 38,
      materialId: DEFAULT_COUNTERTOP_MATERIAL_ID,
    })
    const body = store.project.parts.filter(p => p.metadata?.kind !== 'countertop')
    expect(body.length).toBeGreaterThan(0)
    expect(body.every(p => p.materialId === 'ldsp-18-oak')).toBe(true)
  })

  it('setDefaultMaterial rejects countertop and edge materials', () => {
    const store = useProjectStore()
    expect(store.setDefaultMaterial(DEFAULT_COUNTERTOP_MATERIAL_ID)).toBe(false)
    expect(store.setDefaultMaterial('edge-white-08')).toBe(false)
    expect(store.project.settings.defaultMaterialId).toBe('')

    expect(store.setDefaultMaterial('ldsp-18-oak')).toBe(true)
    expect(store.project.settings.defaultMaterialId).toBe('ldsp-18-oak')
  })

  it('addMaterial selects a new countertop and setCountertopMaterial regenerates parts', () => {
    const store = useProjectStore()
    addBaseCabinet(store, 0)
    store.generateParts()

    const quartz = {
      id: 'cat-top-quartz-grey-20',
      name: 'Столешница кварц 20мм серая',
      type: 'countertop' as const,
      thickness: 20,
      sheetSize: { width: 3200, height: 600 },
      decorCode: 'TOP-QZ-GREY-20',
    }
    expect(store.addMaterial(quartz)).toBe(true)
    expect(store.project.settings.countertopMaterialId).toBe(quartz.id)
    expect(store.project.parts.filter(p => p.metadata?.kind === 'countertop')[0])
      .toMatchObject({ materialId: quartz.id, depth: 20, height: 560 })
    // Копирование размеров плиты не делит объект с каталогом.
    expect(store.addMaterial(quartz)).toBe(false)

    expect(store.setCountertopMaterial(DEFAULT_COUNTERTOP_MATERIAL_ID)).toBe(true)
    expect(store.project.parts.filter(p => p.metadata?.kind === 'countertop')[0])
      .toMatchObject({ materialId: DEFAULT_COUNTERTOP_MATERIAL_ID, depth: 38 })
    expect(store.setCountertopMaterial('ldsp-16-white')).toBe(false)
  })

  it('setCountertopSlabSize updates the slab and resplits generated countertop parts', () => {
    const store = useProjectStore()
    addBaseCabinet(store, 0)
    addBaseCabinet(store, 600)
    store.generateParts()
    expect(store.project.parts.filter(p => p.metadata?.kind === 'countertop')).toHaveLength(1)

    expect(store.setCountertopSlabSize(1000, 600)).toBe(true)
    const material = store.project.materials.find(m => m.id === DEFAULT_COUNTERTOP_MATERIAL_ID)!
    expect(material.sheetSize).toEqual({ width: 1000, height: 600 })
    const tops = store.project.parts.filter(p => p.metadata?.kind === 'countertop')
    expect(tops).toHaveLength(2)
    expect(tops.map(p => p.width)).toEqual([600, 600])

    expect(store.setCountertopSlabSize(0, 600)).toBe(false)
    expect(store.setCountertopSlabSize(Number.NaN, 600)).toBe(false)
    expect(material.sheetSize).toEqual({ width: 1000, height: 600 })
  })

  it('setCountertopSupplier stores supplier and purchase variant by decor article', () => {
    const store = useProjectStore()
    expect(store.setCountertopSupplier({
      id: 'lamarty',
      name: 'Lamarty',
      fromPriceBook: true,
    })).toBe(true)
    const material = store.project.materials.find(m => m.id === DEFAULT_COUNTERTOP_MATERIAL_ID)!
    expect(material.supplierId).toBe('lamarty')
    expect(material.vendor).toBe('Lamarty')
    expect(store.project.purchaseVariants.materials['TOP-PF-WHITE-38']).toBe('lamarty')

    expect(store.setCountertopSupplier({
      id: 'vendor:Местный',
      name: 'Местный',
      fromPriceBook: false,
    })).toBe(true)
    expect(material.supplierId).toBeUndefined()
    expect(material.vendor).toBe('Местный')
    expect(store.project.purchaseVariants.materials['TOP-PF-WHITE-38']).toBeUndefined()
  })

  it('removeMaterial updates the selected countertop and regenerates or drops countertop parts', () => {
    const store = useProjectStore()
    addBaseCabinet(store, 0)
    const quartz = {
      id: 'cat-top-quartz-grey-20',
      name: 'Кварц',
      type: 'countertop' as const,
      thickness: 20,
      sheetSize: { width: 3200, height: 600 },
    }
    store.addMaterial(quartz)
    store.generateParts()
    expect(store.removeMaterial(quartz.id)).toBe(true)
    expect(store.project.settings.countertopMaterialId).toBe(DEFAULT_COUNTERTOP_MATERIAL_ID)
    expect(store.project.parts.filter(p => p.metadata?.kind === 'countertop')[0])
      .toMatchObject({ materialId: DEFAULT_COUNTERTOP_MATERIAL_ID })

    expect(store.removeMaterial(DEFAULT_COUNTERTOP_MATERIAL_ID)).toBe(true)
    expect(store.project.settings.countertopMaterialId).toBe('')
    expect(store.project.parts.some(p => p.metadata?.kind === 'countertop')).toBe(false)
  })
})

describe('project store multi-select', () => {
  function setup(): ReturnType<typeof useProjectStore> {
    const store = useProjectStore()
    for (const name of ['A', 'B', 'C', 'D'])
      store.addModule(baseModule({ name }))
    return store
  }

  function ids(store: ReturnType<typeof useProjectStore>): string[] {
    return store.project.modules.map(m => m.id)
  }

  it('setCurrentModule keeps compatibility: selection becomes [id]', () => {
    const store = setup()
    const [a, b] = ids(store)
    store.setCurrentModule(a!)
    expect(store.selectedModuleIds).toEqual([a])
    expect(store.currentModuleId).toBe(a)
    store.setCurrentModule(b!)
    expect(store.selectedModuleIds).toEqual([b])
    store.setCurrentModule(null)
    expect(store.selectedModuleIds).toEqual([])
    expect(store.currentModuleId).toBeNull()
  })

  it('setSelection drops dead ids and duplicates, sets last as current', () => {
    const store = setup()
    const [a, b, c] = ids(store)
    store.setSelection([a!, b!, b!, 'missing', c!])
    expect(store.selectedModuleIds).toEqual([a, b, c])
    expect(store.currentModuleId).toBe(c)
  })

  it('toggleModuleSelection adds and removes without order loss', () => {
    const store = setup()
    const [a, , c] = ids(store)
    store.toggleModuleSelection(a!)
    store.toggleModuleSelection(c!)
    expect(store.selectedModuleIds).toEqual([a, c])
    store.toggleModuleSelection(a!)
    expect(store.selectedModuleIds).toEqual([c])
    store.toggleModuleSelection(c!)
    expect(store.selectedModuleIds).toEqual([])
    expect(store.currentModuleId).toBeNull()
  })

  it('selectRangeTo selects the tree-order range from the anchor', () => {
    const store = setup()
    const [a, b, c, d] = ids(store)
    store.setCurrentModule(a!)
    store.selectRangeTo(c!)
    expect(store.selectedModuleIds).toEqual([a, b, c])
    // Расширяем диапазон до конца — якорь остаётся на A.
    store.selectRangeTo(d!)
    expect(store.selectedModuleIds).toEqual([a, b, c, d])
    // Сужаем диапазон от кликнутого в сторону якоря.
    store.selectRangeTo(b!)
    expect(store.selectedModuleIds).toEqual([a, b])
  })

  it('selectAllModules selects everything; clearSelection empties it', () => {
    const store = setup()
    store.selectAllModules()
    expect(store.selectedModuleIds).toHaveLength(4)
    store.clearSelection()
    expect(store.selectedModuleIds).toEqual([])
    expect(store.currentModuleId).toBeNull()
  })

  it('deleteSelected removes all selected modules with their children in ONE undo step', () => {
    const store = setup()
    const [a, b, c, d] = ids(store)
    const childOfB = store.addModule(baseModule({ parentId: b! }))
    store.setSelection([a!, c!])
    store.deleteSelected()
    const remaining = ids(store)
    expect(remaining).toEqual([b, d, childOfB])
    // Отмена restores everything with a single undo.
    store.undo()
    expect(ids(store)).toHaveLength(5)
    expect(store.selectedModuleIds).toEqual([])
  })

  it('deleteSelected on empty selection is a no-op', () => {
    const store = setup()
    const before = store.project.modules
    store.deleteSelected()
    expect(store.project.modules).toHaveLength(4)
    expect(store.project.modules).toBe(before)
  })

  it('selection auto-prunes dead ids after module deletion', () => {
    const store = setup()
    const [a, b] = ids(store)
    store.setSelection([a!, b!])
    store.deleteModule(a!)
    expect(store.selectedModuleIds).toEqual([b])
  })

  it('moveModules moves the whole group preserving relative layout', () => {
    const store = setup()
    const [a, b] = ids(store)
    store.moveModules([
      { id: a!, position: { x: 100, y: 0, z: 0 } },
      { id: b!, position: { x: 900, y: 0, z: 0 } },
    ], 'move-group')
    const ma = store.project.modules.find(m => m.id === a)!
    const mb = store.project.modules.find(m => m.id === b)!
    expect(ma.position.x).toBe(100)
    expect(mb.position.x).toBe(900)
    // Один undo откатывает групповой сдвиг целиком.
    store.undo()
    expect(store.project.modules.find(m => m.id === a)!.position.x).toBe(0)
    expect(store.project.modules.find(m => m.id === b)!.position.x).toBe(0)
  })

  it('loadCloudProject prunes selection and current module', () => {
    const store = setup()
    const [a] = ids(store)
    store.setSelection([a!])
    store.loadCloudProject(
      {
        id: 'imported',
        name: 'Импорт',
        createdAt: 1,
        updatedAt: 2,
        modules: [],
        materials: [],
        hardware: [],
        parts: [],
      },
      'cloud-9',
    )
    expect(store.selectedModuleIds).toEqual([])
    expect(store.currentModuleId).toBeNull()
  })
})
