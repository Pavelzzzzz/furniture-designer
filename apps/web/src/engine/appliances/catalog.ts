/**
 * Фаза 6: встроенный каталог бытовой техники (реальные модели магазинов РБ).
 *
 * Каталог — чистые данные без DOM/Three.js: категория, габариты в мм, цвет
 * корпуса, характеристики и предложения двух магазинов (5element.by, 21vek.by).
 * Цены — стартовые ориентировочные в BYN (уточнять в магазине); в смете
 * модель участвует строкой `appliance:<id>` и сравнивается по лучшей цене.
 *
 * Фаза 7 добавляет импорт моделей по ссылке (schema.org JSON-LD + адаптеры
 * этих же магазинов) и складывает импортированные модели поверх каталога.
 */

import type { CurrencyCode } from '@/engine/pricing/currency'
import { getImportedModels } from './imported'

export type ApplianceCategory = 'fridge' | 'microwave' | 'hob' | 'oven' | 'sink'

/** Цвет/отделка корпуса — влияет на роль материала в 3D-визуалах. */
export type ApplianceFinish = 'white' | 'steel' | 'black'

export type ApplianceStoreId = '5element' | '21vek'

export interface ApplianceDimensions {
  width: number
  height: number
  depth: number
}

export interface ApplianceOffer {
  storeId: ApplianceStoreId
  storeName: string
  /** Стартовая цена (ориентир, уточняется в магазине). */
  price: number
  currency: CurrencyCode
  /** Домашняя страница магазина; товарные ссылки появятся при импорте (фаза 7). */
  url: string
}

export interface ApplianceModel {
  id: string
  category: ApplianceCategory
  brand: string
  /** Обозначение модели/артикул производителя. */
  model: string
  /** Полное название для дерева модулей и сметы. */
  name: string
  dimensions: ApplianceDimensions
  finish: ApplianceFinish
  energyClass?: string
  powerW?: number
  features: string[]
  /** Минимум два предложения магазинов для сравнения «лучшая цена». */
  offers: ApplianceOffer[]
}

export interface ApplianceCategoryMeta {
  id: ApplianceCategory
  /** Название раздела во множественном числе (фильтр, заголовок). */
  label: string
  /** Название одной единицы техники. */
  singular: string
  icon: string
}

export const APPLIANCE_CATEGORIES: readonly ApplianceCategoryMeta[] = [
  { id: 'fridge', label: 'Холодильники', singular: 'Холодильник', icon: '🧊' },
  { id: 'oven', label: 'Духовые шкафы', singular: 'Духовой шкаф', icon: '🔥' },
  { id: 'hob', label: 'Варочные панели', singular: 'Варочная панель', icon: '🍳' },
  { id: 'microwave', label: 'Микроволновки', singular: 'Микроволновка', icon: '📻' },
  { id: 'sink', label: 'Мойки', singular: 'Мойка', icon: '🚰' },
]

/** Элевация по умолчанию (низ корпуса над полом, мм). */
export const APPLIANCE_ELEVATION: Record<ApplianceCategory, number> = {
  fridge: 0,
  oven: 750,
  hob: 850,
  microwave: 1350,
  // Мойка ставится под столешницу: борт чаши (~200 мм) на уровне верха напольных модулей.
  sink: 650,
}

const STORE_5ELEMENT = { storeId: '5element', storeName: '5element.by', url: 'https://5element.by' } as const
const STORE_21VEK = { storeId: '21vek', storeName: '21vek.by', url: 'https://21vek.by' } as const

function offer(
  store: typeof STORE_5ELEMENT | typeof STORE_21VEK,
  price: number,
): ApplianceOffer {
  return { ...store, price, currency: 'BYN' }
}

/**
 * Встроенные модели: холодильники, духовые шкафы, варочные панели и
 * микроволновки. Габариты — реальные размеры корпусов (мм); цены стартовые
 * (BYN), два предложения магазинов на модель.
 */
