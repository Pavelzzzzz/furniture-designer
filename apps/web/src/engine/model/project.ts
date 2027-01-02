import type { DecorKind } from '@/engine/decor/catalog'
import type { CurrencyCode, ExchangeRates } from '@/engine/pricing/currency'
import type { RoomConfig } from '@/engine/room/room'
import { isDecorKind } from '@/engine/decor/catalog'
import {
  DEFAULT_EXCHANGE_RATES,
  sanitizeCurrency,
  sanitizeExchangeRates,
} from '@/engine/pricing/currency'
import { supplierCurrency } from '@/engine/pricing/suppliers'
import { defaultRoom, sanitizeRoom } from '@/engine/room/room'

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
  brand: string
  article: string
  specs: Record<string, string | number | boolean>
  price?: number // in the supplier's currency (see priceCurrency)
  priceCurrency?: CurrencyCode // defaults to the brand's supplier currency
  compatibleWith: string[] // module types
}

export type HardwareCategory = HardwareItem['category']

/**
 * Выбор конкретной модели фурнитуры по категории для проекта.
 * Пустое значение = автоматический подбор из каталога.
 */
export type HardwareSelection = Partial<Record<HardwareCategory, string>>

const HARDWARE_CATEGORIES: readonly HardwareCategory[] = [
  'hinge',
  'drawer_slide',
  'lift_system',
  'sliding_door',
  'leg',
  'connector',
  'handle',
]

function sanitizeHardwareSelection(raw: unknown): HardwareSelection {
  if (typeof raw !== 'object' || raw === null)
    return {}
  const source = raw as Record<string, unknown>
  const out: HardwareSelection = {}
  for (const category of HARDWARE_CATEGORIES) {
    const value = source[category]
    if (typeof value === 'string' && value.trim())
      out[category] = value
  }
  return out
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

export function emptyPurchaseVariants(): PurchaseVariants {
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
  /** Порядковый номер детали в проекте (1-based); проставляет generateAllParts. */
  number: number
  /** id модуля-владельца детали; '' — если владелец неизвестен (legacy-импорт). */
  moduleId: string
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
 * Количество деталей к производству в штуках: сумма quantity по всем
 * позициям. Единая метрика для Toolbar, раскроя, экспорта и КП
 * (в отличие от количества позиций — строк в списке деталей).
 */
export function countPartPieces(parts: readonly Pick<Part, 'quantity'>[]): number {
  return parts.reduce(
    (sum, p) => sum + (Number.isFinite(p.quantity) && p.quantity > 0 ? p.quantity : 0),
    0,
  )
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

/**
 * Допустимые габариты модуля: целые миллиметры 10…6000.
 * Меньше 10 мм — не деталь мебели, больше 6000 мм — заведомо ошибка ввода
 * (ломает раскрой/3D и смету).
 */
export const MODULE_DIMENSION_LIMITS = { min: 10, max: 6000 } as const

export interface ModuleDimensions { width: number, height: number, depth: number }

/** true, если значение — целое число в пределах MODULE_DIMENSION_LIMITS. */
export function isValidModuleDimension(value: number): boolean {
  return Number.isInteger(value)
    && value >= MODULE_DIMENSION_LIMITS.min
    && value <= MODULE_DIMENSION_LIMITS.max
}

/** Все три габарита валидны (целые мм 10…6000). */
export function hasValidModuleDimensions(dims: Partial<ModuleDimensions>): boolean {
  return isValidModuleDimension(dims.width ?? Number.NaN)
    && isValidModuleDimension(dims.height ?? Number.NaN)
    && isValidModuleDimension(dims.depth ?? Number.NaN)
}

/** Округлить до целых мм и ограничить диапазоном 10…6000. */
export function sanitizeModuleDimension(value: number): number {
  const n = Number.isFinite(value) ? value : MODULE_DIMENSION_LIMITS.min
  return Math.min(Math.max(Math.round(n), MODULE_DIMENSION_LIMITS.min), MODULE_DIMENSION_LIMITS.max)
}

/** Санитизация габаритов модуля (импорт/облако/правка): целые мм 10…6000. */
export function sanitizeModuleDimensions(
  dims: Partial<Record<keyof ModuleDimensions, unknown>>,
  fallback: ModuleDimensions = { width: 600, height: 800, depth: 600 },
): ModuleDimensions {
  const axis = (value: unknown, def: number): number =>
    sanitizeModuleDimension(
      typeof value === 'number' && Number.isFinite(value) ? value : def,
    )
  return {
    width: axis(dims.width, fallback.width),
    height: axis(dims.height, fallback.height),
    depth: axis(dims.depth, fallback.depth),
  }
}

export interface Module {
  id: string
  /** Порядковый номер модуля в проекте (1-based, порядок в массиве modules). */
  number: number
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
  dimensions: ModuleDimensions
  parameters: Record<string, number | string | boolean>
  /** Панели модуля типа 'custom' (конструктор); у остальных типов нет. */
  panels?: PanelDef[]
  children: string[] // child module IDs
  parentId?: string
}

/** Визуальный предмет декора в помещении (в детали и смету не входит). */
export interface DecorItem {
  id: string
  kind: DecorKind
  /** Координаты основания предмета, мм. */
  x: number
  y: number
  z: number
  /** Поворот вокруг Y, градусы. */
  rotationY: number
}

function sanitizeDecor(raw: unknown): DecorItem[] {
  if (!Array.isArray(raw))
    return []
  const out: DecorItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object')
      continue
    const r = item as Record<string, unknown>
    if (!isDecorKind(r.kind))
      continue
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
      kind: r.kind,
      x: n(r.x),
      y: n(r.y),
      z: n(r.z),
      rotationY: n(r.rotationY),
    })
  }
  return out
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
  /** Помещение: стены/пол/окна/двери/светильники (см. engine/room). */
  room: RoomConfig
  /** Декор сцены (растения, посуда и т.п.) — визуальный слой. */
  decor: DecorItem[]
  /**
   * Legacy-поле: источник фурнитуры — база знаний (kbStore.engineHardware).
   * Держится пустым, сохраняется только для совместимости облачных проектов.
   */
  hardware: HardwareItem[]
  parts: Part[]
  settings: {
    defaultMaterialId: string
    /** Материал столешниц; пусто — первый countertop-материал проекта. */
    countertopMaterialId: string
    edgeBandingThickness: number
    sawKerf: number
    grainDirection: 'horizontal' | 'vertical'
    /** Ставки услуг для локального офлайн-расчёта сметы (BYN). */
    serviceRates: ServiceRates
  }
  /** Выбор поставщиков по строкам сметы (пусто = лучший вариант). */
  purchaseVariants: PurchaseVariants
  /** Выбранные модели фурнитуры по категориям (пусто = автоподбор). */
  hardwareSelection: HardwareSelection
  /** Server-side project id when linked with the cloud (manual sync). */
  cloudId?: string
}

