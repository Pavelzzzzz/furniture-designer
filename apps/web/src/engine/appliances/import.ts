/**
 * Фаза 7: импорт техники по ссылке на страницу магазина (5element.by /
 * 21vek.by). Бэкенд (`POST /api/import/appliance`) отдаёт HTML страницы
 * (серверный whitelist хостов защищает от SSRF), а здесь HTML разбирается
 * в `ApplianceModel` каталога: schema.org JSON-LD — основной источник,
 * meta-теги (og:title/description) и HTML-таблица характеристик — запасные.
 *
 * 5element.by отдаёт JSON-LD типа ProductGroup: у группы нет цены и
 * габаритов, а в `hasVariant` лежат варианты (часто — другая модель, чем
 * в URL). Идентичность товара берём из группы (её name совпадает с
 * запрошенной моделью из URL); цену и характеристики варианта — только
 * если его номер модели уверенно совпадает с номером из URL (цифровые
 * последовательности ≥5 цифр, containment в обе стороны), иначе чужое
 * предложение не выдаём: offers остаются пустыми.
 *
 * Модуль чистый: без DOM, fetch и localStorage — только строки.
 */

import type {
  ApplianceCategory,
  ApplianceFinish,
  ApplianceModel,
  ApplianceOffer,
  ApplianceStoreId,
} from './catalog'
import type { CurrencyCode } from '@/engine/pricing/currency'
import { isCurrencyCode } from '@/engine/pricing/currency'

export class ImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportError'
  }
}

/** Хосты магазинов, для которых разрешён импорт (дублирует whitelist бэкенда). */
const STORE_HOSTS: Record<string, ApplianceStoreId> = {
  '5element.by': '5element',
  'www.5element.by': '5element',
  '21vek.by': '21vek',
  'www.21vek.by': '21vek',
}

const STORE_NAMES: Record<ApplianceStoreId, string> = {
  '5element': '5element.by',
  '21vek': '21vek.by',
}

/** Определяет магазин по URL страницы товара; null — неподдерживаемый хост. */
export function detectStoreId(url: string): ApplianceStoreId | null {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return STORE_HOSTS[host] ?? null
  } catch {
    return null
  }
}

/** Извлекает все блоки `<script type="application/ld+json">` из HTML. */
export function extractJsonLdBlocks(html: string): string[] {
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  return [...html.matchAll(re)].map(m => m[1] ?? '').filter(Boolean)
}

/** Парсит JSON-LD блоки; битые блоки пропускаются. */
export function parseJsonLdBlocks(blocks: readonly string[]): unknown[] {
  const out: unknown[] = []
  for (const raw of blocks) {
    try {
      out.push(JSON.parse(raw) as unknown)
    } catch {
      // невалидный JSON — пропускаем блок
    }
  }
  return out
}

function typeOf(node: Record<string, unknown>): string[] {
  const t = node['@type']
  if (typeof t === 'string')
    return [t]
  if (Array.isArray(t))
    return t.filter((x): x is string => typeof x === 'string')
  return []
}

/**
 * Находит первый узел schema.org Product в произвольном дереве JSON-LD
 * (@graph, массивы, вложенность). Возвращает undefined, если Product нет.
 */
export function findProductNode(nodes: readonly unknown[]): Record<string, unknown> | undefined {
  return findTypedNode(nodes, 'Product')
}

/**
 * Находит первый узел schema.org ProductGroup (5element.by: группа
 * товаров с вариантами в `hasVariant`). Возвращает undefined, если
 * группы нет.
 */
export function findProductGroupNode(nodes: readonly unknown[]): Record<string, unknown> | undefined {
  return findTypedNode(nodes, 'ProductGroup')
}

/** Общий обход дерева JSON-LD в поиске узла с данным @type. */
function findTypedNode(nodes: readonly unknown[], type: string): Record<string, unknown> | undefined {
  const seen = new Set<unknown>()
  const walk = (node: unknown): Record<string, unknown> | undefined => {
    if (node === null || typeof node !== 'object' || seen.has(node))
      return undefined
    seen.add(node)
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = walk(item)
        if (found)
          return found
      }
      return undefined
    }
    const obj = node as Record<string, unknown>
    if (typeOf(obj).includes(type))
      return obj
    // Рекурсивно обходим все значения (mainEntity, @graph, вложения).
    for (const value of Object.values(obj)) {
      const found = walk(value)
      if (found)
        return found
    }
    return undefined
  }
  for (const node of nodes) {
    const found = walk(node)
    if (found)
      return found
  }
  return undefined
}

