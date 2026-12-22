import type {
  Module,
  PurchaseVariants,
  ServiceRates,
} from '@/engine/model/project'
import type { CurrencyCode } from '@/engine/pricing/currency'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { generateAllParts } from '@/engine/cabinet/generator'
import { createEmptyProject, sanitizeProject } from '@/engine/model/project'
import {
  convertAmount,
  sanitizeCurrency,
  sanitizeExchangeRates,
} from '@/engine/pricing/currency'
import { useCloudStore } from '../cloud'
import { createUndoHistory } from './history'
import {
  appendModule,
  cloneModules,
  deleteModuleRecursiveFrom,
  renumberModules,
  updateModuleIn,
} from './modules'
import { createSelectionSlice } from './selection'

export type {
  HardwareItem,
  Material,
  Module,
  PanelDef,
  Part,
  Project,
  PurchaseVariants,
  ServiceRates,
} from '@/engine/model/project'
export { DEFAULT_SERVICE_RATES } from '@/engine/model/project'

const HISTORY_LIMIT = 100
// Совпадающие теги подряд в этом окне склеиваются в один шаг undo.
const HISTORY_COALESCE_MS = 800

export const useProjectStore = defineStore('project', () => {
  const project = ref(createEmptyProject())
  const selection = createSelectionSlice(() => project.value.modules)
  const {
    currentModuleId,
    selectedModuleIds,
    setCurrentModule,
    setSelection,
    toggleModuleSelection,
    selectRangeTo,
    selectAllModules,
    clearSelection,
    resetSelection,
    pruneSelection,
  } = selection

  /**
   * Автосохранение проекта в облако (с debounce; без сессии — no-op).
   * Локальная персистенция удалена: проекты живут в бэкенде, а
   * неавторизованный редактор держит проект только в памяти.
   */
  function persist() {
    useCloudStore().scheduleAutosave()
  }

  const history = createUndoHistory<Module[]>({
    limit: HISTORY_LIMIT,
    coalesceMs: HISTORY_COALESCE_MS,
  })
  const canUndo = history.canUndo
  const canRedo = history.canRedo

  function commitHistory(tag = '') {
    history.record(cloneModules(project.value.modules), tag)
  }

  function resetHistory() {
    history.reset()
  }

  function undo(): boolean {
    const ok = history.undo(cloneModules(project.value.modules), (snapshot) => {
      project.value.modules = snapshot
      project.value.updatedAt = Date.now()
      pruneSelection()
      persist()
    })
    return ok
  }

  function redo(): boolean {
    const ok = history.redo(cloneModules(project.value.modules), (snapshot) => {
      project.value.modules = snapshot
      project.value.updatedAt = Date.now()
      pruneSelection()
      persist()
    })
    return ok
  }

  const modules = computed(() => project.value.modules)
  const materials = computed(() => project.value.materials)
  // Внимание: computed `hardware` намеренно не экспортируется —
  // источник фурнитуры теперь kbStore.engineHardware (база знаний).
  const parts = computed(() => project.value.parts)

  function addModule(module: Omit<Module, 'id' | 'number'>) {
    commitHistory()
    const newModule: Module = {
      ...module,
      id: crypto.randomUUID(),
      number: project.value.modules.length + 1,
    }
    // Immutable replacement: watchers on the modules reference must fire.
    appendModule(project.value, newModule)
    project.value.updatedAt = Date.now()
    persist()
    return newModule.id
  }

  /** Link (or unlink) the local project with its cloud copy. */
  function setCloudId(id: string | undefined) {
    if (id)
      project.value.cloudId = id
    else
      delete project.value.cloudId
    // Cloud-driven mutation: no autosave here, it would loop with saveCurrentProject.
  }

  /** Replace the local project with data loaded from the cloud (manual sync). */
  function loadCloudProject(data: unknown, cloudId: string): boolean {
    const loaded = sanitizeProject(data)
    if (!loaded)
      return false
    loaded.cloudId = cloudId
    loaded.updatedAt = Date.now()
    project.value = loaded
    resetHistory()
    resetSelection()
    return true
  }

  function updateModule(id: string, updates: Partial<Module>) {
    if (!updateModuleIn(project.value, id, updates))
      return
    project.value.updatedAt = Date.now()
    persist() // cloud autosave is debounced, so drag gestures coalesce there
  }

  /** Move a module in 3D space (mm). Rapid calls for one module coalesce into a single undo step. */
  function moveModule(
    id: string,
    position: { x: number, y: number, z: number },
  ) {
    commitHistory(`move-${id}`)
    updateModule(id, { position })
  }

  /**
   * Move several modules (group drag / nudge) as ONE undo step.
   * A non-empty tag coalesces consecutive calls (continuous gesture) —
   * unlike per-module `moveModule`, here the tag is shared by the whole group.
   */
  function moveModules(
    items: Array<{ id: string, position: { x: number, y: number, z: number } }>,
    tag = '',
  ) {
    commitHistory(tag)
    for (const { id, position } of items)
      updateModule(id, { position })
  }

  /** Rotate a module around the Y axis (degrees). Rapid calls for one module coalesce. */
  function rotateModuleY(id: string, y: number) {
    commitHistory(`rotate-${id}`)
    const mod = project.value.modules.find(m => m.id === id)
    if (mod)
      updateModule(id, { rotation: { ...mod.rotation, y } })
  }

  function deleteModule(id: string) {
    commitHistory()
    deleteModuleRecursiveFrom(project.value, id)
    renumberModules(project.value)
    project.value.updatedAt = Date.now()
    pruneSelection()
    persist()
  }

  /** Удалить все выделенные модули (рекурсивно вместе с дочерними) одним шагом undo. */
  function deleteSelected() {
    if (selectedModuleIds.value.length === 0)
      return
    commitHistory()
    // Собираем замыкание потомков выбранных модулей, чтобы не удалить
    // один и тот же ребёнок дважды и не оставить «висячих» parentId.
    const toDelete = new Set<string>()
    const queue = [...selectedModuleIds.value]
    while (queue.length > 0) {
      const id = queue.pop()!
      if (toDelete.has(id))
        continue
      toDelete.add(id)
      for (const m of project.value.modules) {
        if (m.parentId === id)
          queue.push(m.id)
      }
    }
    project.value.modules = project.value.modules.filter(m => !toDelete.has(m.id))
    selectedModuleIds.value = []
    project.value.updatedAt = Date.now()
    pruneSelection()
    persist()
  }

  function generateParts() {
    const materialId
      = project.value.settings.defaultMaterialId
        || project.value.materials[0]?.id
        || ''
    project.value.parts = generateAllParts(project.value.modules, materialId)
    project.value.updatedAt = Date.now()
    persist()
    return project.value.parts.length
  }

  function exportProject(): string {
    return JSON.stringify(project.value, null, 2)
  }

  function importProject(json: string) {
    try {
      const imported = sanitizeProject(JSON.parse(json))
      if (!imported)
        return false
      project.value = imported
      project.value.updatedAt = Date.now()
      resetHistory()
      resetSelection()
      persist()
      return true
    } catch {
      return false
    }
  }

  function newProject() {
    project.value = createEmptyProject()
    resetHistory()
    resetSelection()
    persist()
  }

  /** Convert a price stored in `from` (supplier currency) into the project currency. */
  function convertPrice(
    amount: number | undefined,
    from?: CurrencyCode,
  ): number {
    if (typeof amount !== 'number' || !Number.isFinite(amount))
      return 0
    return convertAmount(
      amount,
      from ?? project.value.currency,
      project.value.currency,
      project.value.exchangeRates,
    )
  }

  /** Set the project display currency (BYN by default). */
  function setProjectCurrency(code: CurrencyCode) {
    project.value.currency = sanitizeCurrency(code)
    project.value.updatedAt = Date.now()
    persist()
  }

  /** Set an exchange rate (units of `code` per 1 BYN). BYN stays the base (1). */
  function setExchangeRate(code: CurrencyCode, rate: number) {
    if (code === 'BYN')
      return
    if (!Number.isFinite(rate) || rate <= 0)
      return
    project.value.exchangeRates = sanitizeExchangeRates({
      ...project.value.exchangeRates,
      [code]: rate,
    })
    project.value.updatedAt = Date.now()
    persist()
  }

  /** Set a local service rate (BYN) used by the offline quote fallback. */
  function setServiceRate(service: keyof ServiceRates, rate: number) {
    if (!Number.isFinite(rate) || rate < 0)
      return
    project.value.settings.serviceRates = {
      ...project.value.settings.serviceRates,
      [service]: rate,
    }
    project.value.updatedAt = Date.now()
    persist()
  }

  /** Choose a purchase variant (supplier) for a quote row; empty id = best. */
  function setVariantSelection(
    group: keyof PurchaseVariants,
    rowKey: string,
    supplierId: string,
  ) {
    const variants = project.value.purchaseVariants
    const map = { ...variants[group] }
    if (supplierId)
      map[rowKey] = supplierId
    else
      delete map[rowKey]
    project.value.purchaseVariants = { ...variants, [group]: map }
    project.value.updatedAt = Date.now()
    persist()
  }

  return {
    project,
    currentModuleId,
    modules,
    materials,
    parts,
    convertPrice,
    setProjectCurrency,
    setExchangeRate,
    setServiceRate,
    setVariantSelection,
    addModule,
    updateModule,
    deleteModule,
    deleteSelected,
    moveModule,
    moveModules,
    rotateModuleY,
    setCloudId,
    loadCloudProject,
    canUndo,
    canRedo,
    undo,
    redo,
    setCurrentModule,
    selectedModuleIds,
    setSelection,
    toggleModuleSelection,
    selectRangeTo,
    selectAllModules,
    clearSelection,
    generateParts,
    exportProject,
    importProject,
    newProject,
  }
})
