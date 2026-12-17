import type { Module, Part } from '@/stores/project'
import { paramNum } from '@/utils/params'

/**
 * Generate parts list from a cabinet module
 * This is a simplified implementation for MVP
 */
export function generateCabinetParts(module: Module, materialId: string): Part[] {
  const parts: Part[] = []
  const t = paramNum(module.parameters.thickness, 16)
  const backT = paramNum(module.parameters.backThickness, 3)
  const w = module.dimensions.width
  const h = module.dimensions.height
  const d = module.dimensions.depth

  // Calculate internal dimensions
  const innerW = w - 2 * t
  const innerD = d - backT

  // Side panels (2x)
  parts.push({
    id: crypto.randomUUID(),
    name: 'Боковина',
    width: d,
    height: h,
    depth: t,
    materialId,
    quantity: 2,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    grainDirection: 'vertical',
  })

  // Top/bottom (2x)
  parts.push({
    id: crypto.randomUUID(),
    name: 'Верх/Низ',
    width: innerW,
    height: d,
    depth: t,
    materialId,
    quantity: 2,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    grainDirection: 'horizontal',
  })

  // Back panel
  parts.push({
    id: crypto.randomUUID(),
    name: 'Задняя стенка',
    width: w,
    height: h,
    depth: backT,
    materialId,
    quantity: 1,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    grainDirection: 'none',
  })

  // Shelves
  const shelfCount = paramNum(module.parameters.shelfCount, 0)
  for (let i = 0; i < shelfCount; i++) {
    parts.push({
      id: crypto.randomUUID(),
      name: `Полка ${i + 1}`,
      width: innerW,
      height: innerD,
      depth: t,
      materialId,
      quantity: 1,
      edgeBanding: { top: false, right: false, bottom: false, left: false },
      grainDirection: 'horizontal',
    })
  }

  // Doors
  const doorCount = paramNum(module.parameters.doorCount, 0)
  if (doorCount > 0) {
    const doorW = (w + 2) / doorCount // +2 for overlay
    for (let i = 0; i < doorCount; i++) {
      parts.push({
        id: crypto.randomUUID(),
        name: `Дверь ${i + 1}`,
        width: doorW,
        height: h + 2,
        depth: 18,
        materialId,
        quantity: 1,
        edgeBanding: { top: true, right: true, bottom: true, left: true },
        grainDirection: 'vertical',
      })
    }
  }

  return parts
}

/**
 * Generate all parts from all modules in project
 */
export function generateAllParts(modules: Module[], defaultMaterialId: string): Part[] {
  const allParts: Part[] = []

  for (const mod of modules) {
    if (
      mod.type === 'cabinet'
      || mod.type === 'base_cabinet'
      || mod.type === 'wall_cabinet'
      || mod.type === 'corner_cabinet'
    ) {
      allParts.push(...generateCabinetParts(mod, defaultMaterialId))
    }
  }

  return allParts
}