export const APPLIANCE_CATALOG: readonly ApplianceModel[] = [
  // === Холодильники ===
  {
    id: 'samsung-rb34t602eww',
    category: 'fridge',
    brand: 'Samsung',
    model: 'RB34T602EWW',
    name: 'Холодильник Samsung RB34T602EWW',
    dimensions: { width: 595, height: 1853, depth: 658 },
    finish: 'white',
    energyClass: 'A++',
    features: ['No Frost', 'Две камеры', 'Inverter'],
    offers: [offer(STORE_5ELEMENT, 1899), offer(STORE_21VEK, 1949)],
  },
  {
    id: 'lg-ga-b509smum',
    category: 'fridge',
    brand: 'LG',
    model: 'GA-B509SMUM',
    name: 'Холодильник LG GA-B509SMUM',
    dimensions: { width: 595, height: 2030, depth: 682 },
    finish: 'steel',
    energyClass: 'A++',
    features: ['Total No Frost', 'DoorCooling+', 'Smart Diagnosis'],
    offers: [offer(STORE_5ELEMENT, 2399), offer(STORE_21VEK, 2329)],
  },
  {
    id: 'bosch-kgn39vw22u',
    category: 'fridge',
    brand: 'Bosch',
    model: 'KGN39VW22U',
    name: 'Холодильник Bosch Serie 4 KGN39VW22U',
    dimensions: { width: 600, height: 2030, depth: 665 },
    finish: 'white',
    energyClass: 'A++',
    features: ['VitaFresh', 'No Frost', 'Multi Airflow'],
    offers: [offer(STORE_5ELEMENT, 2799), offer(STORE_21VEK, 2899)],
  },

  // === Духовые шкафы ===
  {
    id: 'bosch-hbf014br0m',
    category: 'oven',
    brand: 'Bosch',
    model: 'HBF014BR0M',
    name: 'Духовой шкаф Bosch Serie 4 HBF014BR0M',
    dimensions: { width: 594, height: 595, depth: 570 },
    finish: 'black',
    energyClass: 'A',
    powerW: 2990,
    features: ['Встраиваемый', '8 режимов', 'Гриль', 'Конвекция'],
    offers: [offer(STORE_5ELEMENT, 1399), offer(STORE_21VEK, 1449)],
  },
  {
    id: 'electrolux-eof3h50bk',
    category: 'oven',
    brand: 'Electrolux',
    model: 'EOF3H50BK',
    name: 'Духовой шкаф Electrolux EOF3H50BK',
    dimensions: { width: 594, height: 594, depth: 570 },
    finish: 'black',
    energyClass: 'A+',
    powerW: 2600,
    features: ['Встраиваемый', '7 режимов', 'Гриль'],
    offers: [offer(STORE_5ELEMENT, 1099), offer(STORE_21VEK, 1059)],
  },
  {
    id: 'hansa-boew68111',
    category: 'oven',
    brand: 'Hansa',
    model: 'BOEW68111',
    name: 'Духовой шкаф Hansa BOEW68111',
    dimensions: { width: 595, height: 595, depth: 570 },
    finish: 'black',
    energyClass: 'A',
    powerW: 2900,
    features: ['Встраиваемый', '8 режимов', 'Гриль', 'Конвекция'],
    offers: [offer(STORE_5ELEMENT, 749), offer(STORE_21VEK, 719)],
  },

  // === Варочные панели ===
  {
    id: 'bosch-pue611bb1e',
    category: 'hob',
    brand: 'Bosch',
    model: 'PUE611BB1E',
    name: 'Варочная панель Bosch Serie 4 PUE611BB1E',
    dimensions: { width: 592, height: 51, depth: 522 },
    finish: 'black',
    powerW: 4600,
    features: ['Стеклокерамика', '4 зоны', 'TouchControl'],
    offers: [offer(STORE_5ELEMENT, 1099), offer(STORE_21VEK, 1149)],
  },
  {
    id: 'electrolux-ehf6241fok',
    category: 'hob',
    brand: 'Electrolux',
    model: 'EHF6241FOK',
    name: 'Варочная панель Electrolux EHF6241FOK',
    dimensions: { width: 590, height: 52, depth: 520 },
    finish: 'black',
    powerW: 6000,
    features: ['Стеклокерамика', '4 зоны', 'Остаточное тепло'],
    offers: [offer(STORE_5ELEMENT, 849), offer(STORE_21VEK, 819)],
  },
  {
    id: 'hansa-bhc66524',
    category: 'hob',
    brand: 'Hansa',
    model: 'BHC66524',
    name: 'Варочная панель Hansa BHC66524',
    dimensions: { width: 580, height: 50, depth: 510 },
    finish: 'black',
    powerW: 6000,
    features: ['Стеклокерамика', '4 зоны', 'Сенсорное управление'],
    offers: [offer(STORE_5ELEMENT, 469), offer(STORE_21VEK, 449)],
  },

  // === Микроволновки ===
  {
    id: 'bosch-bfl523ms3',
    category: 'microwave',
    brand: 'Bosch',
    model: 'BFL523MS3',
    name: 'Микроволновка Bosch Serie 6 BFL523MS3',
    dimensions: { width: 594, height: 388, depth: 388 },
    finish: 'steel',
    powerW: 800,
    features: ['Встраиваемая', '8 программ', 'Гриль'],
    offers: [offer(STORE_5ELEMENT, 999), offer(STORE_21VEK, 1049)],
  },
  {
    id: 'samsung-ms23k3513ak',
    category: 'microwave',
    brand: 'Samsung',
    model: 'MS23K3513AK',
    name: 'Микроволновка Samsung MS23K3513AK',
    dimensions: { width: 489, height: 275, depth: 377 },
    finish: 'black',
    powerW: 800,
    features: ['Гриль', 'Био-керамическое покрытие'],
    offers: [offer(STORE_5ELEMENT, 349), offer(STORE_21VEK, 329)],
  },
  {
    id: 'lg-ms-2042db',
    category: 'microwave',
    brand: 'LG',
    model: 'MS-2042DB',
    name: 'Микроволновка LG MS-2042DB',
    dimensions: { width: 451, height: 259, depth: 353 },
    finish: 'black',
    powerW: 700,
    features: ['5 уровней мощности', 'Таймер'],
    offers: [offer(STORE_5ELEMENT, 279), offer(STORE_21VEK, 269)],
  },

  // === Мойки ===
  {
    id: 'franke-amf-7845-1b',
    category: 'sink',
    brand: 'Franke',
    model: 'AMF 7845-1B',
    name: 'Мойка Franke AMF 7845-1B',
    dimensions: { width: 780, height: 200, depth: 440 },
    finish: 'steel',
    features: ['Врезная', 'Нержавеющая сталь', 'Шумопоглощение'],
    offers: [offer(STORE_5ELEMENT, 219), offer(STORE_21VEK, 235)],
  },
  {
    id: 'omo-kristo-78',
    category: 'sink',
    brand: 'Omo',
    model: 'Kristo 78',
    name: 'Мойка Omo Kristo 78',
    dimensions: { width: 780, height: 200, depth: 440 },
    finish: 'steel',
    features: ['Врезная', 'Нержавеющая сталь', 'Заглушка в комплекте'],
    offers: [offer(STORE_5ELEMENT, 149), offer(STORE_21VEK, 139)],
  },
  {
    id: 'elba-verona-74',
    category: 'sink',
    brand: 'Elba',
    model: 'Verona 74',
    name: 'Мойка Elba Verona 74',
    dimensions: { width: 740, height: 190, depth: 430 },
    finish: 'steel',
    features: ['Врезная', 'Нержавеющая сталь', 'Компактная чаша'],
    offers: [offer(STORE_5ELEMENT, 165), offer(STORE_21VEK, 159)],
  },
]

