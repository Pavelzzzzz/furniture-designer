import type { Module, Part } from '@/engine/model/project'
import { paramNum } from '@/utils/params'
import { type CountertopMaterialSpec, generateCountertopParts } from './countertop'
import { generateCustomParts } from './custom'

/**
 * Проставить номеру детали порядковый номер в выводе генератора и
 * привязку к модулю-владельцу. Глобальную нумерацию 1..N по всему
 * проекту делает generateAllParts.
 */
function stampParts(parts: Omit<Part, 'number' | 'moduleId'>[], moduleId: string): Part[] {
  return parts.map((p, i) => ({ ...p, number: i + 1, moduleId }))
}

/**
 * Generate parts list from a cabinet module
 * This is a simplified implementation for MVP
 */
export function generateCabinetParts(module: Module, materialId: string): Part[] {
  const parts: Omit<Part, 'number' | 'moduleId'>[] = []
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

  return stampParts(parts, module.id)
}

/** Размер среза скошенного углового модуля (мм) — согласован с visuals.ts. */
function cornerChamfer(mod: Module): number {
  const minSide = Math.min(mod.dimensions.width, mod.dimensions.depth)
  const raw = paramNum(mod.parameters.chamfer, minSide * 0.55)
  return Math.min(Math.max(raw, minSide * 0.25), minSide * 0.8)
}

/** Тумба с ящиками: корпус, фасады, боковины/зад/дно каждого ящика. */
function generateDrawerUnitParts(mod: Module, materialId: string): Part[] {
  const t = paramNum(mod.parameters.thickness, 16)
  const backT = paramNum(mod.parameters.backThickness, 3)
  const count = Math.max(1, Math.round(paramNum(mod.parameters.drawerCount, 3)))
  const w = mod.dimensions.width
  const h = mod.dimensions.height
  const d = mod.dimensions.depth
  const innerW = Math.max(w - 2 * t, 1)
  const innerH = Math.max(h - 2 * t, 1)
  const gap = 3
  const usableH = Math.max(innerH - gap * (count - 1), count)
  const frontH = usableH / count
  const boxW = Math.max(innerW - 26, 50)
  const boxD = Math.max(Math.min(d - 50, 500), 50)
  const boxH = Math.max(Math.min(frontH - 30, 140), 40)
  const parts: Omit<Part, 'number' | 'moduleId'>[] = generateCabinetParts(
    { ...mod, parameters: { ...mod.parameters, doorCount: 0, shelfCount: 0 } },
    materialId,
  )
  for (let i = 0; i < count; i++) {
    parts.push({
      id: crypto.randomUUID(),
      name: `Фасад ящика ${i + 1}`,
      width: Math.max(w - 2, 1),
      height: frontH,
      depth: 18,
      materialId,
      quantity: 1,
      edgeBanding: { top: true, right: true, bottom: true, left: true },
      grainDirection: 'horizontal',
    })
    parts.push({
      id: crypto.randomUUID(),
      name: `Боковина ящика ${i + 1}`,
      width: boxD,
      height: boxH,
      depth: t,
      materialId,
      quantity: 2,
      edgeBanding: { top: true, right: false, bottom: false, left: false },
      grainDirection: 'horizontal',
    })
    parts.push({
      id: crypto.randomUUID(),
      name: `Задняя стенка ящика ${i + 1}`,
      width: boxW,
      height: boxH,
      depth: t,
      materialId,
      quantity: 1,
      edgeBanding: { top: true, right: false, bottom: false, left: false },
      grainDirection: 'horizontal',
    })
    parts.push({
      id: crypto.randomUUID(),
      name: `Дно ящика ${i + 1}`,
      width: boxW,
      height: boxD,
      depth: backT > 0 ? Math.max(Math.min(backT, 8), 3) : 6,
      materialId,
      quantity: 1,
      edgeBanding: { top: false, right: false, bottom: false, left: false },
      grainDirection: 'horizontal',
    })
  }
  return stampParts(parts, mod.id)
}

export interface GeneratePartsOptions {
  /** Материал столешниц; без него плиты столешниц не генерируются. */
  countertopMaterial?: CountertopMaterialSpec
}

/**
 * Generate all parts from all modules in project
 */
export function generateAllParts(
  modules: Module[],
  defaultMaterialId: string,
  options: GeneratePartsOptions = {},
): Part[] {
  const allParts: Omit<Part, 'number'>[] = []

  for (const mod of modules) {
    switch (mod.type) {
      case 'cabinet':
      case 'base_cabinet':
      case 'wall_cabinet':
      case 'corner_cabinet':
        allParts.push(...generateCabinetParts(mod, defaultMaterialId))
        break
      case 'corner_angled': {
        const c = cornerChamfer(mod)
        const doorW = Math.max(c * Math.SQRT2 - 6, 1)
        const parts = generateCabinetParts(mod, defaultMaterialId).map(p =>
          p.name.startsWith('Дверь') ? { ...p, width: doorW } : p,
        )
        allParts.push(...parts)
        break
      }
      case 'drawer_unit':
        allParts.push(...generateDrawerUnitParts(mod, defaultMaterialId))
        break
      case 'cargo': {
        const parts = generateCabinetParts(mod, defaultMaterialId).map(p =>
          p.name.startsWith('Полка')
            ? { ...p, name: p.name.replace(/^Полка/, 'Корзина') }
            : p,
        )
        allParts.push(...parts)
        break
      }
      case 'custom':
        // Свободный конструктор: детали — ровно панели модуля.
        allParts.push(...generateCustomParts(mod, defaultMaterialId))
        break
    }
  }

  if (options.countertopMaterial) {
    allParts.push(
      ...generateCountertopParts(modules, options.countertopMaterial),
    )
  }

  // Глобальная нумерация деталей проекта: 1..N в порядке генерации.
  return allParts.map((p, i) => ({ ...p, number: i + 1 }))
}
