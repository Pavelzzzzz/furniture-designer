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
 * Текстура ЛДСП: мягкий древесный/декоративный рисунок с волокнами и
 * лёгкой поровой неоднородностью. Достаточно реалистична для крупного плана,
 * но остаётся процедурной и офлайн.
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

  // Мягкие облака тона (неоднородность плиты)
  for (let i = 0; i < 18; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const r = 60 + rand() * 140
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    const f = 0.96 + rand() * 0.08
    g.addColorStop(0, shade(baseColor, f))
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = g
    ctx.globalAlpha = 0.18
    ctx.fillRect(0, 0, 512, 512)
  }

  // Волокна декора
  ctx.globalAlpha = 0.07
  for (let i = 0; i < 1400; i++) {
    const x = rand() * 512
    const y = rand() * 512
    const len = 10 + rand() * 42
    const factor = 0.88 + rand() * 0.22
    ctx.strokeStyle = shade(baseColor, factor)
    ctx.lineWidth = 0.6 + rand() * 1.2
    ctx.beginPath()
    if (direction === 'vertical') {
      const wobble = (rand() - 0.5) * 8
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x + wobble, y + len * 0.35, x - wobble, y + len * 0.7, x + (rand() - 0.5) * 3, y + len)
    } else {
      const wobble = (rand() - 0.5) * 8
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x + len * 0.35, y + wobble, x + len * 0.7, y - wobble, x + len, y + (rand() - 0.5) * 3)
    }
    ctx.stroke()
  }

  // Редкие «поры»
  ctx.globalAlpha = 0.05
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = shade(baseColor, 0.75 + rand() * 0.2)
    const x = rand() * 512
    const y = rand() * 512
    ctx.fillRect(x, y, 1 + rand() * 2, 0.8 + rand() * 1.4)
  }
  ctx.globalAlpha = 1
  return canvas
}

/** Паркет: доски с чередованием оттенков, волокнами и фасками. */
export function makeParquetTexture(baseColor = 0xB08968): HTMLCanvasElement | null {
  const [canvas, ctx] = makeCanvas(1024)
  if (!ctx)
    return null
  const rand = prng(42)
  const plankH = 96
  const plankW = 420
  // Базовый тёплый тон
  ctx.fillStyle = shade(baseColor, 0.92)
  ctx.fillRect(0, 0, 1024, 1024)

  for (let row = 0; row < Math.ceil(1024 / plankH); row++) {
    const offset = row % 2 === 0 ? 0 : plankW / 2
    for (let col = -1; col < Math.ceil(1024 / plankW) + 1; col++) {
      const x = col * plankW + offset
      const y = row * plankH
      const factor = 0.82 + rand() * 0.28
      ctx.fillStyle = shade(baseColor, factor)
      ctx.fillRect(x + 1, y + 1, plankW - 3, plankH - 3)

      // Продольные волокна
      ctx.save()
      ctx.beginPath()
      ctx.rect(x + 2, y + 2, plankW - 4, plankH - 4)
      ctx.clip()
      ctx.globalAlpha = 0.09
      for (let i = 0; i < 28; i++) {
        const yy = y + rand() * plankH
        const amp = (rand() - 0.5) * 7
        ctx.strokeStyle = shade(baseColor, 0.65 + rand() * 0.45)
        ctx.lineWidth = 0.6 + rand() * 1.6
        ctx.beginPath()
        ctx.moveTo(x, yy)
        ctx.bezierCurveTo(x + plankW * 0.3, yy + amp, x + plankW * 0.7, yy - amp, x + plankW, yy + (rand() - 0.5) * 3)
        ctx.stroke()
      }
      // Сучки/пятна
      ctx.globalAlpha = 0.05
      for (let k = 0; k < 3; k++) {
        const kx = x + rand() * plankW
        const ky = y + rand() * plankH
        const kr = 4 + rand() * 10
        const g = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr)
        g.addColorStop(0, shade(baseColor, 0.55))
        g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g
        ctx.fillRect(kx - kr, ky - kr, kr * 2, kr * 2)
      }
      ctx.restore()

      // Фаска/шов
      ctx.globalAlpha = 0.25
      ctx.strokeStyle = shade(baseColor, 0.45)
      ctx.lineWidth = 2
      ctx.strokeRect(x + 1, y + 1, plankW - 3, plankH - 3)
      ctx.globalAlpha = 0.12
      ctx.strokeStyle = shade(baseColor, 1.35)
      ctx.lineWidth = 1
      ctx.strokeRect(x + 2.5, y + 2.5, plankW - 6, plankH - 6)
      ctx.globalAlpha = 1
    }
  }
  return canvas
}

/** Кафельная плитка (фартук): глянцевые плитки со швами и лёгкими бликами. */
export function makeTileTexture(baseColor = 0xEDF1F4): HTMLCanvasElement | null {
  const [canvas, ctx] = makeCanvas(512)
  if (!ctx)
    return null
  ctx.fillStyle = '#c9ced3' // шов
  ctx.fillRect(0, 0, 512, 512)
  const rand = prng(3)
  const tile = 120
  const gap = 6
  for (let y = 0; y < 512 + tile; y += tile) {
    for (let x = 0; x < 512 + tile; x += tile) {
      const factor = 0.96 + rand() * 0.07
      ctx.fillStyle = shade(baseColor, factor)
      ctx.fillRect(x + gap / 2, y + gap / 2, tile - gap, tile - gap)
      // Мягкий блик
      ctx.globalAlpha = 0.08
      const g = ctx.createLinearGradient(x, y, x + tile, y + tile)
      g.addColorStop(0, 'rgba(255,255,255,0.9)')
      g.addColorStop(0.5, 'rgba(255,255,255,0.0)')
      g.addColorStop(1, 'rgba(255,255,255,0.25)')
      ctx.fillStyle = g
      ctx.fillRect(x + gap / 2, y + gap / 2, tile - gap, tile - gap)
      ctx.globalAlpha = 1
    }
  }
  return canvas
}