/** Максимальные цифровые последовательности длиной ≥5 (номера моделей, id товара). */
function longDigitRuns(text: string): string[] {
  return text.match(/\d{5,}/g) ?? []
}

/**
 * Выбирает из `hasVariant` группы вариант, соответствующий модели из URL.
 * Уверенное совпадение: цифровая последовательность длины ≥5 из
 * name/model/sku/productID/mpn варианта вложена в URL или наоборот
 * (containment в обе стороны). Без совпадения возвращает undefined —
 * магазин не продаёт именно эту модель, и выдавать его предложение
 * за модель из URL значит врать в смете.
 */
export function pickVariantForUrl(
  group: Record<string, unknown>,
  url: string,
): Record<string, unknown> | undefined {
  const raw = group.hasVariant
  const list = Array.isArray(raw) ? raw : raw ? [raw] : []
  const urlRuns = longDigitRuns(url)
  for (const item of list) {
    if (item === null || typeof item !== 'object' || Array.isArray(item))
      continue
    const variant = item as Record<string, unknown>
    if (!typeOf(variant).includes('Product'))
      continue
    const variantText = [
      textOf(variant.name),
      textOf(variant.model),
      textOf(variant.sku),
      textOf(variant.productID),
      textOf(variant.mpn),
    ].join(' ')
    const variantRuns = longDigitRuns(variantText)
    if (variantRuns.some(run => urlRuns.some(urlRun => urlRun.includes(run) || run.includes(urlRun))))
      return variant
  }
  return undefined
}

/** Значение schema.org (строка | {value|name} | массив) → текст. */
function textOf(v: unknown): string {
  if (v === null || v === undefined)
    return ''
  if (typeof v === 'string')
    return v.trim()
  if (typeof v === 'number')
    return String(v)
  if (Array.isArray(v))
    return v.map(textOf).filter(Boolean).join(', ')
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (typeof o.value === 'string')
      return o.value
    if (typeof o.name === 'string')
      return o.name
    return ''
  }
  return String(v)
}

/**
 * Цена из JSON-LD: строка "1299.00" / "1 299,00" или число → number (BYN).
 * Нераспознанное → 0 (строка сметы тогда пойдёт с пустыми вариантами).
 */
export function parsePriceValue(v: unknown): number {
  if (typeof v === 'number')
    return Number.isFinite(v) && v > 0 ? v : 0
  if (typeof v !== 'string')
    return 0
  const cleaned = v.replace(/[^\d.,-]/g, '').replace(',', '.')
  const n = Number.parseFloat(cleaned)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Размер из значения характеристики: "59.5 см" → 595 мм, "595 мм" → 595,
 * голое число считаем сантиметрами (так магазины дают размеры в см).
 */
export function parseDimensionValue(v: unknown): number | null {
  if (typeof v === 'number')
    return Number.isFinite(v) && v > 0 ? Math.round(v * 10) : null
  if (typeof v !== 'string')
    return null
  const m = v.match(/([\d.,]+)\s*(мм|см|mm|cm)?/i)
  if (!m || !m[1])
    return null
  const n = Number.parseFloat(m[1].replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0)
    return null
  const unit = (m[2] ?? 'см').toLowerCase()
  return unit.startsWith('м') || unit.startsWith('m') ? Math.round(n) : Math.round(n * 10)
}

const CATEGORY_RULES: Array<{ category: ApplianceCategory, re: RegExp }> = [
  { category: 'fridge', re: /холодильн|морозильн|no[\s-]?frost|refrigerator|fridge/i },
  { category: 'microwave', re: /микроволн|свч|microwave/i },
  { category: 'oven', re: /духов|пиролит|oven/i },
  { category: 'hob', re: /варочн|индукц|\bhob\b|cooktop/i },
  // Мойка — последним правилом, чтобы не перехватывать названия другой техники.
  { category: 'sink', re: /мойк|кухонн\w*\s+чаш|sink/i },
]

/**
 * Категория техники по тексту (название + описание + URL). Порядок правил
 * важен: «духовой шкаф» не должен попадать в микроволновки и т.п.
 */
export function inferCategory(text: string): ApplianceCategory {
  for (const rule of CATEGORY_RULES) {
    if (rule.re.test(text))
      return rule.category
  }
  return 'fridge'
}

/** Эвристика отделки корпуса по тексту. */
export function inferFinish(text: string): ApplianceFinish {
  if (/нержавеющ|stainless|steel/i.test(text))
    return 'steel'
  if (/черн|black|графит|graphite/i.test(text))
    return 'black'
  return 'white'
}

/** Сегмент URL → безопасная часть id (`/products/483961-holodilnik-...`). */
export function slugFromUrl(url: string): string {
  try {
    const path = new URL(url).pathname
    const seg = path.split('/').filter(Boolean).pop() ?? ''
    return seg.replace(/\.\w+$/, '')
  } catch {
    return ''
  }
}

/** Части id нижнего регистра, пробелы → дефисы, только безопасные символы. */
function sanitizeIdPart(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9._-]/g, '')
}

