import type { Module } from '@/engine/model/project'
import { paramNum } from '@/utils/params'
import { moduleFastenerPlan } from './structural'

/**
 * Разнесённые изометрические схемы сборки модуля (как в инструкциях IKEA):
 * панели — каркасные короба в аксонометрии, вынесенные по осям разъёмки;
 * подписи с выносными линиями и значки крепежа в узлах соединения.
 * Считает сам из габаритов модуля (generateCabinetParts позиционных данных не даёт).
 */

export interface AssemblySvgOptions {
  /** Вынос панелей по осям, мм (по умолчанию 140). */
  explode?: number
  /** Поле вокруг схемы в px. */
  margin?: number
}

interface Box3 { x0: number, y0: number, z0: number, x1: number, y1: number, z1: number }

/** Изометрия: +x — вправо-вниз, +y — влево-вниз (к зрителю), +z — вверх. */
const C = Math.cos(Math.PI / 6)
const S = Math.sin(Math.PI / 6)

function px(x: number, y: number): number {
  return (x - y) * C
}
function py(x: number, y: number, z: number): number {
  return (x + y) * S - z
}

interface Panel {
  box: Box3
  name: string
}

/** Панели модуля 'custom': PanelDef (y=высота, z=глубина) → короба схемы. */
function customPanels(mod: Module, explode: number): Panel[] {
  const defs = mod.panels ?? []
  if (!defs.length)
    return []
  // Центр габаритного короба — от него панели расходятся при разнесении.
  let cx = 0
  let cy = 0
  let cz = 0
  for (const p of defs) {
    cx += p.x + p.sx / 2
    cy += p.y + p.sy / 2
    cz += p.z + p.sz / 2
  }
  cx /= defs.length
  cy /= defs.length
  cz /= defs.length

  return defs.map((p) => {
    // Мировые оси схемы: X=ширина, Y=глубина (p.z), Z=высота (p.y).
    const wx0 = p.x
    const wy0 = p.z
    const wz0 = p.y
    const wx1 = p.x + p.sx
    const wy1 = p.z + p.sz
    const wz1 = p.y + p.sy
    // Направление выноса — от центра короба к центру панели.
    let dx = (wx0 + wx1) / 2 - cx
    let dy = (wy0 + wy1) / 2 - cy
    let dz = (wz0 + wz1) / 2 - cz
    const len = Math.hypot(dx, dy, dz) || 1
    dx = (dx / len) * explode
    dy = (dy / len) * explode
    dz = (dz / len) * explode
    return {
      name: p.name || 'Панель',
      box: { x0: wx0 + dx, y0: wy0 + dy, z0: wz0 + dz, x1: wx1 + dx, y1: wy1 + dy, z1: wz1 + dz },
    }
  })
}

/** Панели корпуса в разнесённом состоянии. */
function explodedPanels(mod: Module, explode: number): Panel[] {
  const t = paramNum(mod.parameters.thickness, 16)
  const backT = paramNum(mod.parameters.backThickness, 3)
  const W = mod.dimensions.width
  const H = mod.dimensions.height
  const D = mod.dimensions.depth
  const E = explode

  /** Короб со смещением на dir. */
  const at = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, dx: number, dy: number, dz: number, name: string): Panel => ({
    name,
    box: { x0: x0 + dx, y0: y0 + dy, z0: z0 + dz, x1: x1 + dx, y1: y1 + dy, z1: z1 + dz },
  })

  const panels: Panel[] = [
    at(0, 0, 0, t, D, H, -E, 0, 0, 'Боковина'),
    at(W - t, 0, 0, W, D, H, E, 0, 0, 'Боковина'),
    at(t, 0, 0, W - t, D - backT, t, 0, 0, -E, 'Дно'),
    at(t, 0, H - t, W - t, D - backT, H, 0, 0, E, 'Крышка'),
    at(t, 0, t, W - t, backT, H - t, 0, -E, 0, 'Задняя стенка'),
  ]

  const shelves = Math.max(0, paramNum(mod.parameters.shelfCount, 0))
  for (let i = 0; i < shelves; i++) {
    // Полки вынимаются вперёд через фасадный проём, с шагом по высоте.
    const z = t + ((H - 2 * t) * (i + 1)) / (shelves + 1)
    panels.push(at(t, 0, z, W - t, D - backT, z + t, 0, E * (1 + i * 0.35), 0, `Полка ${i + 1}`))
  }

  return panels
}

/** Три видимые грани короба (x=max, y=max, z=max) как полигоны в px. */
function visibleFaces(b: Box3): Array<Array<[number, number]>> {
  const f = (pts: Array<[number, number, number]>): Array<[number, number]> =>
    pts.map(([x, y, z]) => [px(x, y), py(x, y, z)])
  return [
    // Грань x=x1 (правая видимая).
    f([[b.x1, b.y0, b.z0], [b.x1, b.y1, b.z0], [b.x1, b.y1, b.z1], [b.x1, b.y0, b.z1]]),
    // Грань y=y1 (передняя видимая).
    f([[b.x0, b.y1, b.z0], [b.x1, b.y1, b.z0], [b.x1, b.y1, b.z1], [b.x0, b.y1, b.z1]]),
    // Грань z=z1 (верхняя видимая).
    f([[b.x0, b.y0, b.z1], [b.x1, b.y0, b.z1], [b.x1, b.y1, b.z1], [b.x0, b.y1, b.z1]]),
  ]
}

