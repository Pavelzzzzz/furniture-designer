import type { Project } from '@/engine/model/project'
/**
 * Коммерческое предложение (КП) клиенту в PDF: состав проекта, габариты
 * модулей, помещение, смета по разделам и итоговая сумма. Чистая модель
 * (`buildProposalDocument`) тестируется; рендер — canvas + jsPDF.
 */
import type { CurrencyCode } from '@/engine/pricing/currency'
import type { QuoteResponseDto, QuoteTotals } from '@/engine/pricing/quote'
import { applianceLabelFromCategory } from '@/engine/appliances/catalog'
import { countPartPieces } from '@/engine/model/project'
import { convertAmount, formatPrice } from '@/engine/pricing/currency'
import {
  addCanvasPageToPdf,
  createCanvasPage,
  drawPageHeader,
  drawWrappedText,
  PDF_MARGIN,
  pdfDocumentOptions,
  safeFileName,
} from './pdfHelpers'

export interface ProposalModuleRow {
  number: number
  name: string
  dimensions: string
}

export interface ProposalLine {
  label: string
  quantity: number
  unit: string
  total: number
}

export interface ProposalSection {
  title: string
  rows: ProposalLine[]
}

export interface ProposalDocument {
  projectName: string
  date: string
  currency: CurrencyCode
  room: { width: number, depth: number, height: number } | null
  modules: ProposalModuleRow[]
  partsCount: number
  sections: ProposalSection[]
  bestTotal: number
  selectedTotal: number
  hasQuote: boolean
}

const SERVICE_LABELS: Record<string, string> = {
  cutting: 'Распил плитных материалов',
  edge_banding: 'Обработка кромки ПВХ',
  boring: 'Присадка отверстий',
}

const HARDWARE_LABELS: Record<string, string> = {
  hinge: 'Петли',
  drawer_slide: 'Направляющие выдвижных ящиков',
  lift_system: 'Подъёмные механизмы',
  sliding_door: 'Раздвижные двери',
  leg: 'Опоры и ножки',
  connector: 'Соединители',
  handle: 'Ручки',
}

function formatDate(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  return `${dd}.${mm}.${date.getFullYear()}`
}

function hardwareLabel(category: string): string {
  return applianceLabelFromCategory(category) ?? HARDWARE_LABELS[category] ?? category
}

/** Собрать модель КП из проекта и сметы (смета может быть ещё не рассчитана). */
export function buildProposalDocument(input: {
  project: Project
  quote: QuoteResponseDto | null
  totals: QuoteTotals
  date?: Date
}): ProposalDocument {
  const { project, quote, totals } = input
  // Смета приходит в валюте ответа (у бэкенда — BYN); КП клиенту считаем
  // и печатаем в валюте проекта, пересчитывая суммы по курсам проекта.
  const quoteCurrency = ((quote?.currency as CurrencyCode | undefined) ?? project.currency) as CurrencyCode
  const currency = project.currency
  const toProject = (amount: number): number =>
    convertAmount(amount, quoteCurrency, currency, project.exchangeRates)
  const sections: ProposalSection[] = []
  if (quote) {
    if (quote.materials.length > 0) {
      sections.push({
        title: 'Материалы',
        rows: quote.materials.map(m => ({
          label: m.name,
          quantity: m.sheets,
          unit: 'лист',
          total: toProject(m.best_total),
        })),
      })
    }
    if (quote.hardware.length > 0) {
      sections.push({
        title: 'Фурнитура и техника',
        rows: quote.hardware.map(h => ({
          label: hardwareLabel(h.category),
          quantity: h.quantity,
          unit: 'шт',
          total: toProject(h.best_total),
        })),
      })
    }
    if (quote.services.length > 0) {
      sections.push({
        title: 'Услуги производства',
        rows: quote.services.map(s => ({
          label: SERVICE_LABELS[s.service] ?? s.service,
          quantity: s.quantity,
          unit: s.unit === 'm2' ? 'м²' : s.unit === 'm' ? 'п.м' : s.unit === 'hole' ? 'отв.' : 'шт',
          total: toProject(s.best_total),
        })),
      })
    }
  }
  const room = project.room?.enabled
    ? {
        width: project.room.width,
        depth: project.room.depth,
        height: project.room.height,
      }
    : null
  return {
    projectName: project.name,
    date: formatDate(input.date ?? new Date()),
    currency,
    room,
    modules: project.modules.map(m => ({
      number: m.number,
      name: m.name,
      dimensions: `${m.dimensions.width}×${m.dimensions.height}×${m.dimensions.depth} мм`,
    })),
    partsCount: countPartPieces(project.parts),
    sections,
    bestTotal: toProject(totals.best),
    selectedTotal: toProject(totals.selected),
    hasQuote: quote !== null,
  }
}

function drawSummaryCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  value: string,
): void {
  ctx.fillStyle = '#f8fafc'
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 14)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#64748b'
  ctx.font = '17px sans-serif'
  ctx.fillText(title, x + 18, y + 32)
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 24px sans-serif'
  ctx.fillText(value, x + 18, y + 68)
}

