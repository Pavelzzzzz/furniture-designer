/**
 * G-code для ЧПУ: контуры деталей + отверстия присадки, постпроцессоры
 * GRBL / Mach3 / LinuxCNC и обратная симуляция траектории (без станка).
 * Чистые функции — тестируются в node-окружении.
 */
import type { BoredPart } from '@/engine/boring'
import type { Part } from '@/engine/model/project'

export type GcodePost = 'grbl' | 'mach3' | 'linuxcnc'

export const GCODE_POSTS: Array<{ id: GcodePost, label: string, note: string }> = [
  { id: 'grbl', label: 'GRBL', note: 'Хобби-фрезы, лазеры, 3-осевые столы с GRBL' },
  { id: 'mach3', label: 'Mach3', note: 'Распространённый контроллер фрезерных станков' },
  { id: 'linuxcnc', label: 'LinuxCNC', note: 'EMC2/LinuxCNC, промышленные станки' },
]

export interface GcodeOptions {
  post?: GcodePost
  /** Подача при резании, мм/мин. */
  feedRate?: number
  /** Заглубление, мм/мин. */
  plungeRate?: number
  /** Обороты шпинделя, об/мин. */
  spindleSpeed?: number
  /** Безопасная высота, мм. */
  safeZ?: number
  /** Глубина прорезания: толщина детали + 0.5 мм (если не задана). */
  cutDepth?: number
  /** Закладывать отверстия присадки. */
  includeHoles?: boolean
  /** Зазор между деталями в общем поле, мм. */
  gap?: number
}

export interface ResolvedGcodeOptions {
  post: GcodePost
  feedRate: number
  plungeRate: number
  spindleSpeed: number
  safeZ: number
  includeHoles: boolean
  gap: number
}

export function resolveGcodeOptions(opts: GcodeOptions = {}): ResolvedGcodeOptions {
  return {
    post: opts.post ?? 'grbl',
    feedRate: opts.feedRate ?? 3200,
    plungeRate: opts.plungeRate ?? 900,
    spindleSpeed: opts.spindleSpeed ?? 18000,
    safeZ: opts.safeZ ?? 5,
    includeHoles: opts.includeHoles ?? true,
    gap: opts.gap ?? 10,
  }
}

function fmt(n: number): string {
  return (Math.round(n * 1000) / 1000).toString()
}

function wrapNumber(n: number): string {
  // Некоторые контроллеры не любят «-0».
  return Object.is(n, -0) ? '0' : fmt(n)
}

/** Заголовок/футер по постпроцессору. */
function programHeader(post: GcodePost, spindle: number, safeZ: number): string[] {
  const lines: string[] = []
  if (post === 'mach3')
    lines.push('%')
  lines.push('G21 ; мм', 'G90 ; абсолютные координаты', 'G17 ; плоскость XY')
  if (post === 'grbl')
    lines.push('G94 ; подача мм/мин')
  lines.push('M5', `G0 Z${wrapNumber(safeZ)}`, `M3 S${Math.round(spindle)}`, 'M8 ; включить охлаждение/аспирацию')
  return lines
}

function programFooter(post: GcodePost, safeZ: number): string[] {
  const lines = [
    `G0 Z${wrapNumber(safeZ)}`,
    'M5',
    'M9',
  ]
  lines.push(post === 'linuxcnc' ? 'M2' : 'M30')
  if (post === 'mach3')
    lines.push('%')
  return lines
}

/**
 * G-code проекта: каждая деталь (с учётом quantity) — отдельный замкнутый
 * контур с заходами/отходами через безопасную высоту, при необходимости —
 * сквозные отверстия присадки. Начало координат каждой детали — левый нижний
 * угол; деталь i+1 сдвинута вправо на ширину + зазор.
 */
export function generateGcode(
  parts: Part[],
  holes: BoredPart[] = [],
  opts: GcodeOptions = {},
): string {
  const o = resolveGcodeOptions(opts)
  const lines: string[] = []
  lines.push(...programHeader(o.post, o.spindleSpeed, o.safeZ))

  const holesByName = new Map<string, BoredPart>()
  for (const hp of holes) {
    holesByName.set(hp.name, hp)
    for (const n of hp.numbers)
      holesByName.set(`#${n}`, hp)
  }

  let offsetX = 0
  let totalContours = 0
  let totalHoles = 0

  for (const part of parts) {
    const quantity = Math.max(1, Math.round(part.quantity))
    const boredPart = holesByName.get(part.name) ?? holesByName.get(`#${part.number}`)
    const partHoles = o.includeHoles && boredPart ? boredPart.holes : []
    for (let copy = 0; copy < quantity; copy++) {
      const ox = offsetX
      const x0 = ox
      const y0 = 0
      const x1 = ox + part.width
      const y1 = part.height
      lines.push(
        `; part ${part.number} copy ${copy + 1}/${quantity} ${part.width}x${part.height}x${part.depth}`,
      )
      lines.push(`G0 Z${wrapNumber(o.safeZ)}`)
      // Подход к левому нижнему углу контура.
      lines.push(`G0 X${wrapNumber(x0)} Y${wrapNumber(y0)}`)
      lines.push(`G1 Z${wrapNumber(-(part.depth + 0.5))} F${Math.round(o.plungeRate)}`)
      lines.push(`G1 X${wrapNumber(x1)} Y${wrapNumber(y0)} F${Math.round(o.feedRate)}`)
      lines.push(`G1 X${wrapNumber(x1)} Y${wrapNumber(y1)}`)
      lines.push(`G1 X${wrapNumber(x0)} Y${wrapNumber(y1)}`)
      lines.push(`G1 X${wrapNumber(x0)} Y${wrapNumber(y0)}`)
      lines.push(`G0 Z${wrapNumber(o.safeZ)}`)
      totalContours += 1

      // Отверстия присадки: координата Y у присадки от верхней кромки,
      // у станка — от нижней, поэтому yflip = height - hole.y.
      for (const hole of partHoles) {
        const hx = ox + hole.x
        const hy = part.height - hole.y
        const drillDepth = -(part.depth + 0.5)
        lines.push(
          `G0 X${wrapNumber(hx)} Y${wrapNumber(hy)}`,
          `G1 Z${wrapNumber(drillDepth)} F${Math.round(o.plungeRate)}`,
          `G0 Z${wrapNumber(o.safeZ)}`,
        )
        totalHoles += 1
      }

      offsetX += part.width + o.gap
    }
  }

  lines.push(`; parts=${parts.length} contours=${totalContours} holes=${totalHoles}`)
  lines.push(...programFooter(o.post, o.safeZ))
  return `${lines.join('\n')}\n`
}

