import type { Module } from '@/engine/model/project'
import { assemblySvg } from '../assembly'
import { addCanvasPageToPdf, type CanvasPage, createCanvasPage, pdfDocumentOptions } from './pdfHelpers'

/**
 * Инструкция сборки проекта: по странице на модуль с разнесённой схемой.
 * Чистая часть (buildInstructionPages) тестируема в юнит-тестах; растеризация
 * страниц через canvas + jsPDF — браузерная, покрыта e2e.
 */

export interface InstructionPage {
  module: Module
  svg: string
}

/** Страницы инструкции: одна на модуль, схема строится движком assembly. */
export function buildInstructionPages(modules: Module[]): InstructionPage[] {
  return modules.map(m => ({ module: m, svg: assemblySvg(m) }))
}

// A4 при ~150 dpi — баланс качества и размера файла.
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

/** Страница инструкции как canvas: заголовок + схема (кириллица из шрифтов браузера). */
async function renderPage(page: InstructionPage, projectName: string): Promise<CanvasPage> {
  const canvasPage = createCanvasPage(PAGE_W, PAGE_H)
  const ctx = canvasPage.ctx

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  // Шапка страницы.
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 34px sans-serif'
  ctx.fillText(page.module.name, MARGIN, MARGIN + 20)
  ctx.font = '22px sans-serif'
  ctx.fillStyle = '#475569'
  const { width: w, height: h, depth: d } = page.module.dimensions
  ctx.fillText(`${projectName} · габариты ${w}×${h}×${d} мм`, MARGIN, MARGIN + 58)
  ctx.strokeStyle = '#cbd5e1'
  ctx.beginPath()
  ctx.moveTo(MARGIN, MARGIN + 80)
  ctx.lineTo(PAGE_W - MARGIN, MARGIN + 80)
  ctx.stroke()

  // Схема по центру оставшейся области.
  const img = await loadImage(page.svg)
  const svgRoot = new DOMParser().parseFromString(page.svg, 'image/svg+xml').documentElement
  const svgW = Number(svgRoot.getAttribute('width')) || PAGE_W - MARGIN * 2
  const svgH = Number(svgRoot.getAttribute('height')) || PAGE_H / 2
  const availW = PAGE_W - MARGIN * 2
  const availH = PAGE_H - MARGIN - 160
  const scale = Math.min(availW / svgW, availH / svgH, 1.5)
  const dw = svgW * scale
  const dh = svgH * scale
  ctx.drawImage(img, (PAGE_W - dw) / 2, MARGIN + 100 + (availH - dh) / 2, dw, dh)

  return canvasPage
}

/** Собрать и скачать PDF-инструкцию сборки всего проекта. */
export async function exportInstructionPdf(modules: Module[], projectName: string): Promise<void> {
  const { jsPDF: JsPdf } = await import('jspdf')
  const pdf = new JsPdf(pdfDocumentOptions())

  for (const [i, page] of buildInstructionPages(modules).entries()) {
    if (i > 0)
      pdf.addPage()
    await addCanvasPageToPdf(pdf, await renderPage(page, projectName))
  }

  pdf.save(`instruction-${projectName.replace(/[^\p{L}\p{N}_\s-]+/gu, '').trim() || 'project'}.pdf`)
}
