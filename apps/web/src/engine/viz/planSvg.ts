/**
 * План помещения сверху (SVG, чистые функции без DOM): контур комнаты,
 * проёмы окон/дверей, мебель с номерами и размерные линии габаритов.
 * Используется в «Презентации проекта» (PDF) и может встраиваться в UI.
 */
import type { Module } from '@/engine/model/project'
import type { RoomConfig } from '@/engine/room/room'
import { edgeSegment } from '@/engine/room/room'

export interface PlanSvgOptions {
  /** пикселей на миллиметр, по умолчанию 0.06 */
  scale?: number
  /** подписи модулей, по умолчанию true */
  labels?: boolean
}

const PAD = 46
const TITLE_H = 22

function fmt(n: number): string {
  return String(Math.round(n * 10) / 10)
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Прямоугольные габариты модуля по осям X/Z с учётом поворота на 90°/270°. */
export function moduleFootprint(
  mod: Pick<Module, 'position' | 'dimensions' | 'rotation'>,
): { x: number, z: number, width: number, depth: number } {
  const rotY = ((mod.rotation?.y ?? 0) % 360 + 360) % 360
  const rot90 = Math.abs(rotY - 90) < 1 || Math.abs(rotY - 270) < 1
  return {
    x: mod.position.x,
    z: mod.position.z,
    width: rot90 ? mod.dimensions.depth : mod.dimensions.width,
    depth: rot90 ? mod.dimensions.width : mod.dimensions.depth,
  }
}

function dimensionLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  label: string,
  vertical: boolean,
): string {
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const tick = 4
  const text = vertical
    ? `<text x="${fmt(mx - 6)}" y="${fmt(my)}" font-size="11" text-anchor="middle" fill="#334155" transform="rotate(-90 ${fmt(mx - 6)} ${fmt(my)})">${escapeXml(label)}</text>`
    : `<text x="${fmt(mx)}" y="${fmt(my - 5)}" font-size="11" text-anchor="middle" fill="#334155">${escapeXml(label)}</text>`
  return `<g stroke="#64748b" stroke-width="1">`
    + `<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}"/>`
    + `<line x1="${fmt(x1 - tick)}" y1="${fmt(y1 - tick)}" x2="${fmt(x1 + tick)}" y2="${fmt(y1 + tick)}"/>`
    + `<line x1="${fmt(x2 - tick)}" y1="${fmt(y2 - tick)}" x2="${fmt(x2 + tick)}" y2="${fmt(y2 + tick)}"/>`
    + `</g>${text}`
}

