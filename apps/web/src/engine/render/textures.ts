/**
 * Процедурные текстуры для фотореалистичного режима: decorate ЛДСП
 * (елочка/полоса), паркетный пол, кафельная плитка. Генерируются на canvas,
 * без внешних файлов — работает офлайн. В node-окружении возвращают null.
 */

type Ctx = CanvasRenderingContext2D

/** Детерминированный PRNG (mulberry32), чтобы текстура не «мерцала» между кадрами. */
function prng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6D2B79F5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeCanvas(size: number): [HTMLCanvasElement, Ctx | null] {
  if (typeof document === 'undefined')
    return [null as unknown as HTMLCanvasElement, null]
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  return [canvas, canvas.getContext('2d')]
}

function shade(hex: number, factor: number): string {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 255) * factor)))
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 255) * factor)))
  const b = Math.min(255, Math.max(0, Math.round((hex & 255) * factor)))
  return `rgb(${r},${g},${b})`
}

/**
 * Текстура ЛДСП: лёгкая текстураdecorate в direction ('vertical' — ёлочка
 * из коротких штрихов вдоль вертикали). baseColor — цвет декора в number.
 */
export function makeLdspTexture(
  baseColor: number,
  direction: 'horizontal' | 'vertical' = 'vertical',
  seed = 7,
): HTMLCanvasElement | null {
  const [canvas, ctx] = makeCanvas(512)
  if (!ctx)
    return null
  const rand = prng(seed)
  ctx.fillStyle = shade(baseColor, 1)
  ctx.fillRect(0, 0, 512, 512)
  // Тонкие волокна/полосы декора
  ctx.globalAlpha = 0.06
  for (let i = 0; i < 900; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const len = 8 + rand() * 24
    const factor = 0.92 + rand() * 0.16
    ctx.strokeStyle = shade(baseColor, factor)
    ctx.lineWidth = 1 + rand() * 1.5
    ctx.beginPath()
    if (direction === 'vertical') {
      ctx.moveTo(x, y)
      ctx.lineTo(x + (rand() - 0.5) * 2, y + len)
    } else {
      ctx.moveTo(x, y)
      ctx.lineTo(x + len, y + (rand() - 0.5) * 2)
    }
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  return canvas
}

/** Паркет: доски с чередованием оттенков и швами. */
export function makeParquetTexture(baseColor = 0xB08968): HTMLCanvasElement | null {
  const [canvas, ctx] = makeCanvas(512)
  if (!ctx)
    return null
  const rand = prng(42)
  const plankH = 64
  const plankW = 256
  for (let row = 0; row < 512 / plankH; row++) {
    const offset = row % 2 === 0 ? 0 : plankW / 2
    for (let col = -1; col < 512 / plankW + 1; col++) {
      const factor = 0.85 + rand() * 0.3
      ctx.fillStyle = shade(baseColor, factor)
      ctx.fillRect(col * plankW + offset, row * plankH, plankW - 2, plankH - 2)
      // Волокно доски
      ctx.globalAlpha = 0.08
      for (let i = 0; i < 12; i++) {
        const y = row * plankH + rand() * plankH
        ctx.strokeStyle = shade(baseColor, 0.7 + rand() * 0.5)
        ctx.beginPath()
        ctx.moveTo(col * plankW + offset, y)
        ctx.lineTo(col * plankW + offset + plankW, y + (rand() - 0.5) * 4)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
  }
  return canvas
}

/** Кафельная плитка (фартук): сетка со светлыми швами. */
export function makeTileTexture(baseColor = 0xE8ECEF): HTMLCanvasElement | null {
  const [canvas, ctx] = makeCanvas(256)
  if (!ctx)
    return null
  ctx.fillStyle = '#cfd4d8' // шов
  ctx.fillRect(0, 0, 256, 256)
  const rand = prng(3)
  const tile = 120
  const gap = 6
  for (let y = 0; y < 256; y += tile) {
    for (let x = 0; x < 256; x += tile) {
      ctx.fillStyle = shade(baseColor, 0.97 + rand() * 0.06)
      ctx.fillRect(x + gap / 2, y + gap / 2, tile - gap, tile - gap)
    }
  }
  return canvas
}
