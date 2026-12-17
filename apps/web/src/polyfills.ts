// Polyfill: crypto.randomUUID is only available in secure contexts (HTTPS/localhost).
// The app is deployed over plain HTTP on a LAN IP, so provide an RFC 4122 v4 fallback.
// crypto.getRandomValues IS available in non-secure contexts, so the fallback is safe.
if (typeof crypto !== 'undefined' && typeof crypto.randomUUID !== 'function') {
  Object.defineProperty(crypto, 'randomUUID', {
    value: function randomUUID(): string {
      const bytes = new Uint8Array(16)
      crypto.getRandomValues(bytes)
      bytes[6] = ((bytes[6] ?? 0) & 0x0F) | 0x40 // version 4
      bytes[8] = ((bytes[8] ?? 0) & 0x3F) | 0x80 // RFC 4122 variant
      const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    },
    writable: true,
    configurable: true,
    enumerable: false,
  })
}

export {}
