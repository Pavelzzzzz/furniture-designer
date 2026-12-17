import { describe, expect, it } from 'vitest'
import { paramNum } from './params'

describe('paramNum', () => {
  it('passes through finite numbers unchanged', () => {
    expect(paramNum(42, 0)).toBe(42)
    expect(paramNum(0, 16)).toBe(0)
    expect(paramNum(-5.5, 0)).toBe(-5.5)
  })

  it('falls back for non-finite numbers', () => {
    expect(paramNum(Number.NaN, 16)).toBe(16)
    expect(paramNum(Infinity, 16)).toBe(16)
  })

  it('parses numeric strings', () => {
    expect(paramNum('16', 0)).toBe(16)
    expect(paramNum(' 12.5 ', 0)).toBe(12.5)
    expect(paramNum('-3', 0)).toBe(-3)
  })

  it('falls back for empty or non-numeric strings', () => {
    expect(paramNum('', 16)).toBe(16)
    expect(paramNum('   ', 16)).toBe(16)
    expect(paramNum('abc', 16)).toBe(16)
    expect(paramNum('12abc', 16)).toBe(16)
  })

  it('falls back for booleans, null and undefined', () => {
    expect(paramNum(true, 16)).toBe(16)
    expect(paramNum(false, 16)).toBe(16)
    expect(paramNum(null, 16)).toBe(16)
    expect(paramNum(undefined, 16)).toBe(16)
    expect(paramNum({}, 16)).toBe(16)
  })

  it('defaults fallback to 0', () => {
    expect(paramNum('nope')).toBe(0)
  })
})