/** Префикс категории строки техники в смете/прайс-буке. */
export const APPLIANCE_CATEGORY_PREFIX = 'appliance:'

export function applianceCategoryKey(modelId: string): string {
  return `${APPLIANCE_CATEGORY_PREFIX}${modelId}`
}

export function applianceIdFromCategory(category: string): string | null {
  if (!category.startsWith(APPLIANCE_CATEGORY_PREFIX))
    return null
  const id = category.slice(APPLIANCE_CATEGORY_PREFIX.length).trim()
  return id || null
}

export function applianceCategoryMeta(
  category: string,
): ApplianceCategoryMeta {
  return (
    APPLIANCE_CATEGORIES.find(c => c.id === category)
    ?? APPLIANCE_CATEGORIES[0]!
  )
}

export function applianceById(id: string): ApplianceModel | undefined {
  return (
    APPLIANCE_CATALOG.find(m => m.id === id)
    ?? getImportedModels().find(m => m.id === id)
  )
}

export function appliancesByCategory(
  category: ApplianceCategory | 'all',
): ApplianceModel[] {
  const all = [...APPLIANCE_CATALOG, ...getImportedModels()]
  if (category === 'all')
    return all
  return all.filter(m => m.category === category)
}

/** Минимальная цена среди предложений магазинов (BYN); undefined — если предложений нет. */
export function applianceBestOffer(model: ApplianceModel): ApplianceOffer | undefined {
  if (!model.offers.length)
    return undefined
  return model.offers.reduce(
    (best, cur) => (cur.price < best.price ? cur : best),
    model.offers[0]!,
  )
}

export function appliancePrice(model: ApplianceModel): number {
  return applianceBestOffer(model)?.price ?? 0
}

/** Название техники по категории строки сметы (`appliance:<id>`). */
export function applianceLabelFromCategory(category: string): string | undefined {
  const id = applianceIdFromCategory(category)
  return id ? applianceById(id)?.name : undefined
}
