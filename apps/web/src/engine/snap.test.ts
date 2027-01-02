import { describe, expect, it } from 'vitest'
import { MAGNET_THRESHOLD, magnetSnap, toSnapBox } from './snap'

const base = { x: 0, y: 0, z: 0, width: 800, height: 2000, depth: 600 }

describe('magnetSnap', () => {
  it('snaps the dragged left edge onto a neighbour right edge', () => {
    // Neighbour: center 1000, width 800 → right edge at 1400.
    const neighbour = { ...base, x: 1000 }
    // Dragged center 1460 → left edge 1060, 60 mm off… widen to within threshold.
    const dragged = { ...base, x: 1440 } // left edge 1040 → 40 mm gap
    const r = magnetSnap(dragged, [neighbour], { axes: { x: true } })
    expect(r.snapped.x).toBe(true)
    expect(r.x).toBe(1400) // left edge lands exactly on the neighbour's right edge
  })

  it('ignores neighbours beyond the threshold', () => {
    const neighbour = { ...base, x: 1000 }
    const dragged = { ...base, x: 3000 } // far away
    const r = magnetSnap(dragged, [neighbour], { axes: { x: true } })
    expect(r.snapped.x).toBe(false)
    expect(r.x).toBe(3000)
  })

  it('snaps to the floor (y = 0) from above', () => {
    const r = magnetSnap({ ...base, y: 30 }, [], { axes: { y: true } })
    expect(r.snapped.y).toBe(true)
    expect(r.y).toBe(0)
  })

  it('snaps to the origin walls x=0 / z=0 even with no neighbours', () => {
    // Групповое перетаскивание игнорирует выделенные модули: список соседей пуст.
    const r = magnetSnap({ ...base, x: 420, z: -320 }, [], { axes: { x: true, z: true } })
    expect(r.snapped).toEqual({ x: true, y: false, z: true })
    expect(r.x).toBe(400) // левый край 20 → 0
    expect(r.z).toBe(-300) // передний край -20 → 0
  })

  it('snaps centers to centres', () => {
    const neighbour = { ...base, x: 1000 }
    const dragged = { ...base, x: 1030 } // center 30 mm off
    const r = magnetSnap(dragged, [neighbour], { axes: { x: true } })
    expect(r.snapped.x).toBe(true)
    expect(r.x).toBe(1000)
  })

  it('only touches the enabled axes', () => {
    const neighbour = { ...base, x: 1000, z: 1000 }
    const dragged = { ...base, x: 1440, z: 1040 }
    const r = magnetSnap(dragged, [neighbour], { axes: { x: true } })
    expect(r.snapped.x).toBe(true)
    expect(r.snapped.z).toBe(false)
    expect(r.z).toBe(1040) // untouched — grid fallback is the caller's job
  })

  it('falls back to the original position when nothing is near', () => {
    const r = magnetSnap({ ...base, x: 7777, y: 300, z: 5000 }, [], {
      axes: { x: true, y: true, z: true },
    })
    // Only the origin planes are candidates; everything is far from them.
    expect(r.x).toBe(7777)
    expect(r.y).toBe(300)
    expect(r.z).toBe(5000)
    expect(r.snapped).toEqual({ x: false, y: false, z: false })
  })

  it('exposes a threshold of 50 mm', () => {
    expect(MAGNET_THRESHOLD).toBe(50)
  })
})

describe('toSnapBox', () => {
  it('flattens store coordinates', () => {
    const box = toSnapBox({
      position: { x: 1, y: 2, z: 3 },
      dimensions: { width: 4, height: 5, depth: 6 },
    })
    expect(box).toEqual({ x: 1, y: 2, z: 3, width: 4, height: 5, depth: 6 })
  })
})
