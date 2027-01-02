import type { SupplierOption } from '@/engine/materials/countertop'
import type {
  DecorItem,
  HardwareCategory,
  Material,
  Module,
  PurchaseVariants,
  ServiceRates,
} from '@/engine/model/project'
import type { CurrencyCode } from '@/engine/pricing/currency'
import type { RoomConfig, WallSide } from '@/engine/room/room'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { generateAllParts } from '@/engine/cabinet/generator'
import { decorModel } from '@/engine/decor/catalog'
import {
  resolveBaseMaterial,
  resolveCountertopMaterial,
} from '@/engine/materials/countertop'
import {
  countPartPieces,
  createEmptyProject,
  hasValidModuleDimensions,
  sanitizeModuleDimensions,
  sanitizeProject,
} from '@/engine/model/project'
import {
  convertAmount,
  sanitizeCurrency,
  sanitizeExchangeRates,
} from '@/engine/pricing/currency'
import { materialSelectionKey } from '@/engine/pricing/quote'
import { clampRoomOpenings, fitRoomToModules, placeModuleAtWall } from '@/engine/room/room'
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
/** Черновик гостя (без входа): проект переживает перезагрузку вкладки. */
const GUEST_DRAFT_KEY = 'furniture-draft'
const GUEST_DRAFT_DEBOUNCE_MS = 300

function readGuestDraft(): string | null {
  try {
    return globalThis.localStorage?.getItem(GUEST_DRAFT_KEY) ?? null
  } catch {
    return null
  }
}

