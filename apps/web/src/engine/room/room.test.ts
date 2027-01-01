import type { RoomConfig } from './room'
import { describe, expect, it } from 'vitest'
import {
  clampRoomOpenings,
  DEFAULT_FLOOR_COLOR,
  DEFAULT_WALL_COLOR,
  defaultRoom,
  edgeLength,
  edgeSegment,
  fitRoomToModules,
  lightingRig,
  makeOutlinePreset,
  MAX_OUTLINE_POINTS,
  OUTLINE_PRESETS,
  outlineSignedArea,
  outlineSize,
  parseOutlineImport,
  placeModuleAtWall,
  remapOpeningToOutline,
  sanitizeOutline,
  sanitizeRoom,
  scaleOutline,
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

  it('sanitizeOutline validates, clamps and centers polygon points', () => {
    expect(sanitizeOutline(undefined)).toBeNull()
    expect(sanitizeOutline([{ x: 0, z: 0 }, { x: 1000, z: 0 }])).toBeNull()
    // Три точки на одной прямой — вырожденный контур нулевой площади.
    expect(sanitizeOutline([{ x: 'a', z: 0 }, { x: 0, z: 0 }, { x: 1000, z: 1000 }, { x: 2000, z: 2000 }]))
      .toBeNull()

    const centered = sanitizeOutline([
      { x: 1000, z: 2000 },
      { x: 3000, z: 2000 },
      { x: 3000, z: 5000 },
      { x: 1000, z: 5000 },
      { x: 1000, z: 2000 }, // замкнувшая запись первой вершины
    ])!
    expect(outlineSize(centered)).toEqual({ width: 2000, depth: 3000 })
    expect(centered[0]).toEqual({ x: -1000, z: -1500 })

    const total = MAX_OUTLINE_POINTS + 10
    const half = Math.ceil(total / 2)
    const huge = Array.from({ length: total }, (_, i) =>
      i < half ? { x: i * 100, z: 0 } : { x: (total - 1 - i) * 100, z: 4000 })
    expect(sanitizeOutline(huge)).toHaveLength(MAX_OUTLINE_POINTS)
  })

  it('sanitizeOutline rejects self-intersecting polygons and normalizes winding to CCW', () => {
    // «Бабочка»: самопересечение на диагоналях.
    const bowtie = sanitizeOutline([
      { x: 0, z: 0 },
      { x: 4000, z: 3000 },
      { x: 0, z: 3000 },
      { x: 4000, z: 0 },
    ])
    expect(bowtie).toBeNull()

    const cw = sanitizeOutline([
      { x: -2000, z: -1500 },
      { x: -2000, z: 1500 },
      { x: 2000, z: 1500 },
      { x: 2000, z: -1500 },
    ])!
    expect(outlineSignedArea(cw)).toBeGreaterThan(0)
    const canonical = makeOutlinePreset('rectangle', 4000, 3000)
    expect([...cw].sort((a, b) => a.x - b.x || a.z - b.z))
      .toEqual([...canonical].sort((a, b) => a.x - b.x || a.z - b.z))
  })

  it('remapOpeningToOutline follows the nearest edge when the outline changes', () => {
    const oldOutline = makeOutlinePreset('rectangle', 4000, 3000)
    const newOutline = makeOutlinePreset('lShape', 4000, 3000)
    const window = {
      id: 'w1',
      wall: 'back' as const,
      edge: 0,
      offset: 1400,
      width: 1200,
      height: 1500,
      sill: 850,
    }
    // Окно на задней (верхней по Z) стене остаётся на том же ребре L-контура.
    const same = remapOpeningToOutline(window, oldOutline, newOutline)
    expect(same.edge).toBe(0)
    expect(same.offset).toBe(1400)

    // Дверь на правой стене (edge 1) при переходе к L-форме смещается
    // на ближайшее ребро, а не остаётся на несуществующей прямой стене.
    const door = {
      id: 'd1',
      wall: 'right' as const,
      edge: 1,
      offset: 1050,
      width: 900,
      height: 2050,
      sill: 0,
    }
    const moved = remapOpeningToOutline(door, oldOutline, newOutline)
    expect(moved.edge).toBe(1)
    expect(moved.offset).toBeLessThanOrEqual(edgeLength(newOutline, moved.edge!) - moved.width)
  })

  it('sanitizeRoom derives dimensions from outline and clamps openings to edges', () => {
    const legacy = sanitizeRoom({ width: 4200, depth: 3100 })
    expect(legacy.outline).toBeNull()
    expect(legacy.width).toBe(4200)
    expect(legacy.depth).toBe(3100)

    const room = sanitizeRoom({
      width: 1000,
      depth: 1000,
      outline: [
        { x: 0, z: 0 },
        { x: 4000, z: 0 },
        { x: 4000, z: 2000 },
        { x: 0, z: 2000 },
      ],
      windows: [{ wall: 'back', edge: -5, offset: 9000, width: 1200, height: 1500, sill: 850 }],
      doors: [{ wall: 'back', edge: 1, offset: 9000, width: 900, height: 2050, sill: 0 }],
    })
    expect(room.outline).toHaveLength(4)
    expect(room.width).toBe(4000)
    expect(room.depth).toBe(2000)
    expect(room.windows[0]!.edge).toBe(0)
    expect(room.windows[0]!.offset).toBe(4000 - 1200)
    // Короткое ребро (2000 мм) ограничивает смещение двери.
    expect(room.doors[0]!.edge).toBe(1)
    expect(room.doors[0]!.offset).toBe(2000 - 900)
  })

  it('outline presets, segments and scaling keep geometry consistent', () => {
    for (const preset of OUTLINE_PRESETS) {
      const pts = makeOutlinePreset(preset, 6000, 4000)
      expect(pts.length).toBeGreaterThanOrEqual(3)
      expect(outlineSize(pts)).toEqual({ width: 6000, depth: 4000 })
    }
    const lShape = makeOutlinePreset('lShape', 6000, 4000)
    expect(lShape).toHaveLength(6)
    expect(edgeSegment(lShape, 0)).toEqual({ x1: -3000, z1: -2000, x2: 3000, z2: -2000 })
    expect(edgeLength(lShape, 0)).toBe(6000)
    expect(edgeSegment(lShape, 5)?.x2).toBe(-3000)
    expect(edgeSegment(lShape, 5)?.z2).toBe(-2000)

    const scaled = scaleOutline(lShape, 8000, 5000)
    expect(outlineSize(scaled)).toEqual({ width: 8000, depth: 5000 })
  })

  it('parseOutlineImport reads CSV, TSV and JSON points and rejects invalid text', () => {
    const csv = parseOutlineImport('x,z\n0,0\n4000,0\n4000,2000\n0,2000')
    expect(csv).toEqual(makeOutlinePreset('rectangle', 4000, 2000))
    const tsv = parseOutlineImport('0\t0\n3000\t0\n3000\t1000\n0\t1000')
    expect(outlineSize(tsv)).toEqual({ width: 3000, depth: 1000 })
    const json = parseOutlineImport('[{"x":0,"z":0},{"x":4000,"z":0},{"x":4000,"z":2000},{"x":0,"z":2000}]')
    expect(json).toEqual(makeOutlinePreset('rectangle', 4000, 2000))
    const arrays = parseOutlineImport('[[0,0],[5000,0],[5000,3000],[0,3000]]')
    expect(outlineSize(arrays)).toEqual({ width: 5000, depth: 3000 })
    expect(parseOutlineImport('')).toBeNull()
    expect(parseOutlineImport('not a plan')).toBeNull()
    expect(parseOutlineImport('[1,2,3]')).toBeNull()
  })

  it('clampRoomOpenings adapts windows/doors to outline edges and rectangular walls', () => {
    const base = defaultRoom(4000, 3000)
    const polygon: RoomConfig = {
      ...base,
      outline: makeOutlinePreset('lShape', 4000, 3000),
      windows: [{ id: 'w', wall: 'back', edge: 1, offset: 5000, width: 1200, height: 1500, sill: 850 }],
    }
    const clamped = clampRoomOpenings(polygon)
    expect(clamped.windows[0]!.edge).toBe(1)
    expect(clamped.windows[0]!.offset).toBe(edgeLength(polygon.outline, 1) - 1200)

    const rect = clampRoomOpenings({ ...polygon, outline: null })
    expect(rect.windows[0]!.edge).toBeUndefined()
    expect(rect.windows[0]!.offset).toBe(4000 - 1200)
  })

  it('fitRoomToModules scales a custom outline to the fitted dimensions', () => {
    const room = {
      ...defaultRoom(),
      outline: makeOutlinePreset('lShape', 5000, 4000),
    }
    const fitted = fitRoomToModules([
      {
        position: { x: 1200, y: 0, z: 300 },
        dimensions: { width: 800, height: 2400, depth: 600 },
      },
    ], room, 400)
    expect(fitted.outline).not.toBeNull()
    expect(outlineSize(fitted.outline)).toEqual({ width: fitted.width, depth: fitted.depth })
  })
})