/** Габариты из additionalProperty JSON-LD (5element: "Ширина"/"59.5 см"). */
function dimensionsFromAdditionalProperty(
  additional: unknown,
): Partial<{ width: number, height: number, depth: number }> {
  if (!Array.isArray(additional))
    return {}
  const out: { width?: number, height?: number, depth?: number } = {}
  for (const item of additional) {
    if (item === null || typeof item !== 'object')
      continue
    const prop = item as Record<string, unknown>
    const name = textOf(prop.name ?? prop['@id'] ?? '').toLowerCase()
    const value = prop.value
    if (/^(?:ширин|width)/i.test(name))
      out.width ??= parseDimensionValue(value) ?? undefined
    else if (/^(?:высот|height)/i.test(name))
      out.height ??= parseDimensionValue(value) ?? undefined
    else if (/^(?:глубин|depth)/i.test(name))
      out.depth ??= parseDimensionValue(value) ?? undefined
  }
  return out
}

/**
 * Габариты из HTML-таблицы характеристик (запасной источник для 5element.by:
 * `<tr><td>Ширина</td><td>59.5 см</td></tr>`).
 */
export function dimensionsFromHtmlTable(html: string): Partial<{ width: number, height: number, depth: number }> {
  const out: { width?: number, height?: number, depth?: number } = {}
  const re = /<t[dh][^>]*>([^<]*(?:Ширин[ау]|Высот[ау]|Глубин[ау]|Width|Height|Depth)[^<]*)<\/t[dh]>\s*<t[dh][^>]*>([^<]*)<\/t[dh]>/gi
  for (const m of html.matchAll(re)) {
    const name = (m[1] ?? '').trim().toLowerCase()
    const value = parseDimensionValue(m[2])
    if (value === null)
      continue
    if (/ширин|width/.test(name))
      out.width ??= value
    else if (/высот|height/.test(name))
      out.height ??= value
    else if (/глубин|depth/.test(name))
      out.depth ??= value
  }
  return out
}

/** Типовые габариты по категории (мм), если размер не распознан. */
export function defaultDimensions(category: ApplianceCategory): { width: number, height: number, depth: number } {
  switch (category) {
    case 'fridge':
      return { width: 595, height: 1850, depth: 600 }
    case 'oven':
      return { width: 595, height: 595, depth: 560 }
    case 'hob':
      return { width: 590, height: 50, depth: 510 }
    case 'microwave':
      return { width: 480, height: 270, depth: 350 }
    case 'sink':
      return { width: 780, height: 200, depth: 440 }
  }
}

/** meta-теги og:title / og:description как запасной источник названия. */
export function metaFallback(html: string): { name: string, description: string } {
  const pick = (prop: string): string => {
    const re = new RegExp(
      `<meta[^>]*(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`,
      'i',
    )
    const m = html.match(re)
    return m && m[1] ? m[1].trim() : ''
  }
  return { name: pick('og:title'), description: pick('og:description') }
}

function offersFromProduct(
  product: Record<string, unknown>,
  storeId: ApplianceStoreId,
  pageUrl: string,
): ApplianceOffer[] {
  const raw = product.offers
  const list = Array.isArray(raw) ? raw : raw ? [raw] : []
  const offers: ApplianceOffer[] = []
  for (const item of list) {
    if (item === null || typeof item !== 'object')
      continue
    const o = item as Record<string, unknown>
    // Пропускаем явные агрегаты (AggregateOffer и т.п.) — они без цены товара.
    if (typeOf(o).includes('AggregateOffer'))
      continue
    const price = parsePriceValue(o.price)
    if (price <= 0)
      continue
    const url = textOf(o.url) || pageUrl
    const currency: CurrencyCode = isCurrencyCode(o.priceCurrency)
      ? o.priceCurrency
      : 'BYN'
    offers.push({
      storeId,
      storeName: STORE_NAMES[storeId],
      price,
      currency,
      url,
    })
  }
  // Дедупликация по магазину: минимальная цена.
  const best = new Map<ApplianceStoreId, ApplianceOffer>()
  for (const o of offers) {
    const cur = best.get(o.storeId)
    if (!cur || o.price < cur.price)
      best.set(o.storeId, o)
  }
  return [...best.values()]
}

