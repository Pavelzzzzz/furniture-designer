import type { Module } from '@/engine/model/project'

/**
 * Magnetic snap radius (mm). Within it a dragged module edge/center locks
 * onto a neighbouring edge/center, the floor (y = 0) or the origin walls
 * (x = 0 / z = 0). Falls back to the regular grid outside this radius.
 */
export const MAGNET_THRESHOLD = 50

/** Axis-aligned box in store coordinates: x/z are centers, y is the bottom. */
export interface SnapBox {
  x: number
  y: number
  z: number
  width: number
  height: number
  depth: number
}

export interface MagnetAxes {
  x?: boolean
  y?: boolean
  z?: boolean
}

export interface MagnetResult {
  x: number
  y: number
  z: number
  snapped: { x: boolean, y: boolean, z: boolean }
}

export function toSnapBox(m: Pick<Module, 'position' | 'dimensions'>): SnapBox {
  return {
    x: m.position.x,
    y: m.position.y,
    z: m.position.z,
    width: m.dimensions.width,
    height: m.dimensions.height,
    depth: m.dimensions.depth,
  }
}

/** Smallest |delta| aligning any anchor to any target, or null if none fits. */
function bestDelta(
  anchors: readonly number[],
  targets: readonly number[],
  threshold: number,
): number | null {
  let best: number | null = null
  for (const a of anchors) {
    for (const t of targets) {
      const d = t - a
      if (
        Math.abs(d) <= threshold
        && (best === null || Math.abs(d) < Math.abs(best))
      ) {
        best = d
      }
    }
  }
  return best
}

/**
 * Magnetic snapping for a dragged module against other modules and the
 * origin planes (floor y = 0, walls x = 0 / z = 0). Per-axis independent:
 * enabled axes may snap to edge-to-edge, edge-to-center and center-to-center
 * alignments; disabled axes pass through untouched.
 *
 * Pure function — grid fallback is applied by the caller for axes that did
 * not magnetically snap (so a magnet always wins over the grid).
 */
export function magnetSnap(
  dragged: SnapBox,
  others: readonly SnapBox[],
  opts: { axes?: MagnetAxes, threshold?: number } = {},
): MagnetResult {
  const threshold = opts.threshold ?? MAGNET_THRESHOLD
  const axes = opts.axes ?? { x: true, y: true, z: true }
  const res: MagnetResult = {
    x: dragged.x,
    y: dragged.y,
    z: dragged.z,
    snapped: { x: false, y: false, z: false },
  }

  if (axes.x) {
    const targets: number[] = [0] // wall at X = 0
    for (const o of others)
      targets.push(o.x - o.width / 2, o.x + o.width / 2, o.x)
    const d = bestDelta(
      [dragged.x - dragged.width / 2, dragged.x + dragged.width / 2, dragged.x],
      targets,
      threshold,
    )
    if (d !== null) {
      res.x = dragged.x + d
      res.snapped.x = true
    }
  }

  if (axes.y) {
    const targets: number[] = [0] // floor at Y = 0
    for (const o of others)
      targets.push(o.y, o.y + o.height, o.y + o.height / 2)
    const d = bestDelta(
      [dragged.y, dragged.y + dragged.height, dragged.y + dragged.height / 2],
      targets,
      threshold,
    )
    if (d !== null) {
      res.y = dragged.y + d
      res.snapped.y = true
    }
  }

  if (axes.z) {
    const targets: number[] = [0] // wall at Z = 0
    for (const o of others)
      targets.push(o.z - o.depth / 2, o.z + o.depth / 2, o.z)
    const d = bestDelta(
      [dragged.z - dragged.depth / 2, dragged.z + dragged.depth / 2, dragged.z],
      targets,
      threshold,
    )
    if (d !== null) {
      res.z = dragged.z + d
      res.snapped.z = true
    }
  }

  return res
}
