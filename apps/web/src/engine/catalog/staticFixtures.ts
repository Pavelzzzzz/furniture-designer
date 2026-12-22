import type { CatalogProvider } from './provider'
import type { ApplianceModel } from '@/engine/appliances/catalog'
import type { ModulePreset } from '@/engine/cabinet/presets'
import type { HardwareItem } from '@/engine/model/project'
import { APPLIANCE_CATALOG } from '@/engine/appliances/catalog'
import { MODULE_PRESETS } from '@/engine/cabinet/presets'
import { MATERIAL_CATALOG } from '@/engine/materials/catalog'

/**
 * Адаптер каталогов на статических фикстурах движка (unit-тесты, демо,
 * офлайн-утилиты). В рантайме приложение использует `kbBackend` без
 * локального fallback; встроенной фурнитуры нет — только база знаний.
 */
export function createStaticFixturesCatalogProvider(
  hardwareFixtures: HardwareItem[] = [],
): CatalogProvider {
  const materials = MATERIAL_CATALOG.map(entry => entry.material)
  const appliances = [...APPLIANCE_CATALOG]
  const presets: ModulePreset[] = [...MODULE_PRESETS]
  const hardware = [...hardwareFixtures]

  return {
    materials: () => materials,
    materialsBySection: section =>
      MATERIAL_CATALOG
        .filter(entry => entry.section === section)
        .map(entry => entry.material),
    appliances: () => appliances,
    applianceById: id => appliances.find(model => model.id === id),
    hardware: () => hardware,
    presets: () => presets,
    presetFor: type => presets.find(preset => preset.type === type),
  }
}

export const STATIC_CATALOG_PROVIDER = createStaticFixturesCatalogProvider()

export function staticApplianceById(id: string): ApplianceModel | undefined {
  return STATIC_CATALOG_PROVIDER.applianceById(id)
}
