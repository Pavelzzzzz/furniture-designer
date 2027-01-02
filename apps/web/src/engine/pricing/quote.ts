import type {
  HardwareCategory,
  HardwareItem,
  HardwareSelection,
  Material,
  Module,
  Part,
  PurchaseVariants,
  ServiceRates,
} from '@/engine/model/project'
/**
 * Фаза 1: смета производства — DTO, сборка запроса и локальный офлайн-расчёт.
 *
 * DTO повторяют snake_case-контракт бэкенда (POST /api/quote):
 * - QuoteRequestDto  -> { materials[], hardware[], services{}, rates{} }
 * - QuoteResponseDto -> { currency, materials[], hardware[], services[], best_total }
 *
 * `buildQuoteRequest` собирает quantities из проекта (детали -> листы через
 * гильотинный раскрой, фурнитура -> категории, услуги -> м²/п.м/отверстия).
 * `localQuote` — офлайн-фallback с теми же формами: цены берутся из проекта
 * (material.pricePerSheet, hardware item.price, settings.serviceRates).
 */
import type { CurrencyCode, ExchangeRates } from '@/engine/pricing/currency'
import {
  applianceById,
  applianceCategoryKey,
} from '@/engine/appliances/catalog'
import { countBoringHoles } from '@/engine/boring'
import { selectAllHardware } from '@/engine/hardware/selector'
import { guillotineNest } from '@/engine/nesting/guillotine'

// === DTO: прайс-бук (GET /api/prices) ===

export type SupplierKindDto = 'material' | 'hardware' | 'service'

export interface SupplierDto {
  id: string
  name: string
  kind: SupplierKindDto
  currency: CurrencyCode
  contact?: string | null
  note?: string | null
}

export interface MaterialPriceDto {
  id: number
  supplier_id: string
  article?: string | null
  name: string
  /** Тип материала (ldsp | mdf | ...), добавлен нормализацией БД. */
  type?: string
  thickness_mm: number
  price: number
  currency: CurrencyCode
  unit: string
  note?: string | null
}

export interface HardwarePriceDto {
  id: number
  supplier_id: string
  article?: string | null
  name: string
  category: string
  price: number
  currency: CurrencyCode
  unit: string
  note?: string | null
}

export interface ServiceRateDto {
  id: number
  supplier_id: string
  service: string // cutting | edge_banding | boring
  unit: string // m2 | m | hole
  price: number
  currency: CurrencyCode
  note?: string | null
}

export interface PriceBookDto {
  suppliers: SupplierDto[]
  material_prices: MaterialPriceDto[]
  hardware_prices: HardwarePriceDto[]
  service_rates: ServiceRateDto[]
}

// === DTO: запрос/ответ сметы ===

export interface QuoteMaterialLineReq {
  article?: string | null
  name: string
  thickness_mm?: number | null
  sheets: number
}

export interface QuoteHardwareLineReq {
  category: string
  /** Артикул явно выбранной пользователем модели; пусто — все варианты категории. */
  article?: string | null
  quantity: number
}

export interface QuoteServiceLinesReq {
  cutting_m2: number
  edge_banding_m: number
  boring_holes: number
}

export interface QuoteRequestDto {
  materials: QuoteMaterialLineReq[]
  hardware: QuoteHardwareLineReq[]
  services: QuoteServiceLinesReq
  /** Множители пересчёта в BYN: { "EUR": 3.35, ... }. Отсутствующие = 1.0. */
  rates: Record<string, number>
}

export interface PriceVariantDto {
  supplier_id: string
  supplier_name: string
  price: number
  currency: string
  price_byn: number
  total: number
  is_best: boolean
  note?: string | null
}

export interface MaterialQuoteLineDto {
  name: string
  article?: string | null
  sheets: number
  variants: PriceVariantDto[]
  best_total: number
}

export interface HardwareQuoteLineDto {
  category: string
  quantity: number
  variants: PriceVariantDto[]
  best_total: number
}

export interface ServiceQuoteLineDto {
  service: string
  quantity: number
  unit: string
  variants: PriceVariantDto[]
  best_total: number
}

export interface QuoteResponseDto {
  currency: string
  materials: MaterialQuoteLineDto[]
  hardware: HardwareQuoteLineDto[]
  services: ServiceQuoteLineDto[]
  best_total: number
}

// === Хелперы ===

/** Лист ЛДСП по умолчанию, мм (станд 2800×2070). */
export const DEFAULT_SHEET_SIZE = { width: 2800, height: 2070 }

