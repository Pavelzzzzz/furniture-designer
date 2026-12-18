import type { OpeningSpec } from '@/engine/animation/openings'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useAnimationStore } from './animation'

function spec(key: string): OpeningSpec {
  return {
    key,
    moduleId: key.split('#')[0]!,
    moduleName: 'Модуль',
    kind: 'hinge',
    label: 'Дверь',
    boxIndexes: [1],
  }
}

describe('animation store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('register seeds targets and values with 0 and prunes removed keys', () => {
    const store = useAnimationStore()
    store.register([spec('m1#0'), spec('m1#1'), spec('m2#0')])
    expect(store.specs).toHaveLength(3)
    expect(store.targets['m1#0']).toBe(0)
    expect(store.values['m1#0']).toBe(0)

    store.setTarget('m2#0', 0.5)
    store.setValue('m2#0', 0.25)
    store.register([spec('m1#0'), spec('m1#1')])
    expect(store.targets['m2#0']).toBeUndefined()
    expect(store.values['m2#0']).toBeUndefined()
    // Существующие цели сохраняются при повторной регистрации.
    store.setTarget('m1#0', 0.7)
    store.register([spec('m1#0'), spec('m1#1')])
    expect(store.targets['m1#0']).toBe(0.7)
  })

  it('setTarget and setAll clamp values to 0..1', () => {
    const store = useAnimationStore()
    store.register([spec('m1#0'), spec('m1#1')])
    store.setTarget('m1#0', 5)
    store.setTarget('m1#1', -3)
    expect(store.targets['m1#0']).toBe(1)
    expect(store.targets['m1#1']).toBe(0)
    store.setTarget('m1#0', Number.NaN)
    expect(store.targets['m1#0']).toBe(0)

    store.setAll(1.5)
    expect(store.targets['m1#0']).toBe(1)
    expect(store.targets['m1#1']).toBe(1)
    store.setAll(0)
    expect(store.targets['m1#0']).toBe(0)
    expect(store.targets['m1#1']).toBe(0)
  })

  it('setValue clamps and reset clears everything', () => {
    const store = useAnimationStore()
    store.register([spec('m1#0')])
    store.setTarget('m1#0', 0.4)
    store.setValue('m1#0', 2)
    expect(store.values['m1#0']).toBe(1)
    store.reset()
    expect(store.specs).toEqual([])
    expect(store.targets).toEqual({})
    expect(store.values).toEqual({})
  })
})
