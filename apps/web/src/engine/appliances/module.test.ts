import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import {
  APPLIANCE_CATALOG,
  APPLIANCE_ELEVATION,
  applianceById,
  appliancePrice,
} from './catalog'
import { applianceToModule } from './module'

function existingModule(x: number, width: number): Module {
  return {
    id: 'm1',
    number: 1,
    type: 'base_cabinet',
    name: 'Тумба',
    position: { x, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width, height: 850, depth: 600 },
    parameters: {},
    children: [],
  }
}

describe('applianceToModule', () => {
  it('builds an appliance module from a catalog model', () => {
    const model = applianceById('bosch-hbf014br0m')!
    const mod = applianceToModule(model)

    expect(mod.type).toBe('appliance')
    expect(mod.name).toBe(model.name)
    expect(mod.dimensions).toEqual(model.dimensions)
    expect(mod.rotation).toEqual({ x: 0, y: 0, z: 0 })
    expect(mod.position).toEqual({
      x: model.dimensions.width / 2,
      y: APPLIANCE_ELEVATION.oven,
      z: 0,
    })
    expect(mod.parameters).toMatchObject({
      category: 'oven',
      applianceId: model.id,
      brand: 'Bosch',
      modelCode: 'HBF014BR0M',
      finish: 'black',
      price: appliancePrice(model),
      currency: 'BYN',
      powerW: 2990,
    })
    expect(mod.children).toEqual([])
  })

  it('places a new appliance to the right of existing modules', () => {
    const model = applianceById('samsung-rb34t602eww')!
    const mod = applianceToModule(model, [
      existingModule(400, 800),
      existingModule(2000, 1000),
    ])
    // Правый край существующих = 2000 + 500 = 2500
    expect(mod.position.x).toBe(2500 + model.dimensions.width / 2)
    expect(mod.position.x - mod.dimensions.width / 2).toBe(2500)
    expect(mod.position.y).toBe(0)
  })

  it('uses category elevation for every catalog model', () => {
    for (const model of APPLIANCE_CATALOG) {
      const mod = applianceToModule(model)
      expect(mod.position.y).toBe(APPLIANCE_ELEVATION[model.category])
      expect(mod.type).toBe('appliance')
    }
  })
})
