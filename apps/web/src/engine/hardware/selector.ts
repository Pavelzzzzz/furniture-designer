import type { Module, HardwareItem } from '@/stores/project'

/**
 * Auto-select hardware for a cabinet module
 */
export function selectHardwareForModule(
  module: Module,
  catalog: HardwareItem[]
): Array<{ item: HardwareItem; quantity: number }> {
  const result: Array<{ item: HardwareItem; quantity: number }> = []

  // Hinges for doors
  if (module.type === 'door_swing' || module.parameters.doorCount > 0) {
    const doorCount = module.parameters.doorCount || 1
    const hinges = catalog.filter(h => h.category === 'hinge' && h.compatibleWith.includes('door_swing'))
    if (hinges.length > 0) {
      // 2 hinges per door for height < 2000, 3 for taller
      const hingesPerDoor = module.dimensions.height > 2000 ? 3 : 2
      result.push({ item: hinges[0], quantity: doorCount * hingesPerDoor })
    }
  }

  // Drawer slides
  if (module.type === 'drawer') {
    const slides = catalog.filter(h => h.category === 'drawer_slide' && h.compatibleWith.includes('drawer'))
    if (slides.length > 0) {
      result.push({ item: slides[0], quantity: 1 }) // 1 pair per drawer
    }
  }

  // Legs for base cabinets
  if (module.type === 'base_cabinet') {
    const legs = catalog.filter(h => h.category === 'leg' && h.compatibleWith.includes('base_cabinet'))
    if (legs.length > 0) {
      result.push({ item: legs[0], quantity: 4 })
    }
  }

  // Connectors (confirmats, eccentrics) - estimate
  if (module.type === 'cabinet' || module.type === 'base_cabinet' || module.type === 'wall_cabinet') {
    const connectors = catalog.filter(h => h.category === 'connector' && h.compatibleWith.includes(module.type))
    connectors.forEach(c => {
      // Rough estimate: 8 confirmats + 4 eccentrics per module
      const qty = c.article.includes('CONF') ? 8 : 4
      result.push({ item: c, quantity: qty })
    })
  }

  return result
}

/**
 * Select hardware for entire project
 */
export function selectAllHardware(
  modules: Module[],
  catalog: HardwareItem[]
): Array<{ item: HardwareItem; quantity: number; moduleId: string; moduleName: string }> {
  const result: Array<{ item: HardwareItem; quantity: number; moduleId: string; moduleName: string }> = []

  for (const mod of modules) {
    const hw = selectHardwareForModule(mod, catalog)
    hw.forEach(h => {
      result.push({ ...h, moduleId: mod.id, moduleName: mod.name })
    })
  }

  // Aggregate by article
  const aggregated = new Map<string, { item: HardwareItem; quantity: number; moduleId: string; moduleName: string }>()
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