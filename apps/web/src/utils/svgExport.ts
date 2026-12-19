/**
 * Экспорт SVG-строк в файлы и растровые PNG через canvas (без headless-браузера).
 * Только браузерные API — юнит-тесты не трогают эти функции.
 */

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** Скачать SVG-строку как .svg файл. */
export function downloadSvg(svg: string, filename: string): void {
  triggerDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), filename)
}

/** Отрисовать SVG в PNG-blob с заданным множителем разрешения. */
export async function svgToPngBlob(svg: string, scale = 2): Promise<Blob> {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = doc.documentElement
  const w = Number(root.getAttribute('width')) || 800
  const h = Number(root.getAttribute('height')) || 600

  // Data URL надёжнее blob:URL для <img> при инлайн-SVG.
  const img = new Image()
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('SVG rasterization failed'))
  })
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await loaded

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx)
    throw new Error('Canvas 2D unavailable')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob)
    throw new Error('PNG encoding failed')
  return blob
}

/** Скачать SVG как PNG (растровый экспорт для мессенджеров/печати). */
export async function downloadSvgAsPng(svg: string, filename: string, scale = 2): Promise<void> {
  triggerDownload(await svgToPngBlob(svg, scale), filename)
}
