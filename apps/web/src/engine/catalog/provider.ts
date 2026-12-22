import type { ApplianceModel } from '@/engine/appliances/catalog'
import type { ModulePreset, ModuleType } from '@/engine/cabinet/presets'
import type { MaterialSection } from '@/engine/materials/catalog'
import type { HardwareItem, Material } from '@/engine/model/project'

/**
 * Порт доступа к каталогам предметной области (материалы, техника, фурнитура,
 * пресеты модулей). Движок и UI зависят от интерфейса, а не от Pinia-стора
 * или статических констант; реализации — адаптеры (`kbBackend`,
 * `staticFixtures`).
 */
export interface CatalogProvider {
  materials: () => Material[]
  materialsBySection: (section: MaterialSection | string) => Material[]
  appliances: () => ApplianceModel[]
  applianceById: (id: string) => ApplianceModel | undefined
  hardware: () => HardwareItem[]
  presets: () => ModulePreset[]
  presetFor: (type: ModuleType | string) => ModulePreset | undefined
}