/** Класс энергопотребления из additionalProperty, если есть. */
function energyClassFromAdditional(additional: unknown): string | undefined {
  if (!Array.isArray(additional))
    return undefined
  for (const item of additional) {
    if (item === null || typeof item !== 'object')
      continue
    const prop = item as Record<string, unknown>
    const name = textOf(prop.name ?? '').toLowerCase()
    if (/класс.*энерг|energy.*class/i.test(name)) {
      const v = textOf(prop.value)
      if (v)
        return v
    }
  }
  return undefined
}

/** Максимальная мощность (Вт) из additionalProperty, если есть. */
function powerFromAdditional(additional: unknown): number | undefined {
  if (!Array.isArray(additional))
    return undefined
  for (const item of additional) {
    if (item === null || typeof item !== 'object')
      continue
    const prop = item as Record<string, unknown>
    const name = textOf(prop.name ?? '').toLowerCase()
    if (/мощност|power/i.test(name)) {
      const v = parsePlainWatts(prop.value)
      if (v && v > 0)
        return v
    }
  }
  return undefined
}

/** Мощность в Вт: голое число — это ватты, без пересчёта единиц. */
function parsePlainWatts(v: unknown): number | null {
  if (typeof v === 'number')
    return Number.isFinite(v) && v > 0 ? Math.round(v) : null
  if (typeof v !== 'string')
    return null
  const m = v.match(/([\d.,]+)/)
  if (!m || !m[1])
    return null
  const n = Number.parseFloat(m[1].replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

/**
 * Разбирает HTML страницы магазина в модель каталога техники.
 * Бросает `ImportError`, если товар не распознан (нет schema.org
 * Product/ProductGroup, неподдерживаемый магазин или пустое название).
 */
export function parseImportedAppliance(html: string, url: string): ApplianceModel {
  const storeId = detectStoreId(url)
  if (!storeId)
    throw new ImportError('Импорт поддерживается только для 5element.by и 21vek.by')

  const nodes = parseJsonLdBlocks(extractJsonLdBlocks(html))
  const group = findProductGroupNode(nodes)

  // Идентичность товара: у 5element.by это ProductGroup (её name —
  // запрошенная модель из URL), у 21vek.by — одиночный Product. Предложение
  // и характеристики берём из варианта hasVariant только если он уверенно
  // совпадает с моделью из URL; иначе offers остаются пустыми (честнее,
  // чем выдать цену чужой модели).
  const identity = group ?? findProductNode(nodes)
  if (!identity)
    throw new ImportError('Не удалось распознать товар: на странице нет schema.org Product')

  const variant = group ? pickVariantForUrl(group, url) : undefined

  const name = textOf(identity.name)
  if (!name)
    throw new ImportError('Не удалось распознать товар: пустое название')

  const brand = textOf(identity.brand) || 'Без бренда'
  const sku = textOf(identity.sku ?? identity.productID ?? identity.mpn)
  const modelCode = textOf(identity.model) || sku
  const idKey = sanitizeIdPart(sku || modelCode || slugFromUrl(url))
  if (!idKey)
    throw new ImportError('Не удалось определить артикул импортированной модели')
  const id = `import:${storeId}:${idKey}`

  const description = textOf(identity.description)
  const category = inferCategory(`${name} ${description} ${url}`)
  const finish = inferFinish(`${name} ${description}`)

  // Характеристики: у группы additionalProperty нет — берём из совпавшего
  // варианта; поля габаритов добираем из HTML-таблицы по каждому параметру.
  const additional = identity.additionalProperty ?? variant?.additionalProperty
  const dimProps = dimensionsFromAdditionalProperty(additional)
  const tableDims = dimensionsFromHtmlTable(html)
  const defaults = defaultDimensions(category)
  const dimensions = {
    width: dimProps.width ?? tableDims.width ?? defaults.width,
    height: dimProps.height ?? tableDims.height ?? defaults.height,
    depth: dimProps.depth ?? tableDims.depth ?? defaults.depth,
  }

  const offers = offersFromProduct(variant ?? identity, storeId, url)

  return {
    id,
    category,
    brand,
    model: modelCode || idKey,
    name,
    dimensions,
    finish,
    energyClass: energyClassFromAdditional(additional),
    powerW: powerFromAdditional(additional),
    features: offers.length ? [`Импорт: ${STORE_NAMES[storeId]}`] : [],
    offers,
  }
}
