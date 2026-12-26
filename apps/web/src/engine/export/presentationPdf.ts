import type { Project } from '@/engine/model/project'
/**
 * Презентация проекта клиенту (PDF): обложка со снимком 3D, план
 * помещения с размерами, спецификация модулей и материалов, смета.
 * Модель `buildPresentationDocument` — чистая и тестируемая.
 */
import type { CurrencyCode } from '@/engine/pricing/currency'
import type { QuoteResponseDto, QuoteTotals } from '@/engine/pricing/quote'
import { formatPrice } from '@/engine/pricing/currency'
import { planSvg } from '@/engine/viz/planSvg'
import {
  addCanvasPageToPdf,
  createCanvasPage,
  drawImageInBox,
  drawPageHeader,
  drawSvgInBox,
  drawWrappedText,
  PDF_MARGIN,
  pdfDocumentOptions,
  safeFileName,
} from './pdfHelpers'
import { buildProposalDocument, type ProposalSection } from './proposalPdf'

export interface PresentationMaterialRow {
  name: string
  type: string
  color: string
}

export interface PresentationDocument {
  projectName: string
  date: string
  currency: CurrencyCode
  room: { width: number, depth: number, height: number, windows: number, doors: number, lighting: 'day' | 'evening' } | null
  modules: Array<{ number: number, name: string, dimensions: string }>
  materials: PresentationMaterialRow[]
  partsCount: number
  sections: ProposalSection[]
  selectedTotal: number
  hasQuote: boolean
  planSvg: string | null
  screenshots: string[]
}

/** Собрать модель презентации проекта из проекта, сметы и снимков 3D. */
export function buildPresentationDocument(input: {
  project: Project
  quote?: QuoteResponseDto | null
  totals?: QuoteTotals
  screenshots?: string[]
  date?: Date
}): PresentationDocument {
  const { project } = input
  const proposal = buildProposalDocument({
    project,
    quote: input.quote ?? null,
    totals: input.totals ?? { best: 0, selected: 0 },
    date: input.date,
  })
  const room = project.room?.enabled
    ? {
        width: project.room.width,
        depth: project.room.depth,
        height: project.room.height,
        windows: project.room.windows.length,
        doors: project.room.doors.length,
        lighting: project.room.lighting,
      }
    : null
  return {
    projectName: proposal.projectName,
    date: proposal.date,
    currency: proposal.currency,
    room,
    modules: proposal.modules,
    materials: project.materials.map(m => ({
      name: m.name,
      type: m.type,
      color: m.color ?? '#e2e8f0',
    })),
    partsCount: proposal.partsCount,
    sections: proposal.sections,
    selectedTotal: proposal.selectedTotal,
    hasQuote: proposal.hasQuote,
    planSvg: project.room ? planSvg(project.room, project.modules, { scale: 0.07 }) : null,
    screenshots: (input.screenshots ?? []).filter(s => typeof s === 'string' && s.startsWith('data:image/')),
  }
}

