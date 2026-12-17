import { describe, expect, it } from 'vitest'
import {
  convertAmount,
  DEFAULT_EXCHANGE_RATES,
  formatPrice,
  sanitizeExchangeRates,
} from './currency'

describe('currency engine', () => {
  it('convertAmount round-trips through the BYN base', () => {
    const rates = { ...DEFAULT_EXCHANGE_RATES }
    const rub = convertAmount(100, 'BYN', 'RUB', rates)
    expect(rub).toBe(2700)
    expect(convertAmount(rub, 'RUB', 'BYN', rates)).toBe(100)
  })

  it('convertAmount handles zero and non-finite amounts', () => {
    expect(convertAmount(0, 'USD', 'BYN', DEFAULT_EXCHANGE_RATES)).toBe(0)
    expect(
      convertAmount(Number.NaN, 'USD', 'BYN', DEFAULT_EXCHANGE_RATES),
    ).toBe(0)
  })

  it('convertAmount is identity for equal currencies', () => {
    expect(convertAmount(42, 'BYN', 'BYN', DEFAULT_EXCHANGE_RATES)).toBe(42)
  })

  it('sanitizeExchangeRates drops invalid entries and keeps BYN at 1', () => {
    const rates = sanitizeExchangeRates({ RUB: -5, USD: 'x', EUR: 0.9 })
    expect(rates.BYN).toBe(1)
    expect(rates.RUB).toBe(DEFAULT_EXCHANGE_RATES.RUB)
    expect(rates.EUR).toBe(0.9)
  })

  it('formatPrice appends the currency symbol', () => {
    expect(formatPrice(1200, 'BYN')).toContain('Br')
    expect(formatPrice(10, 'RUB')).toContain('₽')
  })
})