/** Материал столешницы по умолчанию (совпадает с записью каталога/БЗ). */
export const DEFAULT_COUNTERTOP_MATERIAL_ID = 'cat-top-postform-white-38'

/** Стартовые материалы нового проекта (локальный набор по умолчанию). */
export function defaultProjectMaterials(): Material[] {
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
    {
      id: DEFAULT_COUNTERTOP_MATERIAL_ID,
      name: 'Столешница постформинг 38мм белая',
      type: 'countertop',
      thickness: 38,
      color: '#FAFAF8',
      pricePerSheet: 70,
      priceCurrency: 'EUR',
      sheetSize: { width: 3000, height: 600 },
      vendor: 'Egger',
      supplierId: 'egger',
      decorCode: 'TOP-PF-WHITE-38',
    },
  ]
}

/** Новый пустой проект с дефолтными настройками. */
export function createEmptyProject(): Project {
  return {
    id: crypto.randomUUID(),
    name: 'Новый проект',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    currency: 'BYN',
    exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
    modules: [],
    materials: defaultProjectMaterials(),
    room: defaultRoom(),
    decor: [],
    hardware: [],
    parts: [],
    settings: {
      defaultMaterialId: '',
      countertopMaterialId: DEFAULT_COUNTERTOP_MATERIAL_ID,
      edgeBandingThickness: 0.8,
      sawKerf: 3,
      grainDirection: 'vertical',
      serviceRates: { ...DEFAULT_SERVICE_RATES },
    },
    purchaseVariants: emptyPurchaseVariants(),
    hardwareSelection: {},
  }
}

/**
 * Перенумерация модулей: 1..N в порядке массива (импорт, облачная загрузка).
 * Номера модулей — идентичность пользователя, порядок в массиве — источник истины.
 */
function normalizeModules(list: Module[]): Module[] {
  return list.map((m, i) => ({
    ...m,
    number: i + 1,
    dimensions: sanitizeModuleDimensions(m.dimensions ?? {}),
  }))
}

/**
 * Нормализация деталей после импорта: проставить moduleId legacy-деталям
 * ('' — владелец неизвестен) и перенумеровать 1..N в порядке массива.
 */
function normalizeParts(list: Part[]): Part[] {
  return list.map((p, i) => ({
    ...p,
    moduleId: typeof p.moduleId === 'string' ? p.moduleId : '',
    number: i + 1,
  }))
}

/** Validate an arbitrary parsed JSON value and normalize it into a Project. */
export function sanitizeProject(raw: unknown): Project | null {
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
    modules: normalizeModules(r.modules as Module[]),
    materials: r.materials as Material[],
    room: sanitizeRoom(r.room),
    decor: sanitizeDecor(r.decor),
    hardware: r.hardware as HardwareItem[],
    parts: normalizeParts(r.parts as Part[]),
    settings: {
      defaultMaterialId:
        typeof settings.defaultMaterialId === 'string'
          ? settings.defaultMaterialId
          : '',
      countertopMaterialId:
        typeof settings.countertopMaterialId === 'string'
          ? settings.countertopMaterialId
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
    hardwareSelection: sanitizeHardwareSelection(r.hardwareSelection),
  }
  if (typeof r.cloudId === 'string' && r.cloudId)
    project.cloudId = r.cloudId
  return project
}