function clearGuestDraftStorage() {
  try {
    globalThis.localStorage?.removeItem(GUEST_DRAFT_KEY)
  } catch {
    // storage unavailable
  }
}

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

  let guestDraftTimer: ReturnType<typeof setTimeout> | null = null
  /** Время последней записи гостевого черновика в localStorage. */
  const guestDraftSavedAt = ref<number | null>(null)

  function writeGuestDraftNow(): boolean {
    try {
      globalThis.localStorage?.setItem(
        GUEST_DRAFT_KEY,
        JSON.stringify(project.value),
      )
      guestDraftSavedAt.value = Date.now()
      return true
    } catch {
      // storage unavailable (private mode / quota)
      return false
    }
  }

  /**
   * Автосохранение: в аккаунт (debounce) при входе, иначе — локальный
   * черновик гостя в localStorage, чтобы работа без регистрации не терялась
   * при перезагрузке. При входе черновик переезжает в облако.
   */
  function persist() {
    const cloud = useCloudStore()
    if (cloud.isAuthenticated) {
      cloud.scheduleAutosave()
      return
    }
    if (guestDraftTimer)
      clearTimeout(guestDraftTimer)
    guestDraftTimer = setTimeout(() => {
      guestDraftTimer = null
      writeGuestDraftNow()
    }, GUEST_DRAFT_DEBOUNCE_MS)
  }

  /** Срочно записать отложенный гостевой черновик (pagehide/visibilitychange). */
  function flushGuestDraft(): boolean {
    if (!guestDraftTimer)
      return false
    clearTimeout(guestDraftTimer)
    guestDraftTimer = null
    return writeGuestDraftNow()
  }

  /** Восстановить гостевой черновик при старте (только без входа). */
  function loadGuestDraft(): boolean {
    if (useCloudStore().isAuthenticated)
      return false
    const raw = readGuestDraft()
    if (!raw)
      return false
    try {
      const loaded = sanitizeProject(JSON.parse(raw))
      if (!loaded)
        return false
      project.value = loaded
      resetHistory()
      resetSelection()
      return true
    } catch {
      return false
    }
  }

  /** Забрать гостевой черновик при входе в аккаунт (миграция в облако). */
  function migrateGuestDraft(): boolean {
    const raw = readGuestDraft()
    if (!raw)
      return false
    try {
      const loaded = sanitizeProject(JSON.parse(raw))
      if (!loaded)
        return false
      project.value = loaded
      resetHistory()
      resetSelection()
      clearGuestDraftStorage()
      return true
    } catch {
      return false
    }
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

  /** Переименовать проект с сохранением (автосейв/гостевой черновик). */
  function renameProject(name: string) {
    if (project.value.name === name)
      return
    project.value.name = name
    project.value.updatedAt = Date.now()
    persist()
  }

  /**
   * Добавить сразу несколько модулей одним шагом undo (мастера-сценарии,
   * групповой импорт). Возвращает id добавленных модулей в порядке массива.
   */
  function addModulesBatch(
    list: Array<Omit<Module, 'id' | 'number'>>,
  ): string[] {
    if (list.length === 0)
      return []
    commitHistory()
    const ids: string[] = []
    for (const module of list) {
      const newModule: Module = {
        ...module,
        id: crypto.randomUUID(),
        number: project.value.modules.length + 1,
      }
      appendModule(project.value, newModule)
      ids.push(newModule.id)
    }
    project.value.updatedAt = Date.now()
    persist()
    return ids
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
    const current = project.value.modules.find(m => m.id === id)
    if (!current)
      return
    // Габариты — всегда целые мм в пределах 10…6000 (защита раскроя/3D от
    // некорректного ввода: 0, отрицательных, дробных, огромных значений).
    const sanitized: Partial<Module> = updates.dimensions
      ? {
          ...updates,
          dimensions: sanitizeModuleDimensions({
            ...current.dimensions,
            ...updates.dimensions,
          }),
        }
      : updates
    if (!updateModuleIn(project.value, id, sanitized))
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
    // Блокируем расчёт при некорректных габаритах (целые 10…6000 мм):
    // иначе генератор строит отрицательные/нулевые детали и ломает раскрой.
    if (project.value.modules.some(m => !hasValidModuleDimensions(m.dimensions)))
      return 0
    const baseMaterial = resolveBaseMaterial(
      project.value.materials,
      project.value.settings.defaultMaterialId,
    )
    const materialId
      = baseMaterial?.id
        || project.value.settings.defaultMaterialId
        || project.value.materials[0]?.id
        || ''
    const countertopMaterial = resolveCountertopMaterial(
      project.value.materials,
      project.value.settings.countertopMaterialId,
    )
    project.value.parts = generateAllParts(project.value.modules, materialId, {
      countertopMaterial,
    })
    project.value.updatedAt = Date.now()
    persist()
    return countPartPieces(project.value.parts)
  }

  /** Добавить материал в проект; новая столешница сразу становится выбранной. */
  function addMaterial(material: Material): boolean {
    if (project.value.materials.some(m => m.id === material.id))
      return false
    project.value.materials.push({
      ...material,
      ...(material.sheetSize ? { sheetSize: { ...material.sheetSize } } : {}),
    })
    const isCountertop = material.type === 'countertop'
    if (isCountertop)
      project.value.settings.countertopMaterialId = material.id
    project.value.updatedAt = Date.now()
    if (isCountertop && project.value.parts.length > 0)
      generateParts()
    else
      persist()
    return true
  }

  /** Удалить материал проекта, поправив выбранные материалы корпуса/столешницы. */
  function removeMaterial(id: string): boolean {
    const index = project.value.materials.findIndex(m => m.id === id)
    if (index < 0)
      return false
    const [removed] = project.value.materials.splice(index, 1)
    const wasUsed = project.value.parts.some(p => p.materialId === id)
    if (project.value.settings.defaultMaterialId === id) {
      project.value.settings.defaultMaterialId
        = resolveBaseMaterial(project.value.materials, '')?.id ?? ''
    }
    if (project.value.settings.countertopMaterialId === id) {
      project.value.settings.countertopMaterialId
        = project.value.materials.find(m => m.type === 'countertop')?.id ?? ''
    }
    project.value.updatedAt = Date.now()
    if (wasUsed && project.value.parts.length > 0)
      generateParts()
    else
      persist()
    return Boolean(removed)
  }

  /** Выбрать основной материал корпуса/фасадов (не столешницу и не кромку). */
  function setDefaultMaterial(id: string): boolean {
    const material = project.value.materials.find(m => m.id === id)
    if (!material || material.type === 'countertop' || material.type === 'edge')
      return false
    if (project.value.settings.defaultMaterialId !== id) {
      project.value.settings.defaultMaterialId = id
      project.value.updatedAt = Date.now()
      if (project.value.parts.length > 0)
        generateParts()
      else
        persist()
    }
    return true
  }

  /** Выбрать материал столешницы (независимо от материала корпуса). */
  function setCountertopMaterial(id: string): boolean {
    const material = project.value.materials.find(
      m => m.id === id && m.type === 'countertop',
    )
    if (!material)
      return false
    if (project.value.settings.countertopMaterialId !== id) {
      project.value.settings.countertopMaterialId = id
      project.value.updatedAt = Date.now()
      if (project.value.parts.length > 0)
        generateParts()
      else
        persist()
    }
    return true
  }

  /** Размер плиты выбранной столешницы; при наличии деталей пересчитывает раскрой. */
  function setCountertopSlabSize(width: number, height: number): boolean {
    if (
      !Number.isFinite(width)
      || !Number.isFinite(height)
      || width <= 0
      || height <= 0
    ) {
      return false
    }
    const material = resolveCountertopMaterial(
      project.value.materials,
      project.value.settings.countertopMaterialId,
    )
    if (!material)
      return false
    const next = { width: Math.round(width), height: Math.round(height) }
    if (
      material.sheetSize?.width === next.width
      && material.sheetSize?.height === next.height
    ) {
      return true
    }
    material.sheetSize = next
    project.value.updatedAt = Date.now()
    if (project.value.parts.length > 0)
      generateParts()
    else
      persist()
    return true
  }

  /** Выбрать поставщика выбранной столешницы (и вариант в смете). */
  function setCountertopSupplier(option: Pick<
    SupplierOption,
    'id' | 'name' | 'fromPriceBook'
  >): boolean {
    const material = resolveCountertopMaterial(
      project.value.materials,
      project.value.settings.countertopMaterialId,
    )
    if (!material || !option.id)
      return false
    const isVendorFallback = option.id.startsWith('vendor:')
    if (isVendorFallback) {
      delete material.supplierId
      material.vendor = option.name
    } else {
      material.supplierId = option.id
      material.vendor = option.name
    }
    const key = materialSelectionKey(material.decorCode, material.name)
    const variants = project.value.purchaseVariants
    const map = { ...variants.materials }
    if (isVendorFallback)
      delete map[key]
    else
      map[key] = option.id
    project.value.purchaseVariants = { ...variants, materials: map }
    project.value.updatedAt = Date.now()
    persist()
    return true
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

  /** Открыть публичный/расшаренный проект как собственную копию (без cloudId). */
  function loadSharedProject(data: unknown): boolean {
    const loaded = sanitizeProject(data)
    if (!loaded)
      return false
    delete loaded.cloudId
    loaded.updatedAt = Date.now()
    project.value = loaded
    resetHistory()
    resetSelection()
    persist()
    return true
  }

  function newProject() {
    project.value = createEmptyProject()
    resetHistory()
    resetSelection()
    clearGuestDraftStorage()
    persist()
  }

  // === Помещение, свет и декор ===

  /** Обновить параметры комнаты (частичный патч). */
  function updateRoom(patch: Partial<RoomConfig>) {
    project.value.room = clampRoomOpenings({ ...project.value.room, ...patch })
    project.value.updatedAt = Date.now()
    persist()
  }

  /** Подогнать комнату под габарит расставленной мебели. */
  function fitRoom() {
    project.value.room = fitRoomToModules(project.value.modules, project.value.room)
    project.value.updatedAt = Date.now()
    persist()
  }

  /** Поставить текущий модуль вплотную к выбранной стене комнаты. */
  function snapCurrentModuleToWall(wall: WallSide): boolean {
    const mod = project.value.modules.find(m => m.id === currentModuleId.value)
    if (!mod)
      return false
    commitHistory()
    const placed = placeModuleAtWall(mod, wall, project.value.room)
    updateModuleIn(project.value, mod.id, {
      position: placed.position,
      rotation: { ...mod.rotation, y: placed.rotationY },
    })
    project.value.updatedAt = Date.now()
    persist()
    return true
  }

  /** Добавить предмет декора в комнату (на пол или на поверхность y). */
  function addDecor(kind: string, at?: Partial<Pick<DecorItem, 'x' | 'y' | 'z'>>): string | null {
    const model = decorModel(kind)
    if (!model)
      return null
    const item: DecorItem = {
      id: crypto.randomUUID(),
      kind: model.kind,
      x: at?.x ?? 0,
      y: at?.y ?? 0,
      z: at?.z ?? 0,
      rotationY: 0,
    }
    project.value.decor = [...project.value.decor, item]
    project.value.updatedAt = Date.now()
    persist()
    return item.id
  }

  function updateDecor(id: string, patch: Partial<Omit<DecorItem, 'id' | 'kind'>>) {
    project.value.decor = project.value.decor.map(d =>
      d.id === id ? { ...d, ...patch } : d,
    )
    project.value.updatedAt = Date.now()
    persist()
  }

  function removeDecor(id: string) {
    project.value.decor = project.value.decor.filter(d => d.id !== id)
    project.value.updatedAt = Date.now()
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

  /** Выбрать модель фурнитуры категории; пустой id возвращает автоподбор. */
  function setHardwareSelection(category: HardwareCategory, itemId: string) {
    const next = { ...project.value.hardwareSelection }
    if (itemId)
      next[category] = itemId
    else
      delete next[category]
    project.value.hardwareSelection = next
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
    guestDraftSavedAt,
    flushGuestDraft,
    convertPrice,
    setProjectCurrency,
    setExchangeRate,
    setServiceRate,
    setHardwareSelection,
    setVariantSelection,
    addMaterial,
    removeMaterial,
    setDefaultMaterial,
    setCountertopMaterial,
    setCountertopSlabSize,
    setCountertopSupplier,
    addModule,
    addModulesBatch,
    renameProject,
    updateModule,
    deleteModule,
    deleteSelected,
    moveModule,
    moveModules,
    rotateModuleY,
    updateRoom,
    fitRoom,
    snapCurrentModuleToWall,
    addDecor,
    updateDecor,
    removeDecor,
    loadGuestDraft,
    migrateGuestDraft,
    loadSharedProject,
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
