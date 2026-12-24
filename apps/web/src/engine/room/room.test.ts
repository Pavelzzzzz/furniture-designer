import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FLOOR_COLOR,
  DEFAULT_WALL_COLOR,
  defaultRoom,
  fitRoomToModules,
  lightingRig,
  placeModuleAtWall,
  sanitizeRoom,
  wallLength,
} from './room'

describe('room model', () => {
  it('default room is enabled, centered and has a back window + ceiling light', () => {
    const room = defaultRoom()
    expect(room.enabled).toBe(true)
    expect(room.width).toBe(5000)
    expect(room.depth).toBe(4000)
    expect(room.height).toBe(2700)
    expect(room.wallColor).toBe(DEFAULT_WALL_COLOR)
    expect(room.floorColor).toBe(DEFAULT_FLOOR_COLOR)
    expect(room.windows).toHaveLength(1)
    expect(room.windows[0]!.wall).toBe('back')
    expect(room.lights).toHaveLength(1)
    expect(room.lights[0]!.kind).toBe('ceiling')
  })

  it('sanitizeRoom falls back to defaults for legacy/malformed input', () => {
    const fallback = sanitizeRoom(undefined)
    expect(fallback.width).toBe(5000)
    expect(fallback.enabled).toBe(true)

    const room = sanitizeRoom({
      enabled: false,
      width: 999999,
      depth: 100,
      height: -5,
      wallColor: 'red',
      floorColor: '#112233',
      floorStyle: 'tile',
      lighting: 'evening',
      showCeiling: true,
      windows: [{ wall: 'left', offset: 100, width: 1000, height: 1200, sill: 800 }],
      doors: [{ wall: 'nope', offset: -10, width: 900, height: 2000, sill: 0 }],
      lights: [{ kind: 'led', x: 10, y: 99999, z: 0, intensity: 10 }],
    })
    expect(room.enabled).toBe(false)
    expect(room.width).toBe(20000)
    expect(room.depth).toBe(1500)
    expect(room.height).toBe(2200)
    expect(room.wallColor).toBe(DEFAULT_WALL_COLOR)
    expect(room.floorColor).toBe('#112233')
    expect(room.floorStyle).toBe('tile')
    expect(room.lighting).toBe('evening')
    expect(room.showCeiling).toBe(true)
    expect(room.windows).toHaveLength(1)
    expect(room.windows[0]!.wall).toBe('left')
    expect(room.doors[0]!.wall).toBe('back')
    expect(room.doors[0]!.offset).toBe(0)
    expect(room.lights[0]!.kind).toBe('led')
    expect(room.lights[0]!.y).toBe(2200)
    expect(room.lights[0]!.intensity).toBe(3)
  })

  it('fitRoomToModules wraps existing furniture with a margin', () => {
    const room = defaultRoom(5000, 4000, 2700)
    const fitted = fitRoomToModules([
      {
        position: { x: 1200, y: 0, z: 300 },
        dimensions: { width: 800, height: 2400, depth: 600 },
      },
      {
        position: { x: -1000, y: 0, z: -500 },
        dimensions: { width: 600, height: 850, depth: 600 },
      },
    ], room, 400)
    // max |x| = 1600 → 1600*2 + 800 = 4000
    expect(fitted.width).toBe(4000)
    // max |z| = 800 → 800*2 + 800 = 2400
    expect(fitted.depth).toBe(2400)
    // max height 2400 + 400 = 2800
    expect(fitted.height).toBe(2800)
    expect(fitted.windows).not.toBe(room.windows)
  })

  it('placeModuleAtWall puts modules against each wall facing inward', () => {
    const room = defaultRoom(4000, 3000, 2700)
    const mod = {
      position: { x: 0, y: 0, z: 500 },
      dimensions: { width: 800, height: 850, depth: 600 },
    }
    const back = placeModuleAtWall(mod, 'back', room)
    expect(back.position.z).toBe(-1500 + 300)
    expect(back.rotationY).toBe(0)

    const front = placeModuleAtWall(mod, 'front', room)
    expect(front.position.z).toBe(1500 - 300)
    expect(front.rotationY).toBe(180)

    const left = placeModuleAtWall(mod, 'left', room)
    expect(left.position.x).toBe(-2000 + 300)
    expect(left.rotationY).toBe(90)

    const right = placeModuleAtWall(mod, 'right', room)
    expect(right.position.x).toBe(2000 - 300)
    expect(right.rotationY).toBe(270)

    // Tangential coordinate is clamped inside the room walls.
    const clamped = placeModuleAtWall(
      { ...mod, position: { x: 9999, y: 0, z: 0 } },
      'back',
      room,
    )
    expect(clamped.position.x).toBe(2000 - 400)
  })

  it('lighting rig switches between day and evening', () => {
    const day = lightingRig('day')
    const evening = lightingRig('evening')
    expect(day.key).toBeGreaterThan(evening.key)
    expect(evening.windowColor).not.toBe(day.windowColor)
    expect(evening.roomLightScale).toBeGreaterThan(day.roomLightScale)
  })

  it('wallLength returns the axis length of a wall', () => {
    const room = defaultRoom(4000, 3000, 2700)
    expect(wallLength(room, 'back')).toBe(4000)
    expect(wallLength(room, 'left')).toBe(3000)
  })
})
