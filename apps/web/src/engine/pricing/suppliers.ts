import type { CurrencyCode } from './currency'

export type SupplierKind = 'material' | 'hardware'

export interface Supplier {
  id: string
  name: string
  kind: SupplierKind
  /** Currency in which this supplier quotes prices. */
  currency: CurrencyCode
}

/**
 * Supplier catalog (SPEC.md): ЛДСП-поставщики EGGER/Kronospan/Lamarty/Swisspan
 * и производители фурнитуры Blum/Hettich/GTV/Boyard.
 * HardwareItem.brand maps 1:1 onto the hardware suppliers below.
 */
export const DEFAULT_SUPPLIERS: Supplier[] = [
  { id: 'egger', name: 'EGGER', kind: 'material', currency: 'EUR' },
  { id: 'kronospan', name: 'Kronospan', kind: 'material', currency: 'EUR' },
  { id: 'lamarty', name: 'Lamarty', kind: 'material', currency: 'BYN' },
  { id: 'swisspan', name: 'Swisspan', kind: 'material', currency: 'BYN' },
  { id: 'caesarstone', name: 'Caesarstone', kind: 'material', currency: 'BYN' },
  { id: 'technistone', name: 'Technistone', kind: 'material', currency: 'BYN' },
  { id: 'laplamell', name: 'Laplamell', kind: 'material', currency: 'BYN' },
  { id: 'kerama-marazzi', name: 'Kerama Marazzi', kind: 'material', currency: 'BYN' },
  { id: 'blum', name: 'Blum', kind: 'hardware', currency: 'EUR' },
  { id: 'hettich', name: 'Hettich', kind: 'hardware', currency: 'EUR' },
  { id: 'gtv', name: 'GTV', kind: 'hardware', currency: 'BYN' },
  { id: 'boyard', name: 'Boyard', kind: 'hardware', currency: 'BYN' },
  { id: 'generic', name: 'Прочее', kind: 'hardware', currency: 'BYN' },
]

export function getSupplier(id: string | undefined): Supplier | undefined {
  return DEFAULT_SUPPLIERS.find(s => s.id === id)
}

export function supplierCurrency(
  id: string | undefined,
): CurrencyCode | undefined {
  return getSupplier(id)?.currency
}