/**
 * Курсы проекта (units of `code` per 1 BYN) -> множители в BYN для бэкенда
 * (BYN per 1 unit of `code`). BYN всегда 1.
 */
export function ratesToBynMultipliers(
  rates: ExchangeRates,
): Record<string, number> {
  const out: Record<string, number> = { BYN: 1 }
  for (const [code, perByn] of Object.entries(rates)) {
    if (code === 'BYN')
      continue
    if (Number.isFinite(perByn) && perByn > 0)
      out[code] = 1 / perByn
  }
  return out
}

/** Ключ строки материала: артикул (если задан), иначе название. */
export function materialSelectionKey(
  article: string | null | undefined,
  name: string,
): string {
  return article?.trim() || name.trim()
}

/** Ключ строки выбора закупки: материал — по артикулу/названию. */
export function materialRowKey(row: MaterialQuoteLineDto): string {
  return materialSelectionKey(row.article, row.name)
}

/** Сумма по строке с учётом выбранного пользователем варианта (или лучшей). */
export function rowTotalWithSelection(
  variants: PriceVariantDto[],
  bestTotal: number,
  selectedSupplierId?: string,
): number {
  if (selectedSupplierId) {
    const v = variants.find(x => x.supplier_id === selectedSupplierId)
    if (v)
      return v.total
  }
  return bestTotal
}

export interface QuoteTotals {
  /** Сумма лучших вариантов по всем строкам. */
  best: number
  /** Сумма с учётом пользовательского выбора поставщиков. */
  selected: number
}

/** Итоговые суммы сметы в валюте проекта (BYN на проводе бэкенда). */
export function quoteTotals(
  quote: QuoteResponseDto | null,
  selection: PurchaseVariants | undefined,
): QuoteTotals {
  if (!quote)
    return { best: 0, selected: 0 }
  let best = 0
  let selected = 0
  for (const row of quote.materials) {
    best += row.best_total
    selected += rowTotalWithSelection(
      row.variants,
      row.best_total,
      selection?.materials[materialRowKey(row)],
    )
  }
  for (const row of quote.hardware) {
    best += row.best_total
    selected += rowTotalWithSelection(
      row.variants,
      row.best_total,
      selection?.hardware[row.category],
    )
  }
  for (const row of quote.services) {
    best += row.best_total
    selected += rowTotalWithSelection(
      row.variants,
      row.best_total,
      selection?.services[row.service],
    )
  }
  return { best, selected }
}

// === Сборка запроса из проекта ===

interface ProjectLike {
  currency: CurrencyCode
  exchangeRates: ExchangeRates
  modules: Module[]
  materials: Material[]
  hardware: HardwareItem[]
  hardwareSelection?: HardwareSelection
  parts: Part[]
  settings: { sawKerf: number }
}

/** Количество листов под материал: гильотинный раскрой по листу материала. */
export function sheetsNeeded(
  parts: Part[],
  material: ProjectLike['materials'][number] | undefined,
  kerf: number,
): number {
  if (parts.length === 0)
    return 0
  const size = material?.sheetSize ?? DEFAULT_SHEET_SIZE
  const res = guillotineNest(parts, size.width, size.height, kerf)
  return res.totalSheets
}

/** Площадь распил, м² (сумма площадей всех деталей с учётом количества). */
export function cuttingAreaM2(parts: Part[]): number {
  return parts.reduce((s, p) => s + (p.width * p.height * p.quantity) / 1e6, 0)
}

/** Длина кромки, п.м: торец top/bottom = ширина, left/right = высота. */
export function edgeBandingMeters(parts: Part[]): number {
  return (
    parts.reduce((s, p) => {
      const e = p.edgeBanding
      const meters
        = ((e.top ? p.width : 0)
          + (e.bottom ? p.width : 0)
          + (e.left ? p.height : 0)
          + (e.right ? p.height : 0))
        * p.quantity
        / 1000
      return s + meters
    }, 0)
  )
}

