/**
 * Общие помощники для PDF-документов клиенту (презентация, КП, чертежи,
 * инструкция): страница A4 растрируется через canvas (кириллица шрифтами
 * браузера), затем сжимается в JPEG 0.82 и добавляется в jsPDF.
 */

export const A4_PAGE = { width: 1240, height: 1754 } as const
export const PDF_MARGIN = 64
/** Качество JPEG для растровых страниц PDF: баланс читаемости и размера. */
export const PDF_JPEG_QUALITY = 0.82

/** Опции конструктора jsPDF: A4, мм и сжатие потоков (`compress: true`). */
export function pdfDocumentOptions() {
  return { unit: 'mm' as const, format: 'a4' as const, compress: true }
}

/** canvas → data URL JPEG с заданным качеством (по умолчанию 0.82). */
export function canvasToJpegDataUrl(
  canvas: Pick<HTMLCanvasElement, 'toDataURL'>,
  quality = PDF_JPEG_QUALITY,
): string {
  return canvas.toDataURL('image/jpeg', quality)
}

export interface CanvasPage {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  width: number
  height: number
}

/** Создать белую страницу A4 и вернуть canvas + 2d-контекст. */
export function createCanvasPage(width = A4_PAGE.width, height = A4_PAGE.height): CanvasPage {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx)
    throw new Error('Canvas 2D unavailable')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  return { canvas, ctx, width, height }
}

export async function canvasPageToBlob(page: CanvasPage): Promise<Blob> {
  const blob = await new Promise<Blob | null>(resolve =>
    page.canvas.toBlob(resolve, 'image/jpeg', PDF_JPEG_QUALITY))
  if (!blob)
    throw new Error('JPEG encoding failed')
  return blob
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error('Blob to dataURL failed'))
    fr.readAsDataURL(blob)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('Image load failed'))
  })
  img.src = src
  return loaded.then(() => img)
}

/**
 * Нарисовать SVG на canvas, вписав в бокс (x, y, maxW, maxH), сохраняя
 * пропорции. Возвращает фактические ширину и высоту.
 */
export async function drawSvgInBox(
  ctx: CanvasRenderingContext2D,
  svg: string,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  maxScale = 2,
): Promise<{ width: number, height: number }> {
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
  const root = typeof DOMParser !== 'undefined'
    ? new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    : null
  const svgW = Number(root?.getAttribute('width')) || img.width || maxW
  const svgH = Number(root?.getAttribute('height')) || img.height || maxH
  const scale = Math.min(maxW / svgW, maxH / svgH, maxScale)
  const dw = svgW * scale
  const dh = svgH * scale
  ctx.drawImage(img, x + (maxW - dw) / 2, y + (maxH - dh) / 2, dw, dh)
  return { width: dw, height: dh }
}

/** Нарисовать изображение по data URL в бокс с сохранением пропорций. */
export async function drawImageInBox(
  ctx: CanvasRenderingContext2D,
  dataUrl: string,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  fill = false,
): Promise<{ width: number, height: number }> {
  const img = await loadImage(dataUrl)
  const scale = fill
    ? Math.max(maxW / img.width, maxH / img.height)
    : Math.min(maxW / img.width, maxH / img.height)
  const dw = img.width * scale
  const dh = img.height * scale
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, maxW, maxH)
  ctx.clip()
  ctx.drawImage(img, x + (maxW - dw) / 2, y + (maxH - dh) / 2, dw, dh)
  ctx.restore()
  return { width: dw, height: dh }
}

/** Отрисованный перенос текста; возвращает новую Y-координату. */
export function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): number {
  const words = text.split(/\s+/)
  let line = ''
  let cy = y
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy)
      line = word
      cy += lineHeight
    } else {
      line = test
    }
  }
  if (line)
    ctx.fillText(line, x, cy)
  return cy + lineHeight
}

/** Заголовок страницы документа: название, подзаголовок, разделитель. */
export function drawPageHeader(
  ctx: CanvasRenderingContext2D,
  title: string,
  subtitle: string,
  width = A4_PAGE.width,
  margin = PDF_MARGIN,
): number {
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 34px sans-serif'
  ctx.fillText(title, margin, margin + 22)
  ctx.font = '20px sans-serif'
  ctx.fillStyle = '#475569'
  ctx.fillText(subtitle, margin, margin + 58)
  ctx.strokeStyle = '#cbd5e1'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(margin, margin + 78)
  ctx.lineTo(width - margin, margin + 78)
  ctx.stroke()
  return margin + 100
}

/** Безопасное имя файла из названия проекта. */
export function safeFileName(name: string, prefix: string, ext: string): string {
  const clean = name.replace(/[^\p{L}\p{N}_\s-]+/gu, '').trim() || 'project'
  return `${prefix}-${clean}.${ext}`
}

/** Добавить canvas-страницу (JPEG 0.82) в jsPDF на всю A4. */
export async function addCanvasPageToPdf(
  pdf: { addImage: (data: string, format: string, x: number, y: number, w: number, h: number) => unknown },
  page: CanvasPage,
): Promise<void> {
  const dataUrl = canvasToJpegDataUrl(page.canvas)
  pdf.addImage(dataUrl, 'JPEG', 0, 0, 210, 297)
}
