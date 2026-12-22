import type { CurrencyCode, ExchangeRates } from '@/engine/pricing/currency'
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { generateAllParts } from '@/engine/cabinet/generator'
import {
  convertAmount,
  DEFAULT_EXCHANGE_RATES,
  sanitizeCurrency,
  sanitizeExchangeRates,
} from '@/engine/pricing/currency'
import { supplierCurrency } from '@/engine/pricing/suppliers'
import { useCloudStore } from './cloud'

export interface Material {
  id: string
  name: string
  type: 'ldsp' | 'mdf' | 'acrylic' | 'glass' | 'edge' | 'countertop'
  thickness: number // mm
  textureUrl?: string
  color?: string
  pricePerSheet?: number // in the supplier's currency (see priceCurrency)
  priceCurrency?: CurrencyCode // currency pricePerSheet is stored in; defaults to project currency
  sheetSize?: { width: number, height: number } // mm
  vendor?: string
  supplierId?: string
  decorCode?: string
}

export interface HardwareItem {
  id: string
  name: string
  category:
    | 'hinge'
    | 'drawer_slide'
    | 'lift_system'
    | 'sliding_door'
    | 'leg'
    | 'connector'
    | 'handle'
  brand: 'blum' | 'hettich' | 'gtv' | 'boyard' | 'generic'
  article: string
  specs: Record<string, string | number | boolean>
  price?: number // in the supplier's currency (see priceCurrency)
  priceCurrency?: CurrencyCode // defaults to the brand's supplier currency
  compatibleWith: string[] // module types
}

/**
 * Ставки услуг (BYN) для локального офлайн-расчёта сметы без бэкенда.
 * Синхронизированы со seed бэкенда (proraspil): 0,9 BYN/м², 1,5 BYN/п.м, 0,5 BYN/отв.
 */
export interface ServiceRates {
  cutting: number // распил, BYN/м²
  edgeBanding: number // кромка ПВХ, BYN/п.м
  boring: number // присадка, BYN/отверстие
}

export const DEFAULT_SERVICE_RATES: ServiceRates = {
  cutting: 0.9,
  edgeBanding: 1.5,
  boring: 0.5,
}

/**
 * Выбор поставщика закупки по строкам сметы: ключ строки -> supplier_id.
 * Пустой Record = используется лучший (дешевый) вариант бэкенда.
 */
export interface PurchaseVariants {
  materials: Record<string, string>
  hardware: Record<string, string>
  services: Record<string, string>
}

function emptyVariants(): PurchaseVariants {
  return { materials: {}, hardware: {}, services: {} }
}

function sanitizeStringMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string' && k && v)
        out[k] = v
    }
  }
  return out
}

function sanitizePurchaseVariants(raw: unknown): PurchaseVariants {
  const r = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {}
  return {
    materials: sanitizeStringMap(r.materials),
    hardware: sanitizeStringMap(r.hardware),
    services: sanitizeStringMap(r.services),
  }
}

