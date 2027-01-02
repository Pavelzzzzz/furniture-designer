import type { HardwareItem, Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { selectAllHardware, selectHardwareForModule } from './selector'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'base_cabinet',
    name: 'Модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 600, height: 720, depth: 600 },
    parameters: { thickness: 16, shelfCount: 1, doorCount: 2 },
    children: [],
    ...overrides,
  }
}

const catalog: HardwareItem[] = [
  {
    id: 'conf',
    name: 'Конфирмат 7×50мм',
    category: 'connector',
    brand: 'generic',
    article: 'CONF-7x50',
    specs: {},
    price: 2,
    priceCurrency: 'BYN',
    compatibleWith: ['cabinet', 'base_cabinet', 'wall_cabinet'],
  },
  {
    id: 'ecc',
    name: 'Экцентрик 15мм',
    category: 'connector',
    brand: 'generic',
    article: 'ECC-15',
    specs: {},
    price: 3,
    priceCurrency: 'BYN',
    compatibleWith: ['cabinet', 'base_cabinet', 'wall_cabinet'],
  },
]

describe('selectHardwareForModule — крепеж из структурного движка', () => {
  it('counts confirmats by joint depth instead of a flat estimate', () => {
    // Глубина 600 → 4 конфирмата на соединение × 4 соединения = 16 (было 8).
    const hw = selectHardwareForModule(makeModule(), catalog)
    expect(hw.find(h => h.item.article === 'CONF-7x50')?.quantity).toBe(16)
  })

  it('adds eccentrics only for tall cabinets', () => {
    // base_cabinet: эксцентриков нет.
    const base = selectHardwareForModule(makeModule(), catalog)
    expect(base.find(h => h.item.article === 'ECC-15')).toBeUndefined()

    // cabinet: 4 эксцентрика на съёмные соединения.
    const tall = selectHardwareForModule(
      makeModule({ type: 'cabinet', dimensions: { width: 600, height: 2200, depth: 300 } }),
      catalog,
    )
    expect(tall.find(h => h.item.article === 'CONF-7x50')?.quantity).toBe(8) // 2 на соединение
    expect(tall.find(h => h.item.article === 'ECC-15')?.quantity).toBe(4)
  })

  it('selects no connectors for custom modules and appliances', () => {
    const custom = selectHardwareForModule(makeModule({ type: 'custom' }), catalog)
    expect(custom.filter(h => h.item.category === 'connector')).toEqual([])
  })
})

describe('выбор модели фурнитуры', () => {
  const hinges: HardwareItem[] = [
    {
      id: 'blum-hinge',
      name: 'Петля Blum',
      category: 'hinge',
      brand: 'blum',
      article: 'BLUM-110',
      specs: {},
      price: 5,
      priceCurrency: 'EUR',
      compatibleWith: ['door_swing'],
    },
    {
      id: 'hettich-hinge',
      name: 'Петля Hettich',
      category: 'hinge',
      brand: 'hettich',
      article: 'HET-110',
      specs: {},
      price: 4,
      priceCurrency: 'EUR',
      compatibleWith: ['door_swing'],
    },
  ]

  it('использует выбранную модель вместо первой позиции каталога', () => {
    const hw = selectHardwareForModule(makeModule(), hinges, { hinge: 'hettich-hinge' })
    const hinge = hw.find(h => h.item.category === 'hinge')
    expect(hinge?.item.id).toBe('hettich-hinge')
    expect(hinge?.quantity).toBe(4)
  })

  it('возвращается к совместимой позиции, если выбранная модель не подходит', () => {
    const incompatible: HardwareItem = {
      ...hinges[1]!,
      id: 'lift-only',
      category: 'lift_system',
    }
    const hw = selectHardwareForModule(makeModule(), hinges, { hinge: incompatible.id })
    expect(hw.find(h => h.item.category === 'hinge')?.item.id).toBe('blum-hinge')
  })
})

describe('selectAllHardware', () => {
  it('aggregates quantities across modules by article', () => {
    const rows = selectAllHardware(
      [makeModule({ id: 'a' }), makeModule({ id: 'b', type: 'cabinet', dimensions: { width: 600, height: 2200, depth: 300 } })],
      catalog,
    )
    const conf = rows.find(r => r.item.article === 'CONF-7x50')!
    expect(conf.quantity).toBe(16 + 8)
    expect(rows.find(r => r.item.article === 'ECC-15')!.quantity).toBe(4)
  })
})
