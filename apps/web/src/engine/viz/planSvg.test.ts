import { describe, expect, it } from 'vitest'
import { defaultRoom, makeOutlinePreset } from '@/engine/room/room'
import { moduleFootprint, planSvg } from './planSvg'

describe('planSvg', () => {
  it('moduleFootprint swaps width/depth for 90/270 rotations', () => {
    const mod = {
      position: { x: 100, y: 0, z: 200 },
      dimensions: { width: 800, height: 850, depth: 600 },
      rotation: { x: 0, y: 90, z: 0 },
    }
    expect(moduleFootprint(mod)).toEqual({ x: 100, z: 200, width: 600, depth: 800 })
    expect(moduleFootprint({ ...mod, rotation: { x: 0, y: 180, z: 0 } }))
      .toEqual({ x: 100, z: 200, width: 800, depth: 600 })
    expect(moduleFootprint({ ...mod, rotation: { x: 0, y: 270, z: 0 } }))
      .toEqual({ x: 100, z: 200, width: 600, depth: 800 })
  })

  it('renders room outline, openings, modules and dimension labels', () => {
    const room = defaultRoom(5000, 4000, 2700)
    room.doors = [{
      id: 'd1',
      wall: 'front',
      offset: 2000,
      width: 900,
      height: 2050,
      sill: 0,
    }]
    const svg = planSvg(room, [
      {
        number: 1,
        name: 'Шкаф 1',
        type: 'cabinet',
        position: { x: 0, y: 0, z: 0 },
        dimensions: { width: 800, height: 2400, depth: 600 },
        rotation: { x: 0, y: 0, z: 0 },
      },
    ])
    expect(svg).toContain('<svg')
    expect(svg).toContain('5000 мм')
    expect(svg).toContain('4000 мм')
    expect(svg).toContain('М1 Шкаф 1')
    expect(svg).toContain('мебели: 1')
    // window (blue) and door (amber) markers are both present
    expect(svg).toContain('#38bdf8')
    expect(svg).toContain('#f59e0b')
  })

  it('handles an empty room without crashing', () => {
    const svg = planSvg(defaultRoom(), [])
    expect(svg).toContain('мебели: 0')
  })

  it('draws a custom outline and edge-bound openings', () => {
    const room = defaultRoom(6000, 4000)
    room.outline = makeOutlinePreset('lShape', 6000, 4000)
    room.windows = [{
      id: 'w1',
      wall: 'back',
      edge: 2,
      offset: 100,
      width: 1200,
      height: 1500,
      sill: 850,
    }]
    room.doors = [{
      id: 'd1',
      wall: 'back',
      edge: 1,
      offset: 200,
      width: 900,
      height: 2050,
      sill: 0,
    }]
    const svg = planSvg(room, [])
    expect(svg).toContain('<polygon')
    expect(svg).not.toContain('<rect')
    expect(svg).toContain('#38bdf8')
    expect(svg).toContain('#f59e0b')
    expect(svg).toContain('6000 мм')
    expect(svg).toContain('4000 мм')
  })
})
