import type { StandardsProvider } from '@/engine/standards/provider'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import { useStandardsStore } from './standards'

describe('standards store', () => {
  it('uses static fixtures by default and accepts a provider swap', () => {
    setActivePinia(createPinia())
    const store = useStandardsStore()
    expect(store.structural.shelfBaseLoadKgPerM).toBe(30)
    expect(store.ergonomics.worktopMinMm).toBe(850)

    const custom: StandardsProvider = {
      structural: () => ({
        shelfBaseLoadKgPerM: 40,
        shelfLoadByModuleType: {},
        shelfSpanPresets: [{ minThicknessMm: 0, maxSpanMm: 800 }],
        defaultThicknessMm: 18,
      }),
      ergonomics: () => ({
        worktopMinMm: 860,
        worktopMaxMm: 900,
        passageMinMm: 950,
      }),
    }
    store.setProvider(custom)
    expect(store.provider).toBe(custom)
    expect(store.structural.shelfBaseLoadKgPerM).toBe(40)
    expect(store.ergonomics.passageMinMm).toBe(950)
  })
})
