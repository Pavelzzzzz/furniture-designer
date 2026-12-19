import type { ApplianceModel } from './catalog'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearImportedModels,
  getImportedModels,
  registerImportedModel,
  removeImportedModel,
} from './imported'

const STORAGE_KEY = 'furniture-imported-appliances'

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

function makeModel(id: string, price = 100): ApplianceModel {
  return {
    id,
    category: 'fridge',
    brand: 'Atlant',
    model: 'X1',
    name: `Модель ${id}`,
    dimensions: { width: 595, height: 1850, depth: 600 },
    finish: 'white',
    features: [],
    offers: [{
      storeId: '5element',
      storeName: '5element.by',
      price,
      currency: 'BYN',
      url: 'https://5element.by/products/1',
    }],
  }
}

beforeEach(() => {
  globalThis.localStorage = createStorageMock()
  clearImportedModels()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('реестр импортированных моделей', () => {
  it('registers and lists models', () => {
    registerImportedModel(makeModel('import:5element:a1'))
    registerImportedModel(makeModel('import:21vek:b2'))
    const list = getImportedModels()
    expect(list.map(m => m.id)).toEqual([
      'import:5element:a1',
      'import:21vek:b2',
    ])
  })

  it('returns a defensive copy (mutations do not affect the registry)', () => {
    registerImportedModel(makeModel('import:5element:a1'))
    const list = getImportedModels()
    list.push(makeModel('hack'))
    expect(getImportedModels()).toHaveLength(1)
  })

  it('replaces the entry when re-importing the same id', () => {
    registerImportedModel(makeModel('import:5element:a1', 100))
    registerImportedModel(makeModel('import:5element:a1', 200))
    const list = getImportedModels()
    expect(list).toHaveLength(1)
    expect(list[0]!.offers[0]!.price).toBe(200)
  })

  it('removes a model by id and reports unknown ids', () => {
    registerImportedModel(makeModel('import:5element:a1'))
    expect(removeImportedModel('import:5element:a1')).toBe(true)
    expect(removeImportedModel('missing')).toBe(false)
    expect(getImportedModels()).toHaveLength(0)
  })

  it('persists the registry to localStorage', () => {
    registerImportedModel(makeModel('import:5element:a1'))
    const raw = globalThis.localStorage.getItem(STORAGE_KEY)
    expect(raw).not.toBeNull()
    expect(JSON.parse(raw!)).toHaveLength(1)

    removeImportedModel('import:5element:a1')
    expect(JSON.parse(globalThis.localStorage.getItem(STORAGE_KEY)!)).toHaveLength(0)
  })

  it('loads a previously persisted registry on first access', async () => {
    const storage = createStorageMock()
    storage.setItem(STORAGE_KEY, JSON.stringify([makeModel('import:5element:persisted')]))
    globalThis.localStorage = storage

    vi.resetModules()
    const fresh = await import('./imported')
    expect(fresh.getImportedModels().map(m => m.id)).toEqual([
      'import:5element:persisted',
    ])
  })

  it('ignores corrupted storage content', async () => {
    const storage = createStorageMock()
    storage.setItem(STORAGE_KEY, '{not json')
    globalThis.localStorage = storage

    vi.resetModules()
    const fresh = await import('./imported')
    expect(fresh.getImportedModels()).toEqual([])
  })

  it('drops malformed records when loading persisted data', async () => {
    const storage = createStorageMock()
    storage.setItem(STORAGE_KEY, JSON.stringify([
      makeModel('ok'),
      { id: 'broken' },
      null,
    ]))
    globalThis.localStorage = storage

    vi.resetModules()
    const fresh = await import('./imported')
    expect(fresh.getImportedModels().map(m => m.id)).toEqual(['ok'])
  })
})
