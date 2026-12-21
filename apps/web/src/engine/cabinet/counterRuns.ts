import type { Module } from '@/engine/model/project'
import { COUNTER_TYPES, counterSlabThickness } from './visuals'

/**
 * Единая столешница на ряд прилегающих напольных модулей: вместо отдельной
 * плиты над каждым модулем строим один контур по всей линии (как в реальном
 * Kitchen: плита постформинг кладётся на несколько корпусов). Модули в ряд
 * объединяются, если их верх на одной высоте, а зазор между ними — в допуске.
 * Рассогласование глубин в ряду не ломает плиту (берём максимальную глубину
 * с выравниванием по заднему краю), но помечается флагом для валидации.
 */

export interface CounterRun {
  /** Детерминированный ключ ряда (id модулей через дефис). */
  id: string
  /** Id модулей ряда, от левого края к правому. */
  moduleIds: string[]
  /** Центр плиты в мировых координатах, мм. */
  centerX: number
  centerZ: number
  /** Высота рабочей поверхности (пол → верх плиты), мм. */
  topY: number
  width: number
  depth: number
  thickness: number
  /** Глубины модулей ряда различаются более чем на DEPTH_TOLERANCE_MM. */
  depthMismatch: boolean
}

/** Максимальный зазор между модулями, чтобы считать их одним рядом. */
export const GAP_TOLERANCE_MM = 20
/** Допуск совпадения верха модулей в ряду. */
export const TOP_TOLERANCE_MM = 10
/** Допуск совпадения глубин в ряду. */
export const DEPTH_TOLERANCE_MM = 20

function leftEdge(mod: Module): number {
  return mod.position.x - mod.dimensions.width / 2
}

function rightEdge(mod: Module): number {
  return mod.position.x + mod.dimensions.width / 2
}

function topOf(mod: Module): number {
  return mod.position.y + mod.dimensions.height
}

/** Модуль ориентирован вдоль оси X (без поворота на 90°/270°). */
function axisAligned(mod: Module): boolean {
  const y = ((mod.rotation?.y ?? 0) % 180 + 180) % 180
  return y < 0.5 || y > 179.5
}

/**
 * Группирует напольные модули в ряды для единой столешницы.
 * Повернутые модули (90°/270°) в ряды не входят — для них рендерится
 * отдельная плита (см. counterSlabBox в visuals.ts).
 */
export function buildCounterRuns(modules: Module[]): CounterRun[] {
  const candidates = modules
    .filter(m => COUNTER_TYPES.has(m.type) && axisAligned(m))
    .sort((a, b) => leftEdge(a) - leftEdge(b))

  const runs: CounterRun[] = []
  let row: Module[] = []

  const closeRow = () => {
    if (!row.length)
      return
    runs.push(buildRun(row))
    row = []
  }

  for (const mod of candidates) {
    if (row.length) {
      const prev = row[row.length - 1]!
      const gap = leftEdge(mod) - rightEdge(prev)
      const topDelta = Math.abs(topOf(mod) - topOf(prev))
      const fits = gap <= GAP_TOLERANCE_MM && topDelta <= TOP_TOLERANCE_MM
      if (fits) {
        row.push(mod)
        continue
      }
      closeRow()
    }
    row.push(mod)
  }
  closeRow()

  return runs
}

function buildRun(row: Module[]): CounterRun {
  const minX = Math.min(...row.map(leftEdge))
  const maxX = Math.max(...row.map(rightEdge))
  const depth = Math.max(...row.map(m => m.dimensions.depth))
  const topY = Math.max(...row.map(topOf))
  const height = Math.max(...row.map(m => m.dimensions.height))
  const thickness = counterSlabThickness(height)

  // Выравнивание по заднему краю: плита ложится на стены/задние грани.
  const backZ = Math.min(...row.map(m => m.position.z - m.dimensions.depth / 2))
  const minDepth = Math.min(...row.map(m => m.dimensions.depth))

  return {
    id: row.map(m => m.id).join('-'),
    moduleIds: row.map(m => m.id),
    centerX: (minX + maxX) / 2,
    centerZ: backZ + depth / 2,
    topY,
    width: maxX - minX,
    depth,
    thickness,
    depthMismatch: depth - minDepth > DEPTH_TOLERANCE_MM,
  }
}

/** Id модулей, покрытых единой плитой ряда (для пропуска per-module плиты). */
export function modulesInCounterRuns(modules: Module[]): Set<string> {
  const ids = new Set<string>()
  for (const run of buildCounterRuns(modules)) {
    for (const id of run.moduleIds)
      ids.add(id)
  }
  return ids
}