/** Собрать и скачать PDF коммерческого предложения. */
export async function exportProposalPdf(doc: ProposalDocument): Promise<void> {
  const { jsPDF: JsPdf } = await import('jspdf')
  const pdf = new JsPdf({ unit: 'mm', format: 'a4' })
  const margin = PDF_MARGIN
  const contentW = 1240 - margin * 2

  // --- Страница 1: титул + состав проекта ---
  const page1 = createCanvasPage()
  const ctx = page1.ctx
  let y = drawPageHeader(
    ctx,
    'Коммерческое предложение',
    `${doc.projectName} · от ${doc.date}`,
  )

  // Карточки сводки.
  const cardW = (contentW - 24 * 2) / 3
  drawSummaryCard(ctx, margin, y, cardW, 96, 'Модулей', String(doc.modules.length))
  drawSummaryCard(
    ctx,
    margin + cardW + 24,
    y,
    cardW,
    96,
    'Помещение',
    doc.room ? `${doc.room.width}×${doc.room.depth} мм` : 'не задано',
  )
  drawSummaryCard(
    ctx,
    margin + (cardW + 24) * 2,
    y,
    cardW,
    96,
    'Смета',
    doc.hasQuote ? formatPrice(doc.selectedTotal, doc.currency) : 'не рассчитана',
  )
  y += 96 + 44

  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 24px sans-serif'
  ctx.fillText('Состав проекта', margin, y)
  y += 18
  ctx.fillStyle = '#475569'
  ctx.font = '18px sans-serif'
  ctx.fillText(
    `Деталей: ${doc.partsCount} шт${doc.room ? ` · высота помещения ${doc.room.height} мм` : ''}`,
    margin,
    y,
  )
  y += 28

  if (doc.modules.length === 0) {
    ctx.fillStyle = '#64748b'
    ctx.font = '20px sans-serif'
    ctx.fillText('В проекте пока нет модулей.', margin, y + 16)
    y += 56
  } else {
    // Таблица модулей.
    const colNo = margin
    const colName = margin + 70
    const colSize = margin + 560
    ctx.fillStyle = '#1e293b'
    ctx.font = 'bold 18px sans-serif'
    ctx.fillText('№', colNo, y)
    ctx.fillText('Модуль', colName, y)
    ctx.fillText('Габариты (Ш×В×Г)', colSize, y)
    y += 12
    ctx.strokeStyle = '#cbd5e1'
    ctx.beginPath()
    ctx.moveTo(margin, y)
    ctx.lineTo(1240 - margin, y)
    ctx.stroke()
    y += 26
    for (const [i, mod] of doc.modules.entries()) {
      if (y > 1600) {
        ctx.fillStyle = '#64748b'
        ctx.font = '16px sans-serif'
        ctx.fillText(`… и ещё ${doc.modules.length - i} поз.`, margin, y)
        break
      }
      if (i % 2 === 0) {
        ctx.fillStyle = '#f1f5f9'
        ctx.fillRect(margin, y - 19, contentW, 28)
      }
      ctx.fillStyle = '#0f172a'
      ctx.font = '18px sans-serif'
      ctx.fillText(String(mod.number), colNo, y)
      const name = mod.name.length > 34 ? `${mod.name.slice(0, 33)}…` : mod.name
      ctx.fillText(name, colName, y)
      ctx.fillText(mod.dimensions, colSize, y)
      y += 28
    }
  }

  ctx.fillStyle = '#64748b'
  ctx.font = '16px sans-serif'
  y = drawWrappedText(
    ctx,
    'Предложение сформировано автоматически по текущей конфигурации проекта. '
    + 'Итоговая стоимость уточняется после согласования материалов, фурнитуры и замеров помещения.',
    margin,
    Math.min(y + 30, 1640),
    contentW,
    22,
  )
  void y
  await addCanvasPageToPdf(pdf, page1)

  // --- Страница 2: смета ---
  const page2 = createCanvasPage()
  const ctx2 = page2.ctx
  let y2 = drawPageHeader(ctx2, 'Смета проекта', `${doc.projectName} · ${doc.date}`)
  if (!doc.hasQuote || doc.sections.length === 0) {
    ctx2.fillStyle = '#475569'
    ctx2.font = '20px sans-serif'
    ctx2.fillText('Смета ещё не рассчитана.', margin, y2 + 20)
  } else {
    for (const section of doc.sections) {
      if (y2 > 1480) {
        ctx2.fillStyle = '#64748b'
        ctx2.font = '16px sans-serif'
        ctx2.fillText('Продолжение сметы — на следующей странице.', margin, y2 + 10)
        break
      }
      ctx2.fillStyle = '#0f172a'
      ctx2.font = 'bold 22px sans-serif'
      ctx2.fillText(section.title, margin, y2)
      y2 += 26
      ctx2.font = '17px sans-serif'
      for (const row of section.rows) {
        if (y2 > 1640)
          break
        ctx2.fillStyle = '#0f172a'
        const label = row.label.length > 44 ? `${row.label.slice(0, 43)}…` : row.label
        ctx2.fillText(label, margin, y2)
        ctx2.fillStyle = '#64748b'
        ctx2.fillText(`${row.quantity} ${row.unit}`, margin + 700, y2)
        ctx2.fillStyle = '#0f172a'
        const totalText = formatPrice(row.total, doc.currency)
        ctx2.fillText(totalText, 1240 - margin - ctx2.measureText(totalText).width, y2)
        y2 += 26
      }
      y2 += 18
    }
    y2 = Math.min(y2, 1580)
    ctx2.strokeStyle = '#0f172a'
    ctx2.lineWidth = 2
    ctx2.beginPath()
    ctx2.moveTo(margin, y2)
    ctx2.lineTo(1240 - margin, y2)
    ctx2.stroke()
    y2 += 38
    ctx2.fillStyle = '#0f172a'
    ctx2.font = 'bold 24px sans-serif'
    ctx2.fillText('Итого по предложению:', margin, y2)
    const totalText = formatPrice(doc.selectedTotal, doc.currency)
    ctx2.fillText(totalText, 1240 - margin - ctx2.measureText(totalText).width, y2)
  }
  await addCanvasPageToPdf(pdf, page2)

  pdf.save(safeFileName(doc.projectName, 'kp', 'pdf'))
}
