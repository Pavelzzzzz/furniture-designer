import type { HardwareItem, Material } from './project'
import type {
  ApplianceModel,
  ApplianceOffer,
} from '@/engine/appliances/catalog'
import type { ModulePreset } from '@/engine/cabinet/presets'
import type {
  KbAppliance,
  KbApplianceInput,
  KbHardware,
  KbHardwareInput,
  KbMaterial,
  KbMaterialInput,
  KbModulePreset,
  KbPresetInput,
} from '@/engine/cloud/kbApi'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { kbApi } from '@/engine/cloud/kbApi'
import { useCloudStore } from './cloud'

/**
 * База знаний (каталоги материалов, техники, фурнитуры и пресетов модулей).
 * Источник — backend /api/kb/*: без локального fallback; при недоступном
 * бэкенде стор остаётся пустым и отдаёт error для UI с повтором.
 */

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

export const useKbStore = defineStore('kb', () => {
  const cloudStore = useCloudStore()

  const materials = ref<KbMaterial[]>([])
  const appliances = ref<KbAppliance[]>([])
  const hardware = ref<KbHardware[]>([])
  const presets = ref<KbModulePreset[]>([])

  /** true после первой успешной загрузки каталогов. */
  const loaded = ref(false)
  const loading = ref(false)
  /** Сообщение об ошибке загрузки (backend недоступен и т. п.). */
  const error = ref<string | null>(null)

  /** Отсортированные по sort_order списки в типах движка. */
  const engineMaterials = computed(() =>
    [...materials.value]
      .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
      .map(toEngineMaterial),
  )

  const engineAppliances = computed(() =>
    [...appliances.value]
      .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
      .map(toEngineAppliance),
  )

  const engineHardware = computed(() =>
    [...hardware.value]
      .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
      .map(toEngineHardware),
  )

  const enginePresets = computed(() =>
    [...presets.value].sort((a, b) => a.sort_order - b.sort_order).map(toEnginePreset),
  )

  /** Материалы заданной секции каталога (в типах движка). */
  function materialsBySection(section: string): Material[] {
    return [...materials.value]
      .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
      .filter(m => m.section === section)
      .map(toEngineMaterial)
  }

  /**
   * Загрузка всех каталогов одним заходом. Без fallback: при ошибке stores
   * остаётся прежним, error заполняется — UI показывает ретрай.
   */
  async function load(): Promise<boolean> {
    loading.value = true
    error.value = null
    try {
      const base = cloudStore.apiBase
      const [m, a, h, p] = await Promise.all([
        kbApi.listMaterials(base),
        kbApi.listAppliances(base),
        kbApi.listHardware(base),
        kbApi.listPresets(base),
      ])
      materials.value = m
      appliances.value = a
      hardware.value = h
      presets.value = p
      loaded.value = true
      return true
    } catch (e) {
      error.value
        = e instanceof Error ? e.message : 'Не удалось загрузить базу знаний'
      return false
    } finally {
      loading.value = false
    }
  }

  // --- Административный CRUD (требует токен администратора) ---

  function requireToken(): string {
    const token = cloudStore.token
    if (!token)
      throw new Error('Требуется вход в аккаунт')
    return token
  }

  async function saveMaterial(id: string, body: KbMaterialInput): Promise<KbMaterial> {
    const saved = await kbApi.upsertMaterial(cloudStore.apiBase, requireToken(), id, body)
    materials.value = [
      ...materials.value.filter(m => m.id !== id),
      saved,
    ]
    return saved
  }

  async function removeMaterial(id: string): Promise<void> {
    await kbApi.deleteMaterial(cloudStore.apiBase, requireToken(), id)
    materials.value = materials.value.filter(m => m.id !== id)
  }

  async function saveAppliance(id: string, body: KbApplianceInput): Promise<KbAppliance> {
    const saved = await kbApi.upsertAppliance(cloudStore.apiBase, requireToken(), id, body)
    appliances.value = [...appliances.value.filter(a => a.id !== id), saved]
    return saved
  }

  async function removeAppliance(id: string): Promise<void> {
    await kbApi.deleteAppliance(cloudStore.apiBase, requireToken(), id)
    appliances.value = appliances.value.filter(a => a.id !== id)
  }

  async function saveHardware(id: string, body: KbHardwareInput): Promise<KbHardware> {
    const saved = await kbApi.upsertHardware(cloudStore.apiBase, requireToken(), id, body)
    hardware.value = [...hardware.value.filter(h => h.id !== id), saved]
    return saved
  }

  async function removeHardware(id: string): Promise<void> {
    await kbApi.deleteHardware(cloudStore.apiBase, requireToken(), id)
    hardware.value = hardware.value.filter(h => h.id !== id)
  }

  async function savePreset(type: string, body: KbPresetInput): Promise<KbModulePreset> {
    const saved = await kbApi.upsertPreset(cloudStore.apiBase, requireToken(), type, body)
    presets.value = [...presets.value.filter(p => p.type !== type), saved]
    return saved
  }

  async function removePreset(type: string): Promise<void> {
    await kbApi.deletePreset(cloudStore.apiBase, requireToken(), type)
    presets.value = presets.value.filter(p => p.type !== type)
  }

  return {
    materials,
    appliances,
    hardware,
    presets,
    loaded,
    loading,
    error,
    engineMaterials,
    engineAppliances,
    engineHardware,
    enginePresets,
    materialsBySection,
    load,
    saveMaterial,
    removeMaterial,
    saveAppliance,
    removeAppliance,
    saveHardware,
    removeHardware,
    savePreset,
    removePreset,
  }
})
