import type { KbAppliance, KbApplianceInput, KbHardware, KbHardwareInput, KbMaterial, KbMaterialInput, KbModulePreset, KbPresetInput } from '@/engine/cloud/kbApi'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { createKbCatalogProvider } from '@/engine/catalog/kbBackend'
import { kbApi } from '@/engine/cloud/kbApi'
import { t } from '@/i18n'
import { useCloudStore } from './cloud'

export {
  toEngineAppliance,
  toEngineHardware,
  toEngineMaterial,
  toEnginePreset,
} from '@/engine/catalog/kbBackend'

/**
 * База знаний (каталоги материалов, техники, фурнитуры и пресетов модулей).
 * Источник — backend /api/kb/*: без локального fallback; при недоступном
 * бэкенде стор остаётся пустым и отдаёт error для UI с повтором.
 * Доступ к данным для UI/движка — через порт `catalog` (`CatalogProvider`).
 */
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

  /** Порт каталогов: сортировка/маппинг KB-строк в типы движка. */
  const catalog = createKbCatalogProvider({
    materials: () => materials.value,
    appliances: () => appliances.value,
    hardware: () => hardware.value,
    presets: () => presets.value,
  })

  /** Совместимые computed-проекции поверх порта `catalog`. */
  const engineMaterials = computed(() => catalog.materials())
  const engineAppliances = computed(() => catalog.appliances())
  const engineHardware = computed(() => catalog.hardware())
  const enginePresets = computed(() => catalog.presets())

  /** Материалы заданной секции каталога (в типах движка). */
  function materialsBySection(section: string) {
    return catalog.materialsBySection(section)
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
        = e instanceof Error ? e.message : t('stores.kb.loadFailed')
      return false
    } finally {
      loading.value = false
    }
  }

  // --- Административный CRUD (требует токен администратора) ---

  function requireToken(): string {
    const token = cloudStore.token
    if (!token)
      throw new Error(t('stores.kb.loginRequired'))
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
    catalog,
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
