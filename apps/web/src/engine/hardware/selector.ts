import type { HardwareCategory, HardwareItem, HardwareSelection, Module } from '@/engine/model/project'
import { doorTypeOf } from '@/engine/cabinet/presets'
import { moduleFastenerPlan } from '@/engine/structural'
import { paramNum } from '@/utils/params'

/**
 * Выбрать позицию категории: явный выбор пользователя, если он совместим,
 * иначе первая подходящая позиция каталога (детерминированный fallback).
 */
function pickHardware(
  catalog: HardwareItem[],
  category: HardwareCategory,
  compatibility: string,
  selection?: HardwareSelection,
): HardwareItem | undefined {
  const candidates = catalog.filter(
    h => h.category === category && h.compatibleWith.includes(compatibility),
  )
  const selectedId = selection?.[category]
  return candidates.find(h => h.id === selectedId) ?? candidates[0]
}

/**
 * Auto-select hardware for a cabinet module
 */
export function selectHardwareForModule(
  module: Module,
  catalog: HardwareItem[],
  selection?: HardwareSelection,
): Array<{ item: HardwareItem, quantity: number }> {
  const result: Array<{ item: HardwareItem, quantity: number }> = []

  // Hinges for doors (раздвижные фасады идут по трекам, петель не требуют)
  if (
    doorTypeOf(module.parameters) !== 'sliding'
    && (module.type === 'door_swing' || paramNum(module.parameters.doorCount) > 0)
  ) {
    const doorCount = paramNum(module.parameters.doorCount, 1)
    const hinge = pickHardware(catalog, 'hinge', 'door_swing', selection)
    if (hinge) {
      // 2 hinges per door for height < 2000, 3 for taller
      const hingesPerDoor = module.dimensions.height > 2000 ? 3 : 2
      result.push({ item: hinge, quantity: doorCount * hingesPerDoor })
    }
  }

  // Drawer slides
  if (module.type === 'drawer' || module.type === 'cargo') {
    const slide = pickHardware(catalog, 'drawer_slide', 'drawer', selection)
    if (slide) {
      result.push({ item: slide, quantity: 1 }) // 1 pair per drawer
    }
  }
  if (module.type === 'drawer_unit') {
    const slide = pickHardware(catalog, 'drawer_slide', 'drawer', selection)
    if (slide) {
      const count = Math.max(1, Math.round(paramNum(module.parameters.drawerCount, 3)))
      result.push({ item: slide, quantity: count })
    }
  }

  // Legs for base cabinets and corner/angled units
  if (
    module.type === 'base_cabinet'
    || module.type === 'corner_cabinet'
    || module.type === 'corner_angled'
    || module.type === 'drawer_unit'
  ) {
    const leg = pickHardware(catalog, 'leg', 'base_cabinet', selection)
    if (leg) {
      result.push({ item: leg, quantity: 4 })
    }
  }

  // Connectors — точный расчёт из структурного движка (соединения по габаритам)
  const fasteners = moduleFastenerPlan(module)
  if (fasteners.confirmats > 0 || fasteners.eccentrics > 0) {
    const connectors = catalog.filter(h => h.category === 'connector' && h.compatibleWith.includes(module.type))
    for (const c of connectors) {
      const qty = c.article.includes('CONF') ? fasteners.confirmats : fasteners.eccentrics
      if (qty > 0)
        result.push({ item: c, quantity: qty })
    }
  }

  return result
}

/**
 * Select hardware for entire project
 */
export function selectAllHardware(
  modules: Module[],
  catalog: HardwareItem[],
  selection?: HardwareSelection,
): Array<{ item: HardwareItem, quantity: number, moduleId: string, moduleName: string }> {
  const result: Array<{ item: HardwareItem, quantity: number, moduleId: string, moduleName: string }> = []

  for (const mod of modules) {
    const hw = selectHardwareForModule(mod, catalog, selection)
    hw.forEach((h) => {
      result.push({ ...h, moduleId: mod.id, moduleName: mod.name })
    })
  }

  // Aggregate by article
  const aggregated = new Map<string, { item: HardwareItem, quantity: number, moduleId: string, moduleName: string }>()
  for (const r of result) {
    const key = r.item.article
    if (aggregated.has(key)) {
      aggregated.get(key)!.quantity += r.quantity
    } else {
      aggregated.set(key, r)
    }
  }

  return Array.from(aggregated.values())
}