function sanitizeServiceRates(raw: unknown): ServiceRates {
  const r = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {}
  const num = (v: unknown, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback
  return {
    cutting: num(r.cutting, DEFAULT_SERVICE_RATES.cutting),
    edgeBanding: num(r.edgeBanding, DEFAULT_SERVICE_RATES.edgeBanding),
    boring: num(r.boring, DEFAULT_SERVICE_RATES.boring),
  }
}

export interface Part {
  id: string
  name: string
  width: number
  height: number
  depth: number // thickness
  materialId: string
  quantity: number
  edgeBanding: { top: boolean, right: boolean, bottom: boolean, left: boolean }
  grainDirection: 'horizontal' | 'vertical' | 'none'
  metadata?: Record<string, unknown>
}

/**
 * Панель произвольного модуля (конструктор): плита в локальных координатах
 * модуля. Начало — левый нижний задний угол габаритного короба; ось Z
 * направлена к зрителю (перед модуля). Наименьший из размеров sx/sy/sz —
 * толщина плиты, два других — размеры плоскости раскроя.
 */
export interface PanelDef {
  id: string
  name: string
  /** Минимальный угол панели в мм от начала координат модуля. */
  x: number
  y: number
  z: number
  /** Габариты вдоль осей X/Y/Z в мм (один из них — толщина). */
  sx: number
  sy: number
  sz: number
}

export interface Module {
  id: string
  type:
    | 'cabinet'
    | 'wall_cabinet'
    | 'base_cabinet'
    | 'corner_cabinet'
    | 'corner_angled'
    | 'drawer'
    | 'drawer_unit'
    | 'cargo'
    | 'shelf'
    | 'door_swing'
    | 'door_sliding'
    | 'appliance'
    | 'custom'
  name: string
  position: { x: number, y: number, z: number }
  rotation: { x: number, y: number, z: number }
  dimensions: { width: number, height: number, depth: number }
  parameters: Record<string, number | string | boolean>
  /** Панели модуля типа 'custom' (конструктор); у остальных типов нет. */
  panels?: PanelDef[]
  children: string[] // child module IDs
  parentId?: string
}

export interface Project {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  currency: CurrencyCode
  exchangeRates: ExchangeRates
  modules: Module[]
  materials: Material[]
  /**
   * Legacy-поле: источник фурнитуры — база знаний (kbStore.engineHardware).
   * Держится пустым, сохраняется только для совместимости облачных проектов.
   */
  hardware: HardwareItem[]
  parts: Part[]
  settings: {
    defaultMaterialId: string
    edgeBandingThickness: number
    sawKerf: number
    grainDirection: 'horizontal' | 'vertical'
    /** Ставки услуг для локального офлайн-расчёта сметы (BYN). */
    serviceRates: ServiceRates
  }
  /** Выбор поставщиков по строкам сметы (пусто = лучший вариант). */
  purchaseVariants: PurchaseVariants
  /** Server-side project id when linked with the cloud (manual sync). */
  cloudId?: string
}

export const useProjectStore = defineStore('project', () => {
  const project = ref<Project>({
    id: crypto.randomUUID(),
    name: 'Новый проект',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    currency: 'BYN',
    exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
    modules: [],
    materials: getDefaultMaterials(),
    hardware: [],
    parts: [],
    settings: {
      defaultMaterialId: '',
      edgeBandingThickness: 0.8,
      sawKerf: 3,
      grainDirection: 'vertical',
      serviceRates: { ...DEFAULT_SERVICE_RATES },
    },
    purchaseVariants: emptyVariants(),
  })

  const currentModuleId = ref<string | null>(null)

  // --- Множественное выделение модулей ---
  /** id выделенных модулей в порядке выделения; источник истины для UI. */
  const selectedModuleIds = ref<string[]>([])
  /** Якорь для Shift-выделения диапазона (последняя «одиночная» точка). */
  const selectionAnchorId = ref<string | null>(null)

  /**
   * Держит выделение в согласии с набором модулей: после удаления,
   * undo/redo, импорта или загрузки из облака «мёртвые» id исчезают,
   * currentModuleId обнуляется, если его модуля больше нет.
   */
  function pruneSelection() {
    const alive = new Set(project.value.modules.map(m => m.id))
    const next = selectedModuleIds.value.filter(id => alive.has(id))
    if (next.length !== selectedModuleIds.value.length)
      selectedModuleIds.value = next
    if (currentModuleId.value && !alive.has(currentModuleId.value)) {
      currentModuleId.value = null
      selectionAnchorId.value = null
    }
  }

  watch(() => project.value.modules, pruneSelection)

  // --- Undo/redo history ---
  const HISTORY_LIMIT = 100
  // Consecutive commits with the same tag inside this window collapse into one undo step.
  const COALESCE_MS = 800

  /**
   * Autosave the project to the cloud (debounced; no-op without a session).
   * Local-first persistence was removed: projects live in the backend, and an
   * unauthenticated editor keeps its project in memory only.
   */
  function persist() {
    useCloudStore().scheduleAutosave()
  }
  const historyPast = ref<Module[][]>([])
  const historyFuture = ref<Module[][]>([])
  let lastHistoryTag = ''
  let lastHistoryTime = 0

  const canUndo = computed(() => historyPast.value.length > 0)
  const canRedo = computed(() => historyFuture.value.length > 0)

  function cloneModules(list: Module[]): Module[] {
    return list.map(m => ({
      ...m,
      position: { ...m.position },
      rotation: { ...m.rotation },
      dimensions: { ...m.dimensions },
      parameters: { ...m.parameters },
      children: [...m.children],
    }))
  }

  /**
   * Snapshot the current modules array BEFORE a mutation.
   * Calls sharing a tag within COALESCE_MS are coalesced into a single undo step
   * (used for drag gestures and arrow-key nudges); an empty tag always pushes.
   */
  function commitHistory(tag = '') {
    const now = Date.now()
    if (
      tag !== ''
      && tag === lastHistoryTag
      && now - lastHistoryTime < COALESCE_MS
    ) {
      lastHistoryTime = now // sliding window: a continuous gesture stays one step
      return
    }
    historyPast.value.push(cloneModules(project.value.modules))
    if (historyPast.value.length > HISTORY_LIMIT)
      historyPast.value.shift()
    historyFuture.value = []
    lastHistoryTag = tag
    lastHistoryTime = now
  }

  function resetHistory() {
    historyPast.value = []
    historyFuture.value = []
    lastHistoryTag = ''
    lastHistoryTime = 0
  }

  function undo(): boolean {
    if (historyPast.value.length === 0)
      return false
    historyFuture.value.push(cloneModules(project.value.modules))
    project.value.modules = historyPast.value.pop()!
    lastHistoryTag = '' // next commit starts a fresh step
    project.value.updatedAt = Date.now()
    pruneSelection()
    persist()
    return true
  }

  function redo(): boolean {
    if (historyFuture.value.length === 0)
      return false
    historyPast.value.push(cloneModules(project.value.modules))
    project.value.modules = historyFuture.value.pop()!
    lastHistoryTag = ''
    project.value.updatedAt = Date.now()
    pruneSelection()
    persist()
    return true
  }

  const modules = computed(() => project.value.modules)
  const materials = computed(() => project.value.materials)
  // Внимание: computed `hardware` намеренно не экспортируется —
  // источник фурнитуры теперь kbStore.engineHardware (база знаний).
  const parts = computed(() => project.value.parts)

  function getDefaultMaterials(): Material[] {
    return [
      {
        id: 'ldsp-16-white',
        name: 'ЛДСП 16мм Белый',
        type: 'ldsp',
        thickness: 16,
        color: '#ffffff',
        pricePerSheet: 1200,
        priceCurrency: supplierCurrency('egger'),
        sheetSize: { width: 2800, height: 2070 },
        vendor: 'EGGER',
        supplierId: 'egger',
        decorCode: 'W980',
      },
      {
        id: 'ldsp-18-oak',
        name: 'ЛДСП 18мм Дуб натуральный',
        type: 'ldsp',
        thickness: 18,
        color: '#d4a574',
        pricePerSheet: 1450,
        priceCurrency: supplierCurrency('kronospan'),
        sheetSize: { width: 2800, height: 2070 },
        vendor: 'Kronospan',
        supplierId: 'kronospan',
        decorCode: 'D01',
      },
      {
        id: 'mdf-16-paint',
        name: 'МДФ 16мм под покраску',
        type: 'mdf',
        thickness: 16,
        color: '#f5f0e8',
        pricePerSheet: 1800,
        priceCurrency: 'BYN',
        sheetSize: { width: 2800, height: 2070 },
      },
      {
        id: 'edge-white-08',
        name: 'Кромка ПВХ 0.8мм Белая',
        type: 'edge',
        thickness: 0.8,
        color: '#ffffff',
        pricePerSheet: 50,
        priceCurrency: 'BYN',
      },
      {
        id: 'edge-oak-08',
        name: 'Кромка ПВХ 0.8мм Дуб',
        type: 'edge',
        thickness: 0.8,
        color: '#d4a574',
        pricePerSheet: 55,
        priceCurrency: 'BYN',
      },
    ]
  }

  function addModule(module: Omit<Module, 'id'>) {
    commitHistory()
    const newModule: Module = { ...module, id: crypto.randomUUID() }
    // Immutable replacement: watchers on the modules reference must fire.
    project.value.modules = [...project.value.modules, newModule]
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
    selectedModuleIds.value = []
    currentModuleId.value = null
    selectionAnchorId.value = null
    return true
  }

  function updateModule(id: string, updates: Partial<Module>) {
    const idx = project.value.modules.findIndex(m => m.id === id)
    if (idx < 0)
      return
    // Replace the array reference so every watcher/computed sees a fresh snapshot.
    const next = project.value.modules.slice()
    next[idx] = { ...project.value.modules[idx]!, ...updates }
    project.value.modules = next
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
    deleteModuleRecursive(id)
    project.value.updatedAt = Date.now()
    pruneSelection()
    persist()
  }

  function deleteModuleRecursive(id: string) {
    // Also delete children recursively
    const childrenToDelete = project.value.modules
      .filter(m => m.parentId === id)
      .map(m => m.id)
    project.value.modules = project.value.modules.filter(m => m.id !== id)
    childrenToDelete.forEach(childId => deleteModuleRecursive(childId))
  }

  /**
   * Задать выделение списком id (порядок сохраняется, дубликаты и
   * «мёртвые» id отбрасываются). currentModuleId — совместимое поле
   * «последний выбранный»: равный последнему в списке или null.
   */
  function setSelection(ids: string[]) {
    const alive = new Set(project.value.modules.map(m => m.id))
    const next: string[] = []
    for (const id of ids) {
      if (alive.has(id) && !next.includes(id))
        next.push(id)
    }
    selectedModuleIds.value = next
    currentModuleId.value = next.length > 0 ? next[next.length - 1]! : null
    selectionAnchorId.value = currentModuleId.value
  }

  /** Ctrl/Cmd-клик: добавить или убрать модуль в выделении. */
  function toggleModuleSelection(id: string) {
    const cur = selectedModuleIds.value
    const next = cur.includes(id)
      ? cur.filter(x => x !== id)
      : [...cur, id]
    selectedModuleIds.value = next
    currentModuleId.value = next.includes(id) ? id : null
    selectionAnchorId.value = id
  }

  /**
   * Shift-клик: выделить диапазон от якоря до кликнутого модуля
   * (порядок в дереве). Якорь при этом НЕ сдвигается — как в файловых
   * менеджерах: диапазон тянется от последней «одиночной» точки.
   */
  function selectRangeTo(id: string) {
    const mods = project.value.modules
    const to = mods.findIndex(m => m.id === id)
    if (to < 0)
      return
    const anchorBefore = selectionAnchorId.value
    let from = anchorBefore
      ? mods.findIndex(m => m.id === anchorBefore)
      : -1
    if (from < 0 && currentModuleId.value)
      from = mods.findIndex(m => m.id === currentModuleId.value)
    if (from < 0)
      from = to
    const [a, b] = from <= to ? [from, to] : [to, from]
    setSelection(mods.slice(a, b + 1).map(m => m.id))
    // setSelection ставит якорь на «последний выбранный» — возвращаем якорь
    // диапазона, чтобы следующее расширение тянуло от той же точки.
    if (anchorBefore && mods.some(m => m.id === anchorBefore))
      selectionAnchorId.value = anchorBefore
    else
      selectionAnchorId.value = currentModuleId.value
  }

  /** Ctrl+A: выделить все модули проекта. */
  function selectAllModules() {
    setSelection(project.value.modules.map(m => m.id))
  }

  /** Снять выделение (пустой клик по фону, Escape). */
  function clearSelection() {
    setSelection([])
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

  function setCurrentModule(id: string | null) {
    if (id === null)
      clearSelection()
    else
      setSelection([id])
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

  /** Validate an arbitrary parsed JSON value and normalize it into a Project. */
  function sanitizeProject(raw: unknown): Project | null {
    if (typeof raw !== 'object' || raw === null)
      return null
    const r = raw as Record<string, unknown>
    if (!Array.isArray(r.modules) || !Array.isArray(r.materials))
      return null
    if (!Array.isArray(r.hardware) || !Array.isArray(r.parts))
      return null
    const settings = (
      typeof r.settings === 'object' && r.settings !== null ? r.settings : {}
    ) as Record<string, unknown>
    const project: Project = {
      id: typeof r.id === 'string' ? r.id : crypto.randomUUID(),
      name: typeof r.name === 'string' ? r.name : 'Новый проект',
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
      updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
      currency: sanitizeCurrency(r.currency),
      exchangeRates: sanitizeExchangeRates(r.exchangeRates),
      modules: r.modules as Module[],
      materials: r.materials as Material[],
      hardware: r.hardware as HardwareItem[],
      parts: r.parts as Part[],
      settings: {
        defaultMaterialId:
          typeof settings.defaultMaterialId === 'string'
            ? settings.defaultMaterialId
            : '',
        edgeBandingThickness:
          typeof settings.edgeBandingThickness === 'number'
            ? settings.edgeBandingThickness
            : 0.8,
        sawKerf: typeof settings.sawKerf === 'number' ? settings.sawKerf : 3,
        grainDirection:
          settings.grainDirection === 'horizontal'
          || settings.grainDirection === 'vertical'
            ? settings.grainDirection
            : 'vertical',
        serviceRates: sanitizeServiceRates(settings.serviceRates),
      },
      purchaseVariants: sanitizePurchaseVariants(r.purchaseVariants),
    }
    if (typeof r.cloudId === 'string' && r.cloudId)
      project.cloudId = r.cloudId
    return project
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
      persist()
      return true
    } catch {
      return false
    }
  }

  function newProject() {
    project.value = {
      id: crypto.randomUUID(),
      name: 'Новый проект',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      currency: 'BYN',
      exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
      modules: [],
      materials: getDefaultMaterials(),
      hardware: [],
      parts: [],
      settings: {
        defaultMaterialId: '',
        edgeBandingThickness: 0.8,
        sawKerf: 3,
        grainDirection: 'vertical',
        serviceRates: { ...DEFAULT_SERVICE_RATES },
      },
      purchaseVariants: emptyVariants(),
    }
    resetHistory()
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
    selectedModuleIds,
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
    setSelection,
    toggleModuleSelection,
    selectRangeTo,
    selectAllModules,
    clearSelection,
    setCloudId,
    loadCloudProject,
    canUndo,
    canRedo,
    undo,
    redo,
    setCurrentModule,
    generateParts,
    exportProject,
    importProject,
    newProject,
  }
})
