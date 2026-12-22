import type { Material } from '@/engine/model/project'
import type { CurrencyCode } from '@/engine/pricing/currency'
import type { MaterialPriceDto, PriceBookDto } from '@/engine/pricing/quote'

/** Размер плиты столешницы, мм: width — длина, height — глубина. */
export interface SlabSize {
  width: number
  height: number
}

/** Запасной размер плиты, если у материала столешницы не задан sheetSize. */
export const FALLBACK_COUNTERTOP_SLAB = { width: 3000, height: 600 } as const

/** Поставщик, доступный для выбора у материала столешницы. */
export interface SupplierOption {
  id: string
  name: string
  currency?: CurrencyCode
  /** Поставщик из прайс-бука backend (есть цена для выбранной позиции). */
  fromPriceBook: boolean
}

/** Материал столешницы проекта: выбранный в настройках или первый подходящий. */
export function resolveCountertopMaterial(
  materials: readonly Material[],
  countertopMaterialId: string | undefined,
): Material | undefined {
  const selected = materials.find(
    m => m.type === 'countertop' && m.id === countertopMaterialId,
  )
  return selected ?? materials.find(m => m.type === 'countertop')
}

/** Материал корпуса/фасадов: выбранный, но не столешница и не кромка. */
export function resolveBaseMaterial(
  materials: readonly Material[],
  defaultMaterialId: string | undefined,
): Material | undefined {
  const selected = materials.find(m => m.id === defaultMaterialId)
  if (selected && selected.type !== 'countertop' && selected.type !== 'edge')
    return selected
  return materials.find(m => m.type !== 'countertop' && m.type !== 'edge')
    ?? selected
}

function isPositiveSize(size: unknown): size is SlabSize {
  if (!size || typeof size !== 'object')
    return false
  const s = size as Partial<SlabSize>
  return typeof s.width === 'number'
    && Number.isFinite(s.width)
    && s.width > 0
    && typeof s.height === 'number'
    && Number.isFinite(s.height)
    && s.height > 0
}

/** Уникальные размеры плит столешниц из каталога + текущий размер материала. */
export function countertopSlabSizes(
  materials: readonly Material[],
  selected?: Material,
): SlabSize[] {
  const sizes = new Map<string, SlabSize>()
  const add = (size: unknown) => {
    if (!isPositiveSize(size))
      return
    sizes.set(`${size.width}x${size.height}`, {
      width: Math.round(size.width),
      height: Math.round(size.height),
    })
  }
  for (const m of materials) {
    if (m.type === 'countertop')
      add(m.sheetSize)
  }
  add(selected?.sheetSize)
  return [...sizes.values()].sort(
    (a, b) => a.width - b.width || a.height - b.height,
  )
}

export function materialIdentity(
  material: Pick<Material, 'name' | 'decorCode'>,
): string {
  return (material.decorCode?.trim() || material.name.trim()).toLowerCase()
}

/** Совпадение строки прайс-бука с материалом (та же логика, что на backend). */
export function materialMatchesPrice(
  material: Pick<Material, 'name' | 'thickness' | 'decorCode'>,
  price: Pick<MaterialPriceDto, 'article' | 'name' | 'thickness_mm'>,
): boolean {
  const article = material.decorCode?.trim()
  const identityOk = article
    ? (price.article?.trim().toLowerCase() ?? '') === article.toLowerCase()
    : price.name.trim().toLowerCase() === material.name.trim().toLowerCase()
  const thicknessOk = Math.abs(price.thickness_mm - material.thickness) < 0.01
  return identityOk && thicknessOk
}

/** Варианты поставщиков для материала: предложения прайс-бука + каталожный вендор. */
export function supplierOptionsForMaterial(
  material: Material,
  priceBook: PriceBookDto | null | undefined,
  catalogMaterials: readonly Material[],
): SupplierOption[] {
  const options = new Map<string, SupplierOption>()
  const add = (option: SupplierOption) => {
    if (!option.id)
      return
    const existing = options.get(option.id)
    if (existing) {
      if (!existing.fromPriceBook && option.fromPriceBook)
        options.set(option.id, option)
      return
    }
    const name = option.name.trim().toLowerCase()
    const sameName = [...options.values()].find(
      o => o.name.trim().toLowerCase() === name,
    )
    if (sameName) {
      if (!sameName.fromPriceBook && option.fromPriceBook) {
        options.delete(sameName.id)
        options.set(option.id, option)
      }
      return
    }
    options.set(option.id, option)
  }
  const suppliers = priceBook?.suppliers ?? []
  for (const price of priceBook?.material_prices ?? []) {
    if (!materialMatchesPrice(material, price))
      continue
    const supplier = suppliers.find(s => s.id === price.supplier_id)
    add({
      id: price.supplier_id,
      name: supplier?.name ?? price.supplier_id,
      currency: supplier?.currency ?? price.currency,
      fromPriceBook: true,
    })
  }
  const identity = materialIdentity(material)
  for (const m of catalogMaterials) {
    if (m.type !== 'countertop' || materialIdentity(m) !== identity)
      continue
    const vendor = m.vendor?.trim()
    if (m.supplierId) {
      add({
        id: m.supplierId,
        name: vendor || m.supplierId,
        currency: m.priceCurrency,
        fromPriceBook: false,
      })
    } else if (vendor) {
      add({
        id: `vendor:${vendor}`,
        name: vendor,
        currency: m.priceCurrency,
        fromPriceBook: false,
      })
    }
  }
  const vendor = material.vendor?.trim()
  if (material.supplierId) {
    add({
      id: material.supplierId,
      name: vendor || material.supplierId,
      currency: material.priceCurrency,
      fromPriceBook: false,
    })
  } else if (vendor) {
    add({
      id: `vendor:${vendor}`,
      name: vendor,
      currency: material.priceCurrency,
      fromPriceBook: false,
    })
  }
  return [...options.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'))
}

/** Цена прайс-бука выбранного поставщика для материала (если есть). */
export function supplierPriceFor(
  material: Pick<Material, 'name' | 'thickness' | 'decorCode'>,
  supplierId: string,
  priceBook: PriceBookDto | null | undefined,
): MaterialPriceDto | undefined {
  return priceBook?.material_prices.find(
    p => p.supplier_id === supplierId && materialMatchesPrice(material, p),
  )
}
