export type PlanViewMode = 'plan' | 'facade' | 'section'

/** Minimal shape needed to project a module into a 2D view. */
export interface Projectable {
  position: { x: number, y: number, z: number }
  rotation: { x: number, y: number, z: number }
  dimensions: { width: number, height: number, depth: number }
}

export interface ProjectedRect {
  /** Center X in fabric coordinates (mm). */
  cx: number
  /** Center Y in fabric coordinates (mm, grows downward). */
  cy: number
  width: number
  height: number
  /** Rotation in fabric degrees (only used in the plan view). */
  angle: number
}

const DEG = Math.PI / 180

/**
 * Project a module into the given 2D view.
 *
 * - plan:    top view — X → right, Z → down, module rotation preserved.
 * - facade:  front view — X → right, Y (elevation) → up; fabric Y grows
 *            downward so the screen Y is negated. A module rotated about Y
 *            projects to its axis-aligned silhouette (width×cos + depth×sin).
 * - section: side view — Z → right, Y → up, same elevation mapping.
 */
export function projectModule(
  m: Projectable,
  mode: PlanViewMode,
): ProjectedRect {
  const { width, height, depth } = m.dimensions
  if (mode === 'plan') {
    return {
      cx: m.position.x,
      cy: m.position.z,
      width,
      height: depth,
      angle: -m.rotation.y,
    }
  }
  // position.y is the elevation of the module bottom; the rect center sits at
  // height / 2 above it, mirrored into fabric's downward-growing Y axis.
  const cy = -(m.position.y + height / 2)
  const a = m.rotation.y * DEG
  const cos = Math.abs(Math.cos(a))
  const sin = Math.abs(Math.sin(a))
  if (mode === 'facade') {
    return {
      cx: m.position.x,
      cy,
      width: width * cos + depth * sin,
      height,
      angle: 0,
    }
  }
  return {
    cx: m.position.z,
    cy,
    width: depth * cos + width * sin,
    height,
    angle: 0,
  }
}

/**
 * Inverse of {@link projectModule}: map a fabric rect center back to a module
 * position. Axes not present in the view keep their current value.
 */
export function unprojectPosition(
  mode: PlanViewMode,
  cx: number,
  cy: number,
  dims: Projectable['dimensions'],
  current: Projectable['position'],
): Projectable['position'] {
  if (mode === 'plan')
    return { ...current, x: cx, z: cy }
  const y = -cy - dims.height / 2
  if (mode === 'facade')
    return { ...current, x: cx, y }
  return { ...current, z: cx, y }
}

export interface ViewBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/**
 * Screen-space bounds of all modules in the given view (mm).
 * Facade/section bounds always include the floor line (screen Y = 0).
 * Returns null when there is nothing to frame.
 */
export function viewBounds(
  modules: readonly Projectable[],
  mode: PlanViewMode,
): ViewBounds | null {
  if (modules.length === 0)
    return null
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const m of modules) {
    const r = projectModule(m, mode)
    minX = Math.min(minX, r.cx - r.width / 2)
    maxX = Math.max(maxX, r.cx + r.width / 2)
    minY = Math.min(minY, r.cy - r.height / 2)
    maxY = Math.max(maxY, r.cy + r.height / 2)
  }
  if (mode !== 'plan') {
    // Keep the floor in frame so elevation reads correctly.
    minY = Math.min(minY, 0)
    maxY = Math.max(maxY, 0)
  }
  return { minX, maxX, minY, maxY }
}