/** Приборы проекта, сгруппированные по id модели каталога (шт). */
export function collectProjectAppliances(
  modules: readonly Pick<Module, 'type' | 'parameters'>[],
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const mod of modules) {
    if (mod.type !== 'appliance')
      continue
    const id = typeof mod.parameters.applianceId === 'string'
      ? mod.parameters.applianceId.trim()
      : ''
    if (!id)
      continue
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

/**
 * Собирает QuoteRequestDto из состояния проекта.
 * Каталог фурнитуры можно передать явно (база знаний);
 * по умолчанию — project.hardware.
 */
export function buildQuoteRequest(
  project: ProjectLike,
  hardwareCatalog?: HardwareItem[],
): QuoteRequestDto {
  // Материалы: группы деталей по materialId -> листы.
  const byMaterial = new Map<string, Part[]>()
  for (const p of project.parts) {
    const list = byMaterial.get(p.materialId)
    if (list)
      list.push(p)
    else
      byMaterial.set(p.materialId, [p])
  }
  const materials: QuoteMaterialLineReq[] = []
  for (const [materialId, list] of byMaterial) {
    const material = project.materials.find(m => m.id === materialId)
    materials.push({
      article: material?.decorCode ?? null,
      name: material?.name ?? materialId,
      thickness_mm: material?.thickness ?? null,
      sheets: sheetsNeeded(list, material, project.settings.sawKerf),
    })
  }

  // Фурнитура: агрегация по категориям (каталог — из БЗ или проекта).
  const hwByCategory = new Map<string, {
    quantity: number
    ids: Set<string>
    articles: Set<string>
  }>()
  for (const h of selectAllHardware(
    project.modules,
    hardwareCatalog ?? project.hardware,
    project.hardwareSelection,
  )) {
    const cat = h.item.category
    let entry = hwByCategory.get(cat)
    if (!entry) {
      entry = { quantity: 0, ids: new Set(), articles: new Set() }
      hwByCategory.set(cat, entry)
    }
    entry.quantity += h.quantity
    entry.ids.add(h.item.id)
    const article = h.item.article.trim()
    if (article)
      entry.articles.add(article)
  }
  const hardware: QuoteHardwareLineReq[] = []
  for (const [category, entry] of hwByCategory) {
    const selectedId = project.hardwareSelection?.[category as HardwareCategory]
    // Артикул передаём только при явном выборе модели и только если все
    // модули категории используют именно её; иначе смета показывает все
    // предложения категории (автоподбор и альтернативы).
    const article
      = selectedId
        && entry.ids.size === 1
        && entry.ids.has(selectedId)
        && entry.articles.size === 1
        ? [...entry.articles][0]
        : undefined
    hardware.push(article
      ? { category, article, quantity: entry.quantity }
      : { category, quantity: entry.quantity })
  }

  // Техника из каталога — отдельные строки hardware-категорий `appliance:<id>`.
  for (const [modelId, quantity] of collectProjectAppliances(project.modules))
    hardware.push({ category: applianceCategoryKey(modelId), quantity })

  return {
    materials,
    hardware,
    services: {
      cutting_m2: round2(cuttingAreaM2(project.parts)),
      edge_banding_m: round2(edgeBandingMeters(project.parts)),
      boring_holes: countBoringHoles(project.parts),
    },
    rates: ratesToBynMultipliers(project.exchangeRates),
  }
}

function round2(x: number): number {
  return Math.round(x * 100) / 100
}

// === Локальный офлайн-расчёт (те же формы, что и ответ бэкенда) ===

function toByn(
  price: number,
  currency: CurrencyCode | undefined,
  mult: Record<string, number>,
): number {
  const code = currency ?? 'BYN'
  const m = mult[code]
  return price * (typeof m === 'number' && Number.isFinite(m) ? m : 1)
}

function bestVariant(
  variants: PriceVariantDto[],
): { best: number, idx: number } {
  let best = 0
  let idx = -1
  variants.forEach((v, i) => {
    if (idx === -1 || v.total < best) {
      best = v.total
      idx = i
    }
  })
  const bestRow = idx >= 0 ? variants[idx] : undefined
  if (bestRow)
    bestRow.is_best = true
  return { best, idx }
}

/**
 * Локальный расчёт сметы без бэкенда: цены материалов/фурнитуры из проекта,
 * ставки услуг — из settings.serviceRates (BYN). Используется как fallback,
 * когда API недоступен (офлайн, e2e без бэкенда).
 */
export function localQuote(
  project: ProjectLike,
  serviceRates: ServiceRates,
  hardwareCatalog?: HardwareItem[],
): QuoteResponseDto {
  const mult = ratesToBynMultipliers(project.exchangeRates)

  const byMaterial = new Map<string, Part[]>()
  for (const p of project.parts) {
    const list = byMaterial.get(p.materialId)
    if (list)
      list.push(p)
    else
      byMaterial.set(p.materialId, [p])
  }

  const materials: MaterialQuoteLineDto[] = []
  for (const [materialId, list] of byMaterial) {
    const material = project.materials.find(m => m.id === materialId)
    const sheets = sheetsNeeded(list, material, project.settings.sawKerf)
    const priceByn = toByn(
      material?.pricePerSheet ?? 0,
      material?.priceCurrency,
      mult,
    )
    const total = round2(priceByn * sheets)
    materials.push({
      name: material?.name ?? materialId,
      article: material?.decorCode ?? null,
      sheets,
      variants: [
        {
          supplier_id: material?.supplierId ?? 'project',
          supplier_name: material?.vendor || material?.name || 'Материал',
          price: material?.pricePerSheet ?? 0,
          currency: material?.priceCurrency ?? project.currency,
          price_byn: round2(priceByn),
          total,
          is_best: true,
          note: 'Локальная цена проекта',
        },
      ],
      best_total: total,
    })
  }

  const hwByCategory = new Map<string, HardwareItem[]>()
  const hwQty = new Map<string, number>()
  for (const h of selectAllHardware(
    project.modules,
    hardwareCatalog ?? project.hardware,
    project.hardwareSelection,
  )) {
    const cat = h.item.category
    hwQty.set(cat, (hwQty.get(cat) || 0) + h.quantity)
    const list = hwByCategory.get(cat)
    if (list)
      list.push(h.item)
    else
      hwByCategory.set(cat, [h.item])
  }
  const hardware: HardwareQuoteLineDto[] = []
  for (const [category, items] of hwByCategory) {
    const quantity = hwQty.get(category) ?? 0
    const variants: PriceVariantDto[] = items.map((item) => {
      const priceByn = toByn(item.price ?? 0, item.priceCurrency, mult)
      return {
        supplier_id: item.brand || item.id,
        supplier_name: item.brand || item.name,
        price: item.price ?? 0,
        currency: item.priceCurrency ?? project.currency,
        price_byn: round2(priceByn),
        total: round2(priceByn * quantity),
        is_best: false,
        note: null,
      }
    })
    // Дедупликация по поставщику: берём минимальную цену.
    const dedup = new Map<string, PriceVariantDto>()
    for (const v of variants) {
      const cur = dedup.get(v.supplier_id)
      if (!cur || v.total < cur.total)
        dedup.set(v.supplier_id, v)
    }
    const unique = [...dedup.values()]
    const { best } = bestVariant(unique)
    hardware.push({ category, quantity, variants: unique, best_total: best })
  }

  // Техника из каталога и импорта: варианты — предложения магазинов РБ.
  for (const [modelId, quantity] of collectProjectAppliances(project.modules)) {
    const model = applianceById(modelId)
    if (!model)
      continue
    const note = model.id.startsWith('import:')
      ? 'Импортированная модель (цена магазина)'
      : 'Каталог техники (стартовая цена)'
    const variants: PriceVariantDto[] = model.offers.map((o) => {
      const priceByn = toByn(o.price, o.currency, mult)
      return {
        supplier_id: o.storeId,
        supplier_name: o.storeName,
        price: o.price,
        currency: o.currency,
        price_byn: round2(priceByn),
        total: round2(priceByn * quantity),
        is_best: false,
        note,
      }
    })
    const { best } = bestVariant(variants)
    hardware.push({
      category: applianceCategoryKey(modelId),
      quantity,
      variants,
      best_total: best,
    })
  }

  const serviceDefs: Array<{
    service: string
    unit: string
    quantity: number
    rate: number
  }> = [
    {
      service: 'cutting',
      unit: 'm2',
      quantity: round2(cuttingAreaM2(project.parts)),
      rate: serviceRates.cutting,
    },
    {
      service: 'edge_banding',
      unit: 'm',
      quantity: round2(edgeBandingMeters(project.parts)),
      rate: serviceRates.edgeBanding,
    },
    {
      service: 'boring',
      unit: 'hole',
      quantity: countBoringHoles(project.parts),
      rate: serviceRates.boring,
    },
  ]
  const services: ServiceQuoteLineDto[] = serviceDefs
    .filter(d => d.quantity > 0)
    .map((d) => {
      const total = round2(d.rate * d.quantity)
      return {
        service: d.service,
        quantity: d.quantity,
        unit: d.unit,
        variants: [
          {
            supplier_id: 'local',
            supplier_name: 'Ставка проекта (BYN)',
            price: d.rate,
            currency: 'BYN' as const,
            price_byn: d.rate,
            total,
            is_best: true,
            note: 'Локальная ставка, настраивается в «Настройках»',
          },
        ],
        best_total: total,
      }
    })

  const best_total = round2(
    materials.reduce((s, r) => s + r.best_total, 0)
    + hardware.reduce((s, r) => s + r.best_total, 0)
    + services.reduce((s, r) => s + r.best_total, 0),
  )
  return { currency: 'BYN', materials, hardware, services, best_total }
}
