export type CurrencyCode = 'BYN' | 'RUB' | 'USD' | 'EUR'

export interface CurrencyMeta {
  code: CurrencyCode
  symbol: string
  name: string
}

/** Switcher order: BYN is the project default, RUB first among alternatives. */
export const CURRENCIES: CurrencyMeta[] = [
  { code: 'BYN', symbol: 'Br', name: 'Белорусский рубль' },
  { code: 'RUB', symbol: '₽', name: 'Российский рубль' },
  { code: 'USD', symbol: '$', name: 'Доллар США' },
  { code: 'EUR', symbol: '€', name: 'Евро' },
]

const CURRENCY_CODES = new Set<string>(CURRENCIES.map(c => c.code))

/**
 * Exchange rates expressed as units of each currency per 1 BYN.
 * BYN is always 1; the others are user-editable in project settings.
 */
export type ExchangeRates = Record<CurrencyCode, number>

export const DEFAULT_EXCHANGE_RATES: ExchangeRates = {
  BYN: 1,
  RUB: 27,
  USD: 0.33,
  EUR: 0.3,
}

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && CURRENCY_CODES.has(value)
}

/** Normalize an arbitrary value to a currency, falling back to `fallback`. */
export function sanitizeCurrency(
  value: unknown,
  fallback: CurrencyCode = 'BYN',
): CurrencyCode {
  return isCurrencyCode(value) ? value : fallback
}

/** Normalize a raw rates object; unknown/invalid entries fall back to defaults. */
export function sanitizeExchangeRates(raw: unknown): ExchangeRates {
  const rates: ExchangeRates = { ...DEFAULT_EXCHANGE_RATES }
  if (typeof raw === 'object' && raw !== null) {
    for (const { code } of CURRENCIES) {
      const value = (raw as Record<string, unknown>)[code]
      if (typeof value === 'number' && Number.isFinite(value) && value > 0)
        rates[code] = value
    }
  }
  rates.BYN = 1 // BYN is the base and must stay 1
  return rates
}

/**
 * Convert an amount between currencies via the BYN-based rate table.
 * Amounts are rounded to 2 decimals to avoid float dust in totals.
 */
export function convertAmount(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: ExchangeRates,
): number {
  if (!Number.isFinite(amount) || amount === 0)
    return 0
  if (from === to)
    return amount
  const fromRate = rates[from]
  const toRate = rates[to]
  if (!fromRate || !toRate)
    return amount
  const bynAmount = amount / fromRate
  return Math.round(bynAmount * toRate * 100) / 100
}

/** Format a price for display: grouped thousands + currency symbol, e.g. "1 200 Br". */
export function formatPrice(amount: number, code: CurrencyCode): string {
  const meta = CURRENCIES.find(c => c.code === code)
  const symbol = meta ? meta.symbol : code
  const formatted = new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 2,
  }).format(amount)
  return `${formatted} ${symbol}`
}