/** Собрать и скачать PDF-презентацию проекта. */
export async function exportPresentationPdf(doc: PresentationDocument): Promise<void> {
  const { jsPDF: JsPdf } = await import('jspdf')
  const pdf = new JsPdf(pdfDocumentOptions())
  const margin = PDF_MARGIN
  const contentW = 1240 - margin * 2

  // === Страница 1: обложка ===
  const cover = createCanvasPage()
  const c = cover.ctx
  c.fillStyle = '#0f172a'
  c.fillRect(0, 0, 1240, 420)
  c.fillStyle = '#ffffff'
  c.font = 'bold 24px sans-serif'
  c.fillText('ПРЕЗЕНТАЦИЯ ПРОЕКТА', margin, 100)
  c.font = 'bold 46px sans-serif'
  const titleLines = doc.projectName.length > 28
    ? [doc.projectName.slice(0, 28), doc.projectName.slice(28)]
    : [doc.projectName]
  let titleY = 180
  for (const line of titleLines) {
    c.fillText(line, margin, titleY)
    titleY += 56
  }
  c.fillStyle = '#cbd5e1'
  c.font = '22px sans-serif'
  c.fillText(`Дата: ${doc.date}`, margin, Math.min(titleY + 14, 370))

  if (doc.screenshots[0]) {
    await drawImageInBox(c, doc.screenshots[0], margin, 450, contentW, 720, true)
  } else {
    c.fillStyle = '#f1f5f9'
    c.fillRect(margin, 450, contentW, 720)
    c.fillStyle = '#64748b'
    c.font = '24px sans-serif'
    c.fillText('3D-визуализация появится после снимка сцены', margin + 40, 820)
  }

  c.fillStyle = '#0f172a'
  c.font = 'bold 26px sans-serif'
  c.fillText('Ключевые параметры', margin, 1240)
  c.font = '21px sans-serif'
  c.fillStyle = '#334155'
  let cy = 1284
  const facts = [
    `Модулей: ${doc.modules.length} · деталей: ${doc.partsCount} шт`,
    doc.room
      ? `Помещение: ${doc.room.width}×${doc.room.depth}×${doc.room.height} мм · окна: ${doc.room.windows} · двери: ${doc.room.doors}`
      : 'Помещение: не задано',
    doc.room
      ? `Сценарий освещения: ${doc.room.lighting === 'evening' ? 'вечерний' : 'дневной'}`
      : null,
    doc.hasQuote
      ? `Ориентировочная смета: ${formatPrice(doc.selectedTotal, doc.currency)}`
      : 'Смета: будет рассчитана после согласования состава',
  ].filter((x): x is string => Boolean(x))
  for (const fact of facts) {
    cy = drawWrappedText(c, `• ${fact}`, margin, cy, contentW, 30)
    cy += 4
  }
  await addCanvasPageToPdf(pdf, cover)

  // === Страница 2: план помещения ===
  if (doc.planSvg) {
    pdf.addPage()
    const plan = createCanvasPage()
    const p = plan.ctx
    const y = drawPageHeader(
      p,
      'План помещения',
      doc.room
        ? `${doc.room.width}×${doc.room.depth}×${doc.room.height} мм · мебели: ${doc.modules.length}`
        : doc.projectName,
    )
    await drawSvgInBox(p, doc.planSvg, margin, y, contentW, 1180, 1.6)
    p.fillStyle = '#475569'
    p.font = '18px sans-serif'
    drawWrappedText(
      p,
      'Голубые линии — оконные проёмы, оранжевые — дверные. '
      + 'Габариты комнаты указаны в миллиметрах, направления — по осям X/Z плана.',
      margin,
      y + 1210,
      contentW,
      26,
    )
    await addCanvasPageToPdf(pdf, plan)
  }

  // === Страница 3: спецификация ===
  pdf.addPage()
  const spec = createCanvasPage()
  const s = spec.ctx
  let sy = drawPageHeader(s, 'Спецификация', `${doc.projectName} · ${doc.date}`)
  s.fillStyle = '#0f172a'
  s.font = 'bold 24px sans-serif'
  s.fillText('Модули', margin, sy)
  sy += 34
  if (doc.modules.length === 0) {
    s.fillStyle = '#64748b'
    s.font = '20px sans-serif'
    s.fillText('В проекте нет модулей.', margin, sy)
    sy += 40
  } else {
    s.font = '19px sans-serif'
    doc.modules.forEach((mod, i) => {
      if (sy > 980)
        return
      if (i % 2 === 0) {
        s.fillStyle = '#f1f5f9'
        s.fillRect(margin, sy - 21, contentW, 30)
      }
      s.fillStyle = '#0f172a'
      s.fillText(`${mod.number}. ${mod.name}`, margin + 8, sy)
      const size = mod.dimensions
      s.fillText(size, 1240 - margin - s.measureText(size).width - 8, sy)
      sy += 30
    })
  }
  sy += 30
  s.fillStyle = '#0f172a'
  s.font = 'bold 24px sans-serif'
  s.fillText('Материалы проекта', margin, sy)
  sy += 34
  s.font = '19px sans-serif'
  for (const mat of doc.materials) {
    if (sy > 1500)
      break
    s.fillStyle = '#e2e8f0'
    s.fillRect(margin, sy - 18, 26, 26)
    s.fillStyle = mat.color || '#e2e8f0'
    s.fillRect(margin + 2, sy - 16, 22, 22)
    s.fillStyle = '#0f172a'
    s.fillText(mat.name, margin + 44, sy)
    s.fillStyle = '#64748b'
    s.fillText(mat.type.toUpperCase(), 1240 - margin - 160, sy)
    sy += 34
  }
  await addCanvasPageToPdf(pdf, spec)

  // === Страница 4: смета ===
  if (doc.hasQuote && doc.sections.length > 0) {
    pdf.addPage()
    const est = createCanvasPage()
    const e = est.ctx
    let ey = drawPageHeader(e, 'Ориентировочная смета', `${doc.projectName} · ${doc.date}`)
    for (const section of doc.sections) {
      if (ey > 1480)
        break
      e.fillStyle = '#0f172a'
      e.font = 'bold 22px sans-serif'
      e.fillText(section.title, margin, ey)
      ey += 28
      e.font = '18px sans-serif'
      for (const row of section.rows) {
        if (ey > 1620)
          break
        e.fillStyle = '#0f172a'
        const label = row.label.length > 44 ? `${row.label.slice(0, 43)}…` : row.label
        e.fillText(label, margin, ey)
        e.fillStyle = '#64748b'
        e.fillText(`${row.quantity} ${row.unit}`, margin + 700, ey)
        e.fillStyle = '#0f172a'
        const total = formatPrice(row.total, doc.currency)
        e.fillText(total, 1240 - margin - e.measureText(total).width, ey)
        ey += 28
      }
      ey += 18
    }
    ey = Math.min(ey, 1600)
    e.strokeStyle = '#0f172a'
    e.lineWidth = 2
    e.beginPath()
    e.moveTo(margin, ey)
    e.lineTo(1240 - margin, ey)
    e.stroke()
    ey += 40
    e.fillStyle = '#0f172a'
    e.font = 'bold 24px sans-serif'
    e.fillText('Итого:', margin, ey)
    const totalText = formatPrice(doc.selectedTotal, doc.currency)
    e.fillText(totalText, 1240 - margin - e.measureText(totalText).width, ey)
    await addCanvasPageToPdf(pdf, est)
  }

  pdf.save(safeFileName(doc.projectName, 'presentation', 'pdf'))
}
