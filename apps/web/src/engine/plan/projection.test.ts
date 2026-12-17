import { describe, expect, it } from 'vitest'
import { projectModule, unprojectPosition, viewBounds } from './projection'

const mod = {
  position: { x: 1000, y: 0, z: 500 },
  rotation: { x: 0, y: 0, z: 0 },
  dimensions: { width: 800, height: 2000, depth: 600 },
}

describe('projectModule', () => {
  it('maps the plan view to X/Z with inverted rotation', () => {
    const r = projectModule(
      { ...mod, rotation: { x: 0, y: 90, z: 0 } },
      'plan',
    )
    expect(r.cx).toBe(1000)
    expect(r.cy).toBe(500)
    expect(r.width).toBe(800)
    expect(r.height).toBe(600)
    expect(r.angle).toBe(-90)
  })

  it('maps the facade view to X/height with flipped screen Y', () => {
    const r = projectModule(mod, 'facade')
    expect(r.cx).toBe(1000)
    // rect center sits height/2 above the floor → screen Y = -(0 + 2000/2)
    expect(r.cy).toBe(-1000)
    expect(r.width).toBe(800)
    expect(r.height).toBe(2000)
    expect(r.angle).toBe(0)
  })

  it('projects a 90° rotated module to its depth in the facade view', () => {
    const r = projectModule(
      { ...mod, rotation: { x: 0, y: 90, z: 0 } },
      'facade',
    )
    expect(r.width).toBe(600)
    expect(r.height).toBe(2000)
  })

  it('maps the section view to Z/height', () => {
    const r = projectModule(mod, 'section')
    expect(r.cx).toBe(500)
    expect(r.cy).toBe(-1000)
    expect(r.width).toBe(600)
    expect(r.height).toBe(2000)
  })

  it('keeps elevation in the facade view', () => {
    const r = projectModule(
      { ...mod, position: { x: 1000, y: 400, z: 500 } },
      'facade',
    )
    expect(r.cy).toBe(-(400 + 1000))
  })
})

describe('unprojectPosition', () => {
  it('round-trips through the plan view', () => {
    const r = projectModule(mod, 'plan')
    const back = unprojectPosition(
      'plan',
      r.cx,
      r.cy,
      mod.dimensions,
      mod.position,
    )
    expect(back).toEqual(mod.position)
  })

  it('round-trips through the facade view (z preserved)', () => {
    const r = projectModule(mod, 'facade')
    const back = unprojectPosition(
      'facade',
      r.cx,
      r.cy,
      mod.dimensions,
      mod.position,
    )
    expect(back).toEqual(mod.position)
  })

  it('round-trips through the section view (x preserved)', () => {
    const r = projectModule(mod, 'section')
    const back = unprojectPosition(
      'section',
      r.cx,
      r.cy,
      mod.dimensions,
      mod.position,
    )
    expect(back).toEqual(mod.position)
  })
})

describe('viewBounds', () => {
  it('returns null for an empty project', () => {
    expect(viewBounds([], 'plan')).toBeNull()
  })

  it('frames all modules in the plan view', () => {
    const b = viewBounds([mod], 'plan')
    expect(b).toEqual({ minX: 600, maxX: 1400, minY: 200, maxY: 800 })
  })

  it('always includes the floor line in facade/section views', () => {
    // Module floats at y = 400 → its screen rect is above the floor (Y = 0)
    const floating = { ...mod, position: { x: 1000, y: 400, z: 500 } }
    const b = viewBounds([floating], 'facade')
    expect(b).not.toBeNull()
    expect(b!.maxY).toBe(0)
    expect(b!.minY).toBe(-2400)
  })
})
