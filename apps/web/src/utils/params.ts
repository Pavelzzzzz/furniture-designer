/**
 * Coerce a value from `Module.parameters` (Record<string, number | string | boolean>)
 * to a finite number. Non-numeric values (including booleans and empty strings)
 * fall back to `fallback`. Imported projects may contain arbitrary JSON, so this
 * is the single safe way to read numeric parameters.
 */
export function paramNum(value: unknown, fallback = 0): number {
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : fallback
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    if (Number.isFinite(n))
      return n
  }
  return fallback
}