/** Имя файла G-code для детали/проекта. */
export function gcodeFilename(projectName: string): string {
  const slug = projectName
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return `${slug || 'project'}.nc`
}

export interface GcodeSegment {
  from: { x: number, y: number, z: number }
  to: { x: number, y: number, z: number }
  /** Быстрое перемещение G0 (без резания). */
  rapid: boolean
  /** Подача F, мм/мин (для оценки времени). */
  feed: number
}

export interface GcodeSimulation {
  segments: GcodeSegment[]
  rapidMoves: number
  cutMoves: number
  /** Оценка времени выполнения, сек. */
  durationSec: number
  /** Границы траектории, мм. */
  bounds: { minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number }
}

const RAPID_SPEED_MM_PER_MIN = 6000

/**
 * Разобрать G-code и построить траекторию для симуляции/предпросмотра.
 * Понимает G0/G1 с X/Y/Z и модальную подачу F, игнорирует комментарии.
 */
export function simulateGcode(gcode: string): GcodeSimulation {
  const segments: GcodeSegment[] = []
  let x = 0
  let y = 0
  let z = 0
  let feed = 1000
  let rapid = false
  let rapidMoves = 0
  let cutMoves = 0
  let durationMin = 0
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity

  const track = (v: number, axis: 'x' | 'y' | 'z') => {
    if (axis === 'x') {
      minX = Math.min(minX, v)
      maxX = Math.max(maxX, v)
    } else if (axis === 'y') {
      minY = Math.min(minY, v)
      maxY = Math.max(maxY, v)
    } else {
      minZ = Math.min(minZ, v)
      maxZ = Math.max(maxZ, v)
    }
  }
  track(0, 'x')
  track(0, 'y')
  track(0, 'z')

  for (const rawLine of gcode.split(/\r?\n/)) {
    const line = rawLine.replace(/;.*$/, '').replace(/\(.*?\)/g, '').trim()
    if (!line)
      continue
    const words = line.split(/\s+/)
    let hasMove = false
    for (const word of words) {
      const code = word[0]!.toUpperCase()
      const value = Number(word.slice(1))
      if (!Number.isFinite(value))
        continue
      if (code === 'G') {
        if (value === 0) {
          rapid = true
          hasMove = true
        } else if (value === 1) {
          rapid = false
          hasMove = true
        }
      } else if (code === 'F') {
        feed = value > 0 ? value : feed
      } else if (code === 'X') {
        track(value, 'x')
      } else if (code === 'Y') {
        track(value, 'y')
      } else if (code === 'Z') {
        track(value, 'z')
      }
    }
    if (!hasMove)
      continue
    const nx = readCoord(words, 'X', x)
    const ny = readCoord(words, 'Y', y)
    const nz = readCoord(words, 'Z', z)
    const from = { x, y, z }
    const to = { x: nx, y: ny, z: nz }
    const distance = Math.hypot(nx - x, ny - y, nz - z)
    if (distance > 1e-9) {
      const speed = rapid ? RAPID_SPEED_MM_PER_MIN : feed
      durationMin += distance / Math.max(speed, 1)
      segments.push({ from, to, rapid, feed: speed })
      if (rapid)
        rapidMoves += 1
      else
        cutMoves += 1
    }
    x = nx
    y = ny
    z = nz
  }

  return {
    segments,
    rapidMoves,
    cutMoves,
    durationSec: Math.round(durationMin * 60),
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
      minZ: Number.isFinite(minZ) ? minZ : 0,
      maxZ: Number.isFinite(maxZ) ? maxZ : 0,
    },
  }
}

function readCoord(words: string[], axis: string, fallback: number): number {
  for (const w of words) {
    if (w[0]?.toUpperCase() === axis) {
      const v = Number(w.slice(1))
      if (Number.isFinite(v))
        return v
    }
  }
  return fallback
}
