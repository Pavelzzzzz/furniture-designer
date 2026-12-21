import type { Module } from '@/engine/model/project'
import type { ErgonomicsNorms, StandardsProvider } from '@/engine/standards/provider'
import { collectMovedElements, collectStaticElements, findCollisions } from '@/engine/animation/collision'
import { STATIC_ERGONOMICS_NORMS, STATIC_STANDARDS_PROVIDER } from '@/engine/standards/staticFixtures'

/**
 * Эргономика кухни: высота рабочей поверхности, ширина прохода между
 * встречными рядами и коллизии открытых дверей/ящиков.
 */

export interface ErgonomicsIssue {
  id: string
  level: 'warning' | 'error'
  message: string
}

/** Рабочая поверхность (верх напольного корпуса) — стандарт 850–910 мм. */
export const WORKTOP_MIN_MM = STATIC_ERGONOMICS_NORMS.worktopMinMm
export const WORKTOP_MAX_MM = STATIC_ERGONOMICS_NORMS.worktopMaxMm
/** Минимальная ширина прохода между встречными фронтами — 900 мм. */
export const PASSAGE_MIN_MM = STATIC_ERGONOMICS_NORMS.passageMinMm

const WORKTOP_TYPES = new Set(['base_cabinet', 'corner_cabinet', 'drawer_unit', 'corner_angled'])
const ROW_TYPES = new Set([
  'cabinet',
  'base_cabinet',
  'wall_cabinet',
  'corner_cabinet',
  'corner_angled',
  'drawer',
  'drawer_unit',
  'cargo',
])

type ErgonomicsModule = Pick<
  Module,
  'id' | 'name' | 'type' | 'position' | 'rotation' | 'dimensions' | 'parameters'
>

function frontVector(mod: ErgonomicsModule): { x: number, z: number } {
  const ry = (mod.rotation?.y ?? 0) * (Math.PI / 180)
  return { x: Math.round(Math.sin(ry)), z: Math.round(Math.cos(ry)) }
}

function checkWorktops(
  modules: ErgonomicsModule[],
  norms: ErgonomicsNorms,
): ErgonomicsIssue[] {
  const issues: ErgonomicsIssue[] = []
  for (const mod of modules) {
    if (!WORKTOP_TYPES.has(mod.type))
      continue
    const top = mod.position.y + mod.dimensions.height
    if (top < norms.worktopMinMm || top > norms.worktopMaxMm) {
      issues.push({
        id: `worktop:${mod.id}`,
        level: 'warning',
        message: `«${mod.name}»: рабочая поверхность ${Math.round(top)} мм — норма ${norms.worktopMinMm}–${norms.worktopMaxMm} мм`,
      })
    }
  }
  return issues
}

interface RowBox {
  mod: ErgonomicsModule
  front: { x: number, z: number }
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

function rowBox(mod: ErgonomicsModule): RowBox {
  const rot90 = Math.abs((mod.rotation?.y ?? 0) % 180) === 90
  const w = rot90 ? mod.dimensions.depth : mod.dimensions.width
  const d = rot90 ? mod.dimensions.width : mod.dimensions.depth
  return {
    mod,
    front: frontVector(mod),
    minX: mod.position.x - w / 2,
    maxX: mod.position.x + w / 2,
    minZ: mod.position.z - d / 2,
    maxZ: mod.position.z + d / 2,
  }
}

/**
 * Ширина прохода между встречными рядами: фронты направлены навстречу
 * друг другу (нормали противоположны), ряды перекрываются по перпендикулярной
 * оси, а зазор между фронтовыми плоскостями положителен и меньше нормы.
 */
function checkPassages(
  modules: ErgonomicsModule[],
  norms: ErgonomicsNorms,
): ErgonomicsIssue[] {
  // Проход меряем между напольными рядами; навесные и ящики на столешнице — нет.
  const rows = modules
    .filter(m => ROW_TYPES.has(m.type) && m.position.y <= 150)
    .map(rowBox)
  const issues: ErgonomicsIssue[] = []

  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const r1 = rows[i]!
      const r2 = rows[j]!
      if (r1.front.x * r2.front.x + r1.front.z * r2.front.z > -0.99)
        continue
      // Поддерживаются оси X/Z (повороты кратны 90°); диагонали пропускаем.
      const zFacing = r1.front.z !== 0 && r1.front.x === 0
      const xFacing = r1.front.x !== 0 && r1.front.z === 0
      if (!zFacing && !xFacing)
        continue

      let gap: number | null = null
      // Встречные фронты вдоль Z: один смотрит в +Z, другой в -Z.
      if (zFacing) {
        const a = r1.front.z > 0 ? r1 : r2
        const b = r1.front.z > 0 ? r2 : r1
        const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)
        if (overlapX > 0 && a.minZ <= b.minZ)
          gap = b.minZ - a.maxZ
      } else if (xFacing) {
        const a = r1.front.x > 0 ? r1 : r2
        const b = r1.front.x > 0 ? r2 : r1
        const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ)
        if (overlapZ > 0 && a.minX <= b.minX)
          gap = b.minX - a.maxX
      }

      if (gap !== null && gap > 0 && gap < norms.passageMinMm) {
        issues.push({
          id: `passage:${r1.mod.id}:${r2.mod.id}`,
          level: 'warning',
          message: `Проход ${Math.round(gap)} мм между «${r1.mod.name}» и «${r2.mod.name}» — минимум ${norms.passageMinMm} мм`,
        })
      }
    }
  }
  return issues
}

function checkCollisions(
  modules: ErgonomicsModule[],
  openValues: Record<string, number>,
): ErgonomicsIssue[] {
  const moved = collectMovedElements(modules, openValues)
  if (!moved.length)
    return []
  const statics = collectStaticElements(modules)
  return findCollisions(moved, statics).map(c => ({
    id: `collision:${c.aKey}|${c.bKey}`,
    level: 'error' as const,
    message: `При открытии «${c.aLabel}» сталкивается с «${c.bLabel}» (${Math.round(c.depthMm)} мм)`,
  }))
}

/**
 * Полная проверка эргономики. `openValues` — текущие доли открытия
 * подвижных элементов (ключи из `collectOpenings`), по умолчанию всё закрыто.
 */
export function checkErgonomics(
  modules: ErgonomicsModule[],
  openValues: Record<string, number> = {},
  standards: StandardsProvider = STATIC_STANDARDS_PROVIDER,
): ErgonomicsIssue[] {
  const norms = standards.ergonomics()
  return [
    ...checkWorktops(modules, norms),
    ...checkPassages(modules, norms),
    ...checkCollisions(modules, openValues),
  ]
}
