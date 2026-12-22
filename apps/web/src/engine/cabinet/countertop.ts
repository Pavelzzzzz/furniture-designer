import type { Material, Module, Part } from '@/engine/model/project'
import { FALLBACK_COUNTERTOP_SLAB } from '@/engine/materials/countertop'
import { buildCounterRuns, modulesInCounterRuns } from './counterRuns'
import { COUNTER_TYPES, counterSlabThickness } from './visuals'

export type CountertopMaterialSpec = Pick<
  Material,
  'id' | 'thickness' | 'sheetSize'
>

/** Геометрия одной детали столешницы до присвоения имени/материала. */
export interface CountertopSlab {
  length: number
  depth: number
  thickness: number
  moduleIds: string[]
}

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback
}

function slabLengthLimit(material: CountertopMaterialSpec): number {
  return positiveOr(
    material.sheetSize?.width,
    FALLBACK_COUNTERTOP_SLAB.width,
  )
}

function slabDepthLimit(material: CountertopMaterialSpec): number {
  return positiveOr(
    material.sheetSize?.height,
    FALLBACK_COUNTERTOP_SLAB.height,
  )
}

/** Делит размер на части, помещающиеся в плиту (например, длина 3600 → 2×1800). */
export function splitCountertopLength(
  length: number,
  maxLength: number,
): number[] {
  if (
    !Number.isFinite(length)
    || length <= 0
    || !Number.isFinite(maxLength)
    || maxLength <= 0
    || length <= maxLength
  ) {
    return length > 0 && Number.isFinite(length) ? [length] : []
  }
  const count = Math.ceil(length / maxLength)
  const segment = Math.ceil(length / count)
  const pieces: number[] = []
  let remaining = length
  for (let i = 0; i < count; i++) {
    const piece = i === count - 1 ? remaining : Math.min(segment, remaining)
    pieces.push(piece)
    remaining -= piece
  }
  return pieces.filter(piece => piece > 0)
}

function pushSlabs(
  target: CountertopSlab[],
  length: number,
  depth: number,
  thickness: number,
  moduleIds: string[],
  maxLength: number,
  maxDepth: number,
) {
  for (const l of splitCountertopLength(length, maxLength)) {
    for (const d of splitCountertopLength(depth, maxDepth)) {
      target.push({ length: l, depth: d, thickness, moduleIds })
    }
  }
}

/**
 * Плиты столешниц проекта: единая плита на ряд (buildCounterRuns) и
 * отдельные плиты для повёрнутых модулей, не входящих в ряды. Плиты,
 * не помещающиеся в лист выбранного материала, делятся по длине и глубине.
 */
export function buildCountertopSlabs(
  modules: Module[],
  material: CountertopMaterialSpec,
): CountertopSlab[] {
  const maxLength = slabLengthLimit(material)
  const maxDepth = slabDepthLimit(material)
  const inRuns = modulesInCounterRuns(modules)
  const slabs: CountertopSlab[] = []

  for (const run of buildCounterRuns(modules)) {
    pushSlabs(
      slabs,
      run.width,
      run.depth,
      run.thickness,
      [...run.moduleIds],
      maxLength,
      maxDepth,
    )
  }

  for (const mod of modules) {
    if (!COUNTER_TYPES.has(mod.type) || inRuns.has(mod.id))
      continue
    // Повёрнутые на 90°/270° модули не попадают в ряд: плита по габариту.
    pushSlabs(
      slabs,
      mod.dimensions.width,
      mod.dimensions.depth,
      counterSlabThickness(mod.dimensions.height),
      [mod.id],
      maxLength,
      maxDepth,
    )
  }

  return slabs
}

/**
 * Детали столешниц для раскроя/сметы выбранного материала.
 * Номер (`number`) присваивает `generateAllParts` глобальной нумерацией;
 * `moduleId` пуст — плита охватывает несколько модулей (см. metadata.moduleIds).
 */
export function generateCountertopParts(
  modules: Module[],
  material: CountertopMaterialSpec,
): Omit<Part, 'number'>[] {
  const thickness = positiveOr(material.thickness, 0) || undefined
  return buildCountertopSlabs(modules, material).map((slab, index) => ({
    id: crypto.randomUUID(),
    moduleId: '',
    name: `Столешница ${index + 1}`,
    width: slab.length,
    height: slab.depth,
    depth: thickness ?? slab.thickness,
    materialId: material.id,
    quantity: 1,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    grainDirection: 'none',
    metadata: {
      kind: 'countertop',
      moduleIds: slab.moduleIds,
    },
  }))
}
