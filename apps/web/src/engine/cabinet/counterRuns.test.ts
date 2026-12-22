import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { buildCounterRuns, modulesInCounterRuns } from './counterRuns'
import { counterSlabThickness } from './visuals'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'base_cabinet',
    name: 'Тестовый модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 600, height: 850, depth: 560 },
    parameters: {},
    children: [],
    ...overrides,
  }
}

/** Base-модуль с левым краем в leftMm (центр по X сдвигается). */
function baseAt(leftMm: number, overrides: Partial<Module> = {}): Module {
  const w = overrides.dimensions?.width ?? 600
  return makeModule({
    position: { x: leftMm + w / 2, y: 0, z: 0 },
    ...overrides,
  })
}

describe('buildCounterRuns', () => {
  it('объединяет прилегающие базовые шкафы в один ряд', () => {
    // Регресс бага: раньше над каждым модулем рендерилась отдельная плита;
    // теперь ряд 0..1200 мм должен давать ОДИН контур шириной 1200 мм.
    const runs = buildCounterRuns([
      baseAt(0, { id: 'a' }),
      baseAt(600, { id: 'b' }),
    ])
    expect(runs).toHaveLength(1)
    expect(runs[0]!.moduleIds).toEqual(['a', 'b'])
    expect(runs[0]!.width).toBe(1200)
    expect(runs[0]!.centerX).toBe(600)
    expect(runs[0]!.depthMismatch).toBe(false)
  })

  it('не объединяет модули с большим зазором', () => {
    const runs = buildCounterRuns([
      baseAt(0, { id: 'a' }),
      baseAt(900, { id: 'b' }), // зазор 300 мм > допуска
    ])
    expect(runs).toHaveLength(2)
  })

  it('не объединяет модули с разной высотой верха', () => {
    const runs = buildCounterRuns([
      baseAt(0, { id: 'a' }),
      baseAt(600, { id: 'b', dimensions: { width: 600, height: 900, depth: 560 } }),
    ])
    expect(runs).toHaveLength(2)
  })

  it('объединяет ряд с разной глубиной, помечая рассогласование', () => {
    const runs = buildCounterRuns([
      baseAt(0, { id: 'a', dimensions: { width: 600, height: 850, depth: 560 } }),
      baseAt(600, { id: 'b', dimensions: { width: 600, height: 850, depth: 450 } }),
    ])
    expect(runs).toHaveLength(1)
    expect(runs[0]!.depth).toBe(560) // по максимальной глубине
    expect(runs[0]!.depthMismatch).toBe(true)
  })

  it('исключает технику и навесные модули, а также повёрнутые на 90°', () => {
    const runs = buildCounterRuns([
      baseAt(0, { id: 'a' }),
      baseAt(600, { id: 'fridge', type: 'appliance' }),
      baseAt(0, { id: 'wall', type: 'wall_cabinet', position: { x: 300, y: 1450, z: 0 } }),
      makeModule({
        id: 'rot',
        type: 'base_cabinet',
        rotation: { x: 0, y: 90, z: 0 },
        position: { x: 2000, y: 0, z: 0 },
      }),
    ])
    // TECH и wall не в рядах; 'a' и 'rot' разнесены — два отдельных ряда... но
    // 'a' (0..600) и 'rot' (центр 2000) не смежны, значит один ряд: только 'a'.
    expect(runs).toHaveLength(1)
    expect(runs[0]!.moduleIds).toEqual(['a'])
  })

  it('выравнивает плиту по заднему краю ряда', () => {
    const runs = buildCounterRuns([
      baseAt(0, { id: 'a', position: { x: 300, y: 0, z: 0 } }), // задний край -280
      baseAt(600, { id: 'b', position: { x: 900, y: 0, z: 50 } }), // задний край -230
    ])
    expect(runs).toHaveLength(1)
    expect(runs[0]!.centerZ).toBe(-280 + runs[0]!.depth / 2)
  })
})

describe('modulesInCounterRuns', () => {
  it('возвращает id модулей, покрытых единой плитой', () => {
    const ids = modulesInCounterRuns([
      baseAt(0, { id: 'a' }),
      baseAt(600, { id: 'b' }),
      baseAt(2000, { id: 'c' }),
    ])
    expect(ids.has('a')).toBe(true)
    expect(ids.has('b')).toBe(true)
    expect(ids.has('c')).toBe(true)
  })
})

describe('counterSlabThickness', () => {
  it('ограничивает толщину шестой частью высоты', () => {
    expect(counterSlabThickness(2400)).toBe(38) // 2400/6 = 400 → 38
    expect(counterSlabThickness(120)).toBe(20) // 120/6 = 20
    expect(counterSlabThickness(30)).toBe(12) // минимум
  })
})
