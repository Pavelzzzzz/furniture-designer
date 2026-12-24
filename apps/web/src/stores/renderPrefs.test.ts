import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { defaultRenderPrefs, useRenderPrefsStore } from './renderPrefs'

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

describe('render prefs store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    globalThis.localStorage = createStorageMock()
  })

  it('starts with defaults and persists changes', async () => {
    const store = useRenderPrefsStore()
    expect(store.prefs).toEqual(defaultRenderPrefs())
    store.setPref('bloom', true)
    store.setPref('toneMapping', 'reinhard')
    await nextTick()
    expect(store.prefs.bloom).toBe(true)
    expect(store.prefs.toneMapping).toBe('reinhard')
    const saved = JSON.parse(localStorage.getItem('furniture-render-prefs') ?? '{}')
    expect(saved.bloom).toBe(true)
    expect(saved.toneMapping).toBe('reinhard')
  })

  it('reset restores defaults', () => {
    const store = useRenderPrefsStore()
    store.setPref('wireframe', true)
    store.reset()
    expect(store.prefs).toEqual(defaultRenderPrefs())
  })

  it('ignores malformed persisted values', () => {
    localStorage.setItem('furniture-render-prefs', JSON.stringify({
      toneMapping: 'crazy',
      resolution: '8x',
      showRoom: false,
    }))
    const store = useRenderPrefsStore()
    expect(store.prefs.toneMapping).toBe('aces')
    expect(store.prefs.resolution).toBe('auto')
    expect(store.prefs.showRoom).toBe(false)
  })
})
