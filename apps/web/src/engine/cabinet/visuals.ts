import type { Module } from '@/stores/project'
import { paramNum } from '@/utils/params'

/** Semantic material role of a rendered box. */
export type VisualRole = 'body' | 'back' | 'front' | 'handle'

/**
 * Axis-aligned box in module-local coordinates (mm).
 * The origin is the center of the module bounding box, so x is right,
 * y is up and z is toward the viewer (front of the cabinet).
 */
export interface VisualBox {
  x: number
  y: number
  z: number
  width: number
  height: number
  depth: number
  role: VisualRole
}

type VisualModule = Pick<Module, 'type' | 'dimensions' | 'parameters'>

function safeDim(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function box(
  role: VisualRole,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
): VisualBox {
  return { x, y, z, width, height, depth, role }
}

/** Carcass cabinet: side panels, top/bottom, back, optional shelves and doors. */
function cabinetBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 800)
  const h = safeDim(mod.dimensions.height, 2400)
  const d = safeDim(mod.dimensions.depth, 600)
  const params = mod.parameters

  // Panel thickness never exceeds a quarter of the smallest dimension.
  const t = Math.min(
    Math.max(paramNum(params.thickness, 16), 1),
    w / 4,
    h / 4,
    d / 4,
  )
  const backT = Math.min(Math.max(paramNum(params.backThickness, 3), 0), d / 8)
  const doorCount = Math.max(0, Math.round(paramNum(params.doorCount, 0)))
  const shelfCount = Math.max(0, Math.round(paramNum(params.shelfCount, 0)))

  // Doors occupy the front part of the bounding box.
  const doorT = doorCount > 0 ? Math.min(18, d / 4) : 0
  const carcassD = d - doorT
  const carcassZ = -doorT / 2
  const innerW = Math.max(w - 2 * t, 1)
  const innerH = Math.max(h - 2 * t, 1)
  const boxes: VisualBox[] = []

  // Side panels
  boxes.push(box('body', -(w / 2 - t / 2), 0, carcassZ, t, h, carcassD))
  boxes.push(box('body', w / 2 - t / 2, 0, carcassZ, t, h, carcassD))
  // Top and bottom
  boxes.push(box('body', 0, h / 2 - t / 2, carcassZ, innerW, t, carcassD))
  boxes.push(box('body', 0, -(h / 2 - t / 2), carcassZ, innerW, t, carcassD))
  // Back panel (inset between sides and top/bottom to avoid coplanar faces)
  if (backT > 0)
    boxes.push(box('back', 0, 0, -d / 2 + backT / 2, innerW, innerH, backT))

  // Shelves evenly spaced in the inner height
  if (shelfCount > 0 && innerH > t) {
    const shelfD = Math.max(carcassD - backT, 1)
    const shelfZ = carcassZ - backT / 2
    for (let i = 1; i <= shelfCount; i++) {
      const y = -h / 2 + t + (innerH * i) / (shelfCount + 1)
      boxes.push(box('body', 0, y, shelfZ, innerW, t, shelfD))
    }
  }

  // Front doors + handles on the free edge
  if (doorCount > 0) {
    const gap = 2
    const doorW = Math.max((w - gap * (doorCount - 1)) / doorCount, 1)
    const doorZ = d / 2 - doorT / 2
    const handleW = Math.max(Math.min(12, doorW / 5), 4)
    const handleH = Math.max(Math.min(140, h * 0.08), 20)
    const handleD = Math.max(Math.min(16, d / 12), 4)
    const handleZ = doorZ + doorT / 2 + handleD / 2
    for (let i = 0; i < doorCount; i++) {
      const cx = -w / 2 + doorW / 2 + i * (doorW + gap)
      boxes.push(box('front', cx, 0, doorZ, doorW, h, doorT))
      // Two doors meet in the middle: handles sit on their meeting edges.
      const side = doorCount > 1 && i % 2 === 1 ? -1 : 1
      const hx = cx + side * Math.max(doorW / 2 - Math.min(50, doorW / 4), 0)
      boxes.push(box('handle', hx, 0, handleZ, handleW, handleH, handleD))
    }
  }

  return boxes
}

