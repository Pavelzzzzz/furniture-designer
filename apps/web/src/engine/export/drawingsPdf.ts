/**
 * PDF с размерными чертежами деталей: титульная спецификация + по странице
 * на каждую позицию. Растеризация SVG через canvas (кириллица шрифтами
 * браузера), сборка PDF — jsPDF. Чистая сборка страниц тестируется.
 */
import type { BoredPart } from '@/engine/boring'
import type { Part } from '@/engine/model/project'
import { drawingsIndexSvg, partDrawingSvg, partToBoredPart } from '@/engine/viz/drawings'

export interface DrawingPage {
  part: BoredPart
  meta: Part | undefined
  svg: string
  materialName: string
}

/** Собрать страницы чертежей: по одной на позицию детали. */
export function buildDrawingPages(
  parts: Part[],
  boredParts: BoredPart[],
  materialName: (id: string) => string,
): DrawingPage[] {
  const boredByName = new Map<string, BoredPart>()
  for (const bp of boredParts) {
    boredByName.set(bp.name, bp)
    for (const n of bp.numbers)
      boredByName.set(`#${n}`, bp)
  }
  const pages: DrawingPage[] = []
  for (const part of parts) {
    const bored = boredByName.get(part.name)
      ?? boredByName.get(`#${part.number}`)
      ?? partToBoredPart(part)
    const mat = materialName(part.materialId)
    pages.push({
      part: { ...bored, quantity: part.quantity },
      meta: part,
      svg: partDrawingSvg(bored, part, { materialName: mat }),
      materialName: mat,
    })
  }
  return pages
}

/** Титульная страница-спецификация (`parts.length` строк). */
export function buildIndexSvg(
  parts: Part[],
  boredParts: BoredPart[],
  materialName: (id: string) => string,
  projectName: string,
): string {
  const boredByName = new Map<string, BoredPart>()
  for (const bp of boredParts)
    boredByName.set(bp.name, bp)
  return drawingsIndexSvg(
    parts.map((p) => {
      const bored = boredByName.get(p.name) ?? partToBoredPart(p)
      return {
        part: { ...bored, quantity: p.quantity },
        materialName: materialName(p.materialId),
        depth: p.depth,
      }
    }),
    projectName,
  )
}

// A4 при ~150 dpi.
const PAGE_W = 1240
const PAGE_H = 1754
const MARGIN = 60

function loadImage(svg: string): Promise<HTMLImageElement> {
  const img = new Image()
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('SVG rasterization failed'))
  })
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  return loaded.then(() => img)
}

async function renderSvgPage(
  svg: string,
  title: string,
  subtitle: string,
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = PAGE_W
  canvas.height = PAGE_H
  const ctx = canvas.getContext('2d')
  if (!ctx)
    throw new Error('Canvas 2D unavailable')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 30px sans-serif'
  ctx.fillText(title, MARGIN, MARGIN + 18)
  ctx.font = '20px sans-serif'
  ctx.fillStyle = '#475569'
  ctx.fillText(subtitle, MARGIN, MARGIN + 52)
  ctx.strokeStyle = '#cbd5e1'
  ctx.beginPath()
  ctx.moveTo(MARGIN, MARGIN + 72)
  ctx.lineTo(PAGE_W - MARGIN, MARGIN + 72)
  ctx.stroke()

  const img = await loadImage(svg)
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  const svgW = Number(root.getAttribute('width')) || PAGE_W - MARGIN * 2
  const svgH = Number(root.getAttribute('height')) || PAGE_H / 2
  const availW = PAGE_W - MARGIN * 2
  const availH = PAGE_H - MARGIN - 140
  const scale = Math.min(availW / svgW, availH / svgH, 1.4)
  const dw = svgW * scale
  const dh = svgH * scale
  ctx.drawImage(img, (PAGE_W - dw) / 2, MARGIN + 92 + (availH - dh) / 2, dw, dh)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob)
    throw new Error('PNG encoding failed')
  return blob
}

/** Собрать и скачать PDF с размерными чертежами. */
export async function exportDrawingsPdf(
  parts: Part[],
  boredParts: BoredPart[],
  materialName: (id: string) => string,
  projectName: string,
): Promise<void> {
  const { jsPDF: JsPdf } = await import('jspdf')
  const pdf = new JsPdf({ unit: 'mm', format: 'a4' })

  const addPageFromBlob = async (blob: Blob) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader()
      fr.onload = () => resolve(String(fr.result))
      fr.onerror = () => reject(new Error('PNG to dataURL failed'))
      fr.readAsDataURL(blob)
    })
    pdf.addImage(dataUrl, 'PNG', 0, 0, 210, 297)
  }

  const indexSvg = buildIndexSvg(parts, boredParts, materialName, projectName)
  await addPageFromBlob(await renderSvgPage(
    indexSvg,
    'Спецификация деталей',
    `${projectName} · позиций: ${parts.length}`,
  ))

  for (const page of buildDrawingPages(parts, boredParts, materialName)) {
    pdf.addPage()
    const blob = await renderSvgPage(
      page.svg,
      `№${page.part.numbers.join(', ')} ${page.part.name}`,
      `${page.part.width}×${page.part.height} мм · ${page.materialName} · ${page.part.quantity} шт`,
    )
    await addPageFromBlob(blob)
  }

  const safe = projectName.replace(/[^\p{L}\p{N}_\s-]+/gu, '').trim() || 'project'
  pdf.save(`drawings-${safe}.pdf`)
}
