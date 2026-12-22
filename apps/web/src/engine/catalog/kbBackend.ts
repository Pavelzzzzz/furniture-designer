import type { CatalogProvider } from './provider'
import type {
  ApplianceModel,
  ApplianceOffer,
} from '@/engine/appliances/catalog'
import type { ModulePreset } from '@/engine/cabinet/presets'
import type {
  KbAppliance,
  KbHardware,
  KbMaterial,
  KbModulePreset,
} from '@/engine/cloud/kbApi'
import type { HardwareItem, Material } from '@/engine/model/project'

/** Маппинг строки kb-материала в тип движка Material (snake_case → camelCase). */
export function toEngineMaterial(m: KbMaterial): Material {
  return {
    id: m.id,
    name: m.name,
    type: m.type,
    thickness: m.thickness_mm,
    ...(m.color ? { color: m.color } : {}),
    ...(m.price_per_sheet !== null
      ? { pricePerSheet: m.price_per_sheet }
      : {}),
    ...(m.currency ? { priceCurrency: m.currency } : {}),
    ...(m.sheet_width_mm !== null && m.sheet_height_mm !== null
      ? { sheetSize: { width: m.sheet_width_mm, height: m.sheet_height_mm } }
      : {}),
    ...(m.vendor ? { vendor: m.vendor } : {}),
    ...(m.supplier_id ? { supplierId: m.supplier_id } : {}),
    ...(m.decor_code ? { decorCode: m.decor_code } : {}),
  }
}

/** Маппинг kb-техники в тип движка ApplianceModel. */
export function toEngineAppliance(a: KbAppliance): ApplianceModel {
  const offers: ApplianceOffer[] = a.offers.map(o => ({
    // Магазин в kb свободный (импорт/админ), в движке storeId — узкий литерал.
    storeId: (o.storeId ?? '') as ApplianceModel['offers'][number]['storeId'],
    storeName: o.storeName ?? '',
    url: o.url ?? '',
    price: o.price ?? 0,
    currency: o.currency ?? 'BYN',
  }))
  return {
    id: a.id,
    category: a.category,
    brand: a.brand,
    model: a.model,
    name: a.name,
    dimensions: {
      width: a.width_mm,
      height: a.height_mm,
      depth: a.depth_mm,
    },
    finish: a.finish,
    ...(a.energy_class ? { energyClass: a.energy_class } : {}),
    ...(a.power_w !== null ? { powerW: a.power_w } : {}),
    features: [...a.features],
    offers,
  }
}

/** Маппинг kb-фурнитуры в тип движка HardwareItem. */
export function toEngineHardware(h: KbHardware): HardwareItem {
  const specs: Record<string, string | number | boolean> = {}
  for (const [k, v] of Object.entries(h.specs)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
      specs[k] = v
  }
  return {
    id: h.id,
    name: h.name,
    category: h.category,
    brand: h.brand,
    article: h.article,
    specs,
    ...(h.price !== null ? { price: h.price } : {}),
    ...(h.currency ? { priceCurrency: h.currency } : {}),
    compatibleWith: [...h.compatible_with],
  }
}

/** Маппинг kb-пресета модуля в тип движка ModulePreset. */
export function toEnginePreset(p: KbModulePreset): ModulePreset {
  return {
    type: p.type as ModulePreset['type'],
    label: p.label,
    icon: p.icon,
    dimensions: {
      width: p.width_mm,
      height: p.height_mm,
      depth: p.depth_mm,
    },
    elevation: p.elevation_mm,
    parameters: p.parameters as Record<string, number | string | boolean>,
  }
}

/** Реактивный источник строк KB-каталогов (обычно refs стора `kb`). */
export interface KbCatalogSource {
  materials: () => KbMaterial[]
  appliances: () => KbAppliance[]
  hardware: () => KbHardware[]
  presets: () => KbModulePreset[]
}

function bySortOrder<T extends { sort_order: number, id?: string, type?: string }>(
  rows: T[],
): T[] {
  return [...rows].sort((a, b) =>
    a.sort_order - b.sort_order
    || (a.id ?? a.type ?? '').localeCompare(b.id ?? b.type ?? ''),
  )
}

/**
 * Адаптер `CatalogProvider` поверх строк backend `/api/kb/*`.
 * Без локального fallback: пустой источник возвращает пустые каталоги,
 * ошибку загрузки и ретрай держит стор `kb`.
 */
export function createKbCatalogProvider(source: KbCatalogSource): CatalogProvider {
  function sortedMaterials() {
    return bySortOrder(source.materials())
  }

  function materials(): Material[] {
    return sortedMaterials().map(toEngineMaterial)
  }

  function appliances(): ApplianceModel[] {
    return bySortOrder(source.appliances()).map(toEngineAppliance)
  }

  function hardware(): HardwareItem[] {
    return bySortOrder(source.hardware()).map(toEngineHardware)
  }

  function presets(): ModulePreset[] {
    return [...source.presets()]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(toEnginePreset)
  }

  return {
    materials,
    materialsBySection: section =>
      sortedMaterials()
        .filter(m => m.section === section)
        .map(toEngineMaterial),
    appliances,
    applianceById: id => appliances().find(model => model.id === id),
    hardware,
    presets,
    presetFor: type => presets().find(preset => preset.type === type),
  }
}