function polyPoints(poly: Array<[number, number]>): string {
  return poly.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
}

/** Значок самореза-конфирмата: окружность со шлицем. */
function screwGlyph(cx: number, cy: number): string {
  return `<g stroke="#334155" fill="none"><circle cx="${cx}" cy="${cy}" r="5"/><path d="M${cx - 3},${cy} h6 M${cx},${cy - 3} v6"/></g>`
}

export function assemblySvg(mod: Module, opts: AssemblySvgOptions = {}): string {
  const E = opts.explode ?? 140
  const margin = opts.margin ?? 90
  // Свой модуль рисуем строго по фактическим панелям конструктора: без них схема пуста.
  const panels = mod.type === 'custom' ? customPanels(mod, E) : explodedPanels(mod, E)
  if (!panels.length)
    return '<svg xmlns="http://www.w3.org/2000/svg" role="img"></svg>'

  const plan = moduleFastenerPlan(mod)

  // Границы по всем вершинам разнесённых панелей.
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of panels) {
    for (const face of visibleFaces(p.box)) {
      for (const [x, y] of face) {
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)
      }
    }
  }
  const vbW = maxX - minX + margin * 2
  const vbH = maxY - minY + margin * 2

  // Порядок отрисовки: дальние панели (меньше x+y+z центра) раньше.
  const sorted = [...panels].sort((a, b) => {
    const da = a.box.x0 + a.box.y0 + a.box.z0
    const db = b.box.x0 + b.box.y0 + b.box.z0
    return da - db
  })

  const body: string[] = []

  // Панели.
  for (const p of sorted) {
    for (const face of visibleFaces(p.box)) {
      body.push(`<polygon points="${polyPoints(face)}" fill="#ffffff" stroke="#1e293b" stroke-width="1.5"/>`)
    }
  }

  // Значки крепежа в узлах соединения (в зазоре разнесения).
  const t = paramNum(mod.parameters.thickness, 16)
  const W = mod.dimensions.width
  const H = mod.dimensions.height
  const D = mod.dimensions.depth
  if (plan.confirmats > 0) {
    // Четыре угловых соединения боковина↔крышка/дно: значок в середине зазора.
    const joints: Array<[number, number, number]> = [
      [-E / 2 + t / 2, D * 0.75, H - t / 2], // левый верх
      [W + E / 2 - t / 2, D * 0.75, H - t / 2], // правый верх
      [-E / 2 + t / 2, D * 0.75, t / 2], // левый низ
      [W + E / 2 - t / 2, D * 0.75, t / 2], // правый низ
    ]
    for (const [jx, jy, jz] of joints) {
      body.push(screwGlyph(px(jx, jy), py(jx, jy, jz)))
    }
  }

  // Подписи с выносными линиями: текст слева от панели к её левому нижнему углу.
  for (const p of panels) {
    const count = panels.filter(q => q.name === p.name).length
    const text = count > 1 ? `${p.name} ×${count}` : p.name
    const b = p.box
    const anchorX = px(b.x0, b.y1) - 8 // левый нижний угол грани y=y1
    const anchorY = py(b.x0, b.y1, b.z0)
    const lx = anchorX - 46
    const ly = anchorY + 4
    body.push(`<line x1="${(lx + 4).toFixed(1)}" y1="${(ly - 4).toFixed(1)}" x2="${anchorX.toFixed(1)}" y2="${anchorY.toFixed(1)}" stroke="#64748b" stroke-width="1"/>`)
    body.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="13" fill="#0f172a" text-anchor="end">${escapeXml(text)}</text>`)
  }

  // Пунктирная подпись общего количества конфирматов.
  if (plan.confirmats > 0) {
    body.push(`<text x="${(minX + margin).toFixed(1)}" y="${(maxY + margin - 8).toFixed(1)}" font-size="12" fill="#334155">Конфирмат 7×50 — ${plan.confirmats} шт.</text>`)
    if (plan.eccentrics > 0) {
      body.push(`<text x="${(minX + margin).toFixed(1)}" y="${(maxY + margin + 8).toFixed(1)}" font-size="12" fill="#334155">Экцентрик 15 мм — ${plan.eccentrics} шт.</text>`)
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(minX - margin).toFixed(1)} ${(minY - margin).toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}" width="${Math.round(vbW)}" height="${Math.round(vbH)}" role="img" aria-label="Схема сборки: ${escapeXml(mod.name)}"><rect x="${(minX - margin).toFixed(1)}" y="${(minY - margin).toFixed(1)}" width="${vbW.toFixed(1)}" height="${vbH.toFixed(1)}" fill="#ffffff"/><g>${body.join('')}</g></svg>`
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
