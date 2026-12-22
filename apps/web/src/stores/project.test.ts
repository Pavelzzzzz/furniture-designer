import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
    expect(store.project.parts).toHaveLength(count)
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

  it('mutations schedule a debounced cloud autosave', () => {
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