/** Drawer: front panel with handle and an open-top box behind it. */
function drawerBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 600)
  const h = safeDim(mod.dimensions.height, 200)
  const d = safeDim(mod.dimensions.depth, 500)
  const t = Math.min(
    Math.max(paramNum(mod.parameters.thickness, 16), 1),
    w / 4,
    h / 4,
    d / 4,
  )

  const frontT = Math.min(18, d / 4)
  const wallT = Math.max(6, t * 0.6)
  const bottomT = Math.max(4, wallT * 0.5)
  const innerW = Math.max(w - 2 * wallT, 1)
  const bodyH = Math.max(Math.min(h * 0.75, h - 2 * wallT), wallT)
  const bodyD = Math.max(d - frontT, 1)
  const bodyZ = -frontT / 2
  const boxes: VisualBox[] = []

  // Front panel
  boxes.push(box('front', 0, 0, d / 2 - frontT / 2, w, h, frontT))
  // Drawer box: bottom, sides and back
  boxes.push(
    box('body', 0, -bodyH / 2 + bottomT / 2, bodyZ, innerW, bottomT, bodyD),
  )
  boxes.push(box('body', -(w / 2 - wallT / 2), 0, bodyZ, wallT, bodyH, bodyD))
  boxes.push(box('body', w / 2 - wallT / 2, 0, bodyZ, wallT, bodyH, bodyD))
  boxes.push(box('body', 0, 0, -d / 2 + wallT / 2, innerW, bodyH, wallT))
  // Handle near the top edge of the front
  const handleW = Math.max(Math.min(w * 0.4, 200), 20)
  const handleH = Math.max(Math.min(h * 0.1, 16), 4)
  const handleD = 16
  boxes.push(
    box(
      'handle',
      0,
      h / 2 - Math.min(40, h / 4),
      d / 2 + handleD / 2,
      handleW,
      handleH,
      handleD,
    ),
  )

  return boxes
}

/** Shelf: a single horizontal board matching the module bounds. */
function shelfBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 800)
  const h = safeDim(mod.dimensions.height, 18)
  const d = safeDim(mod.dimensions.depth, 300)
  return [box('body', 0, 0, 0, w, h, d)]
}

/** Hinged door: thin panel with a vertical handle on the latch side. */
function doorSwingBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 600)
  const h = safeDim(mod.dimensions.height, 2000)
  const d = safeDim(mod.dimensions.depth, 20)
  const handleW = Math.max(Math.min(14, w / 8), 4)
  const handleH = Math.max(Math.min(160, h * 0.1), 30)
  const handleD = Math.max(Math.min(d * 0.8, 16), 4)
  const hx = w / 2 - Math.max(Math.min(60, w / 4), handleW / 2)
  return [
    box('front', 0, 0, 0, w, h, d),
    box('handle', hx, 0, d / 2 + handleD / 2, handleW, handleH, handleD),
  ]
}

/** Sliding door: two overlapping leaves on separate tracks, track and handles. */
function doorSlidingBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 1200)
  const h = safeDim(mod.dimensions.height, 2400)
  const d = safeDim(mod.dimensions.depth, 40)

  const overlap = Math.min(40, w / 8)
  const leafW = w / 2 + overlap / 2
  const leafT = Math.max(Math.min(d / 2, 18), 4)
  const leafZ = Math.max(d / 4, leafT / 2)
  const centerOffset = w / 4 - overlap / 4
  const handleW = Math.max(Math.min(12, leafW / 5), 4)
  const handleH = Math.max(Math.min(160, h * 0.08), 30)
  const handleD = Math.max(Math.min(d / 4, 14), 4)

  return [
    // Leaves sit on the front/back halves of the bounding box
    box('front', -centerOffset, 0, leafZ, leafW, h, leafT),
    box('front', centerOffset, 0, -leafZ, leafW, h, leafT),
    // Bottom track
    box('handle', 0, -h / 2 + 8, 0, w, 10, d),
    // Handles near the meeting edges
    box(
      'handle',
      -overlap / 2 - handleW,
      0,
      leafZ + leafT / 2 + handleD / 2,
      handleW,
      handleH,
      handleD,
    ),
    box(
      'handle',
      overlap / 2 + handleW,
      0,
      -leafZ - leafT / 2 - handleD / 2,
      handleW,
      handleH,
      handleD,
    ),
  ]
}

/**
 * Build the composed 3D representation of a module as local boxes:
 * cabinets get a carcass with shelves and doors, a drawer gets a front and
 * an open box, a shelf is a single board, and doors are thin panels.
 */
export function buildModuleVisuals(mod: VisualModule): VisualBox[] {
  switch (mod.type) {
    case 'cabinet':
    case 'base_cabinet':
    case 'wall_cabinet':
    case 'corner_cabinet':
      return cabinetBoxes(mod)
    case 'drawer':
      return drawerBoxes(mod)
    case 'shelf':
      return shelfBoxes(mod)
    case 'door_swing':
      return doorSwingBoxes(mod)
    case 'door_sliding':
      return doorSlidingBoxes(mod)
    default: {
      const w = safeDim(mod.dimensions.width, 800)
      const h = safeDim(mod.dimensions.height, 2400)
      const d = safeDim(mod.dimensions.depth, 600)
      return [box('body', 0, 0, 0, w, h, d)]
    }
  }
}

/**
 * Cheap change key for the visual geometry: rebuilding meshes is only needed
 * when the type, dimensions or the parameters that drive the layout change.
 */
export function visualKey(mod: VisualModule): string {
  const { width, height, depth } = mod.dimensions
  const p = mod.parameters
  return [
    mod.type,
    `${width}x${height}x${depth}`,
    paramNum(p.thickness, 16),
    paramNum(p.backThickness, 3),
    paramNum(p.shelfCount, 0),
    paramNum(p.doorCount, 0),
  ].join('|')
}
