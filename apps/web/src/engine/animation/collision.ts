import type { Module } from '@/engine/model/project'
import { buildModuleVisuals } from '@/engine/cabinet/visuals'
import { applyOpening, collectModuleOpenings } from './openings'

/**
 * Детекция коллизий подвижных элементов (открытые двери, выдвинутые ящики)
 * с корпусами других модулей и между собой.
 *
 * В плане каждый элемент — ориентированный прямоугольник (OBB), проверяется
 * разделяющими осями (SAT), по вертикали — пересечение интервалов. OBB точнее
 * AABB: распахнутая дверь не «задевает» соседний шкаф, перед которым просто
 * проходит.
 */

/** Прямоугольник в плане (мм), угол поворота вокруг Y (рад). */
export interface Box2D {
  cx: number
  cz: number
  hw: number
  hd: number
  angle: number
}

export interface Element3D {
  key: string
  moduleId: string
  label: string
  parts: Box2D[]
  minY: number
  maxY: number
}

export interface Collision {
  aKey: string
  bKey: string
  aLabel: string
  bLabel: string
  /** Глубина взаимопроникновения в плане (мм). */
  depthMm: number
}

type PlacedModule = Pick<Module, 'id' | 'name' | 'type' | 'position' | 'rotation' | 'dimensions' | 'parameters'>

function degToRad(deg: number): number {
  return deg * (Math.PI / 180)
}

/**
 * Прямоугольник элемента в мировых координатах.
 * Локальный угол `boxRotationY` складывается с поворотом модуля.
 */
function partInWorld(
  mod: PlacedModule,
  x: number,
  z: number,
  width: number,
  depth: number,
  boxRotationY = 0,
): Box2D {
  const ry = degToRad(mod.rotation?.y ?? 0)
  const cos = Math.cos(ry)
  const sin = Math.sin(ry)
  return {
    cx: mod.position.x + x * cos + z * sin,
    cz: mod.position.z - x * sin + z * cos,
    hw: width / 2,
    hd: depth / 2,
    angle: ry + boxRotationY,
  }
}

/** NFC: корпус модуля целиком (для статических препятствий). */
export function moduleElement(mod: PlacedModule): Element3D {
  const { width, depth } = mod.dimensions
  return {
    key: `module:${mod.id}`,
    moduleId: mod.id,
    label: mod.name,
    parts: [partInWorld(mod, 0, 0, width, depth)],
    minY: mod.position.y,
    maxY: mod.position.y + mod.dimensions.height,
  }
}

export function collectStaticElements(modules: PlacedModule[]): Element3D[] {
  return modules.map(moduleElement)
}

/**
 * Подвижные элементы в открытом состоянии (openValues: ключ opening → 0..1).
 * Элементы с open ≤ 0.01 не учитываются: закрытое полотно лежит в габарите.
 */
export function collectMovedElements(
  modules: PlacedModule[],
  openValues: Record<string, number> = {},
): Element3D[] {
  const out: Element3D[] = []
  for (const mod of modules) {
    const specs = collectModuleOpenings(mod)
    if (!specs.length)
      continue
    const boxes = buildModuleVisuals(mod)
    for (const spec of specs) {
      const open = Math.min(Math.max(openValues[spec.key] ?? 0, 0), 1)
      if (open <= 0.01)
        continue
      const posed = applyOpening(boxes, spec, open)
      const parts: Box2D[] = []
      let minY = Infinity
      let maxY = -Infinity
      for (const i of spec.boxIndexes) {
        const b = posed[i]
        if (!b)
          continue
        parts.push(partInWorld(mod, b.x, b.z, b.width, b.depth, b.rotationY ?? 0))
        const cy = mod.position.y + mod.dimensions.height / 2 + b.y
        minY = Math.min(minY, cy - b.height / 2)
        maxY = Math.max(maxY, cy + b.height / 2)
      }
      if (!parts.length)
        continue
      out.push({
        key: spec.key,
        moduleId: mod.id,
        label: `${mod.name} · ${spec.label}`,
        parts,
        minY,
        maxY,
      })
    }
  }
  return out
}

/** Оси OBB в плане: локальные X и Z, повёрнутые на angle. */
function boxAxes(b: Box2D): Array<[number, number]> {
  const c = Math.cos(b.angle)
  const s = Math.sin(b.angle)
  return [[c, -s], [s, c]]
}

/** Глубина пересечения двух OBB в плане (мм); ≤ 0 — не пересекаются. */
export function obbOverlapDepth(a: Box2D, b: Box2D): number {
  const dx = b.cx - a.cx
  const dz = b.cz - a.cz
  const axes = [...boxAxes(a), ...boxAxes(b)]
  let minDepth = Infinity

  const projRadius = (box: Box2D, nx: number, nz: number, axesOf: Array<[number, number]>) => {
    const [u, v] = axesOf
    return box.hw * Math.abs(u![0] * nx + u![1] * nz) + box.hd * Math.abs(v![0] * nx + v![1] * nz)
  }

  const axA = boxAxes(a)
  const axB = boxAxes(b)
  for (const [nx, nz] of axes) {
    const ra = projRadius(a, nx, nz, axA)
    const rb = projRadius(b, nx, nz, axB)
    const dist = Math.abs(dx * nx + dz * nz)
    const overlap = ra + rb - dist
    if (overlap <= 0)
      return 0
    minDepth = Math.min(minDepth, overlap)
  }
  return minDepth === Infinity ? 0 : minDepth
}

/** Пересечение элементов в 3D: OBB в плане + интервалы по высоте. */
export function elementOverlapDepth(a: Element3D, b: Element3D): number {
  const yOverlap
    = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY)
  if (yOverlap <= 0)
    return 0
  let depth = 0
  for (const pa of a.parts) {
    for (const pb of b.parts) {
      depth = Math.max(depth, Math.min(obbOverlapDepth(pa, pb), yOverlap))
    }
  }
  return depth
}

/**
 * Все коллизии: подвижные между собой + подвижные с корпусами чужих модулей.
 * Свой корпус исключается — закрытое полотно законно находится в его габарите.
 */
export function findCollisions(
  moved: Element3D[],
  statics: Element3D[],
): Collision[] {
  const out: Collision[] = []
  for (let i = 0; i < moved.length; i++) {
    const a = moved[i]!
    for (let j = i + 1; j < moved.length; j++) {
      const b = moved[j]!
      const depth = elementOverlapDepth(a, b)
      if (depth > 0)
        out.push({ aKey: a.key, bKey: b.key, aLabel: a.label, bLabel: b.label, depthMm: depth })
    }
    for (const s of statics) {
      if (s.moduleId === a.moduleId)
        continue
      const depth = elementOverlapDepth(a, s)
      if (depth > 0)
        out.push({ aKey: a.key, bKey: s.key, aLabel: a.label, bLabel: s.label, depthMm: depth })
    }
  }
  return out
}