/** SVG плана комнаты с расставленной мебелью и габаритными размерами. */
export function planSvg(
  room: RoomConfig,
  modules: Pick<Module, 'number' | 'name' | 'position' | 'dimensions' | 'rotation' | 'type'>[],
  opts: PlanSvgOptions = {},
): string {
  const scale = opts.scale ?? 0.06
  const labels = opts.labels !== false
  const W = room.width
  const D = room.depth
  const roomW = W * scale
  const roomD = D * scale
  const width = roomW + PAD * 2
  const height = roomD + PAD * 2 + TITLE_H
  const originX = PAD + roomW / 2
  const originY = PAD + TITLE_H + roomD / 2
  const tx = (xMm: number) => originX + xMm * scale
  const ty = (zMm: number) => originY + zMm * scale

  // Стены и фон пола
  const outline = room.outline && room.outline.length >= 3 ? room.outline : null
  const roomRect = outline
    ? `<polygon points="${outline.map(p => `${fmt(tx(p.x))},${fmt(ty(p.z))}`).join(' ')}" fill="#f8fafc" stroke="#0f172a" stroke-width="3"/>`
    : `<rect x="${fmt(PAD)}" y="${fmt(PAD + TITLE_H)}" width="${fmt(roomW)}" height="${fmt(roomD)}" fill="#f8fafc" stroke="#0f172a" stroke-width="3"/>`

  // Проёмы: окна — голубые полосы на стене, двери — разрыв/дуга
  const openings = [
    ...room.windows.map(w => ({ ...w, kind: 'window' as const })),
    ...room.doors.map(d => ({ ...d, kind: 'door' as const })),
  ].map((o) => {
    const color = o.kind === 'window' ? '#38bdf8' : '#f59e0b'
    if (outline) {
      const seg = edgeSegment(outline, o.edge ?? 0)
      if (!seg)
        return ''
      const edgeLen = Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1)
      if (edgeLen < 1)
        return ''
      const ux = (seg.x2 - seg.x1) / edgeLen
      const uz = (seg.z2 - seg.z1) / edgeLen
      const a = Math.min(o.offset, edgeLen)
      const b = Math.min(o.offset + o.width, edgeLen)
      return `<line x1="${fmt(tx(seg.x1 + ux * a))}" y1="${fmt(ty(seg.z1 + uz * a))}" x2="${fmt(tx(seg.x1 + ux * b))}" y2="${fmt(ty(seg.z1 + uz * b))}" stroke="${color}" stroke-width="5"/>`
    }
    const start = o.offset * scale
    const len = o.width * scale
    const sill = o.sill * scale
    if (o.wall === 'back') {
      const x = PAD + start
      const y = PAD + TITLE_H
      return o.kind === 'window'
        ? `<line x1="${fmt(x)}" y1="${fmt(y)}" x2="${fmt(x + len)}" y2="${fmt(y)}" stroke="#38bdf8" stroke-width="5"/>`
        : `<line x1="${fmt(x)}" y1="${fmt(y)}" x2="${fmt(x + len)}" y2="${fmt(y)}" stroke="#f59e0b" stroke-width="5"/>`
    }
    if (o.wall === 'front') {
      const x = PAD + start
      const y = PAD + TITLE_H + roomD
      return o.kind === 'window'
        ? `<line x1="${fmt(x)}" y1="${fmt(y)}" x2="${fmt(x + len)}" y2="${fmt(y)}" stroke="#38bdf8" stroke-width="5"/>`
        : `<line x1="${fmt(x)}" y1="${fmt(y)}" x2="${fmt(x + len)}" y2="${fmt(y)}" stroke="#f59e0b" stroke-width="5"/>`
    }
    const y = PAD + TITLE_H + (o.kind === 'door' ? 0 : 0) + start
    void sill
    const x = o.wall === 'left' ? PAD : PAD + roomW
    return o.kind === 'window'
      ? `<line x1="${fmt(x)}" y1="${fmt(y)}" x2="${fmt(x)}" y2="${fmt(y + len)}" stroke="#38bdf8" stroke-width="5"/>`
      : `<line x1="${fmt(x)}" y1="${fmt(y)}" x2="${fmt(x)}" y2="${fmt(y + len)}" stroke="#f59e0b" stroke-width="5"/>`
  }).join('')

  // Мебель
  const furniture = modules.map((mod) => {
    const fp = moduleFootprint(mod)
    const x = tx(fp.x - fp.width / 2)
    const y = ty(fp.z - fp.depth / 2)
    const w = fp.width * scale
    const h = fp.depth * scale
    const fill = mod.type === 'appliance' ? '#e2e8f0' : '#dbeafe'
    const stroke = mod.type === 'appliance' ? '#64748b' : '#2563eb'
    const label = labels
      ? `<text x="${fmt(x + w / 2)}" y="${fmt(y + h / 2)}" font-size="9" text-anchor="middle" dominant-baseline="middle" fill="#1e293b">М${mod.number}${w > 34 ? ` ${escapeXml(mod.name)}` : ''}</text>`
      : ''
    return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(Math.max(w, 2))}" height="${fmt(Math.max(h, 2))}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>${label}`
  }).join('')

  // Размерные линии габаритов комнаты
  const dimY = PAD + TITLE_H + roomD + 22
  const dimX = PAD + roomW + 22
  const dims = dimensionLine(PAD, dimY, PAD + roomW, dimY, `${Math.round(W)} мм`, false)
    + dimensionLine(dimX, PAD + TITLE_H, dimX, PAD + TITLE_H + roomD, `${Math.round(D)} мм`, true)

  const title = `<text x="${fmt(PAD)}" y="15" font-size="12" font-weight="600" fill="#0f172a">План помещения · ${Math.round(W)}×${Math.round(D)}×${Math.round(room.height)} мм · мебели: ${modules.length}</text>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${fmt(width)} ${fmt(height)}" width="${fmt(width)}" height="${fmt(height)}" role="img">${title}${roomRect}${openings}${furniture}${dims}</svg>`
}
