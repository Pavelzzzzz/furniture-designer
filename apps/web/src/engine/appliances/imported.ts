/**
 * Фаза 7: реестр импортированных моделей техники (по ссылке на магазин).
 *
 * Это overlay-слой поверх встроенного каталога: импортированные модели
 * хранятся отдельно и подмешиваются в lookup-хелперы каталога. Реестр —
 * module-level массив с ленивой автозагрузкой из localStorage, чтобы
 * хелперы каталога (applianceById и т.д.) работали и до инициализации
 * pinia-стора. Реактивность UI обеспечивает стор `stores/appliances.ts`,
 * который зеркалит реестр в свой ref.
 */

import type { ApplianceModel } from './catalog'

const STORAGE_KEY = 'furniture-imported-appliances'

let cache: ApplianceModel[] | null = null

function storage(): Storage | undefined {
  try {
    return typeof globalThis.localStorage !== 'undefined'
      ? globalThis.localStorage
      : undefined
  } catch {
    return undefined
  }
}

function isModel(v: unknown): v is ApplianceModel {
  const m = v as Partial<ApplianceModel> | null
  return Boolean(
    m
    && typeof m.id === 'string'
    && typeof m.name === 'string'
    && typeof m.category === 'string'
    && typeof m.brand === 'string'
    && typeof m.model === 'string'
    && m.dimensions
    && typeof m.dimensions.width === 'number'
    && Array.isArray(m.offers),
  )
}

function loadFromStorage(): ApplianceModel[] {
  try {
    const raw = storage()?.getItem(STORAGE_KEY)
    if (!raw)
      return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter(isModel) : []
  } catch {
    return []
  }
}

function persist() {
  try {
    const s = storage()
    if (s && cache)
      s.setItem(STORAGE_KEY, JSON.stringify(cache))
  } catch {
    // storage may be unavailable (private mode / quota)
  }
}

function ensureLoaded(): ApplianceModel[] {
  if (!cache) {
    cache = loadFromStorage()
  }
  return cache
}

/** Копия реестра импортированных моделей (без мутаций снаружи). */
export function getImportedModels(): ApplianceModel[] {
  return [...ensureLoaded()]
}

/**
 * Добавляет импортированную модель. Повторный импорт того же id заменяет
 * запись (дедупликация), порядок вставки сохраняется.
 */
export function registerImportedModel(model: ApplianceModel): void {
  const list = ensureLoaded()
  const idx = list.findIndex(m => m.id === model.id)
  if (idx >= 0)
    list[idx] = model
  else
    list.push(model)
  persist()
}

/** Удаляет модель по id; возвращает true, если что-то удалено. */
export function removeImportedModel(id: string): boolean {
  const list = ensureLoaded()
  const idx = list.findIndex(m => m.id === id)
  if (idx < 0)
    return false
  list.splice(idx, 1)
  persist()
  return true
}

/** Полностью очищает реестр импорта. */
export function clearImportedModels(): void {
  if (!cache)
    cache = []
  cache.length = 0
  persist()
}
