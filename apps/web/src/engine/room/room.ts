/**
 * Помещение (комната): стены, пол, потолок, окна/двери, светильники
 * и сценарий освещения. Координаты — мм, как у модулей:
 * X — вправо, Z — вглубь «к зрителю», Y — вверх от пола.
 * Комната центрирована в начале координат: X ∈ [-width/2, width/2],
 * Z ∈ [-depth/2, depth/2], Y ∈ [0, height].
 */
import type { Module } from '@/engine/model/project'

export type WallSide = 'back' | 'front' | 'left' | 'right'

export type FloorStyle = 'parquet' | 'tile' | 'concrete'

export type LightingMode = 'day' | 'evening'

/** Вершина произвольного контура планировки (пол), мм в плане X/Z. */
export interface PlanPoint {
  x: number
  z: number
}

/** Оконный или дверной проём на стене. */
export interface RoomOpening {
  id: string
  wall: WallSide
  /** Смещение от минимальной координаты стены (X для back/front, Z для left/right), мм. */
  offset: number
  width: number
  height: number
  /** Высота подоконника от пола (для двери = 0), мм. */
  sill: number
  /**
   * Индекс ребра контура планировки (0..n-1, ребро i соединяет точки i и i+1).
   * Заполнен только для комнат с произвольным контуром (room.outline);
   * offset отсчитывается от начала ребра вдоль его направления.
   */
  edge?: number
}

export type RoomLightKind = 'ceiling' | 'spot' | 'led'

/** Источник света в комнате. */
export interface RoomLight {
  id: string
  kind: RoomLightKind
  /** Координаты центра светильника, мм. Для led Y задаёт высоту ленты. */
  x: number
  y: number
  z: number
  /** Относительная яркость (0.2–3). */
  intensity: number
}

export interface RoomConfig {
  enabled: boolean
  width: number
  depth: number
  height: number
  /** Цвет стен (#rrggbb). */
  wallColor: string
  /** Базовый цвет пола (#rrggbb). */
  floorColor: string
  floorStyle: FloorStyle
  lighting: LightingMode
  showCeiling: boolean
  /**
   * Произвольный контур планировки (замкнутый полигон в плане X/Z, мм).
   * `null` — прямоугольная комната (width/depth задают стены).
   * Координаты нормализованы: контур центрирован по своему ограничивающему
   * прямоугольнику в начале координат; width/depth равны его габаритам.
   */
  outline: PlanPoint[] | null
  windows: RoomOpening[]
  doors: RoomOpening[]
  lights: RoomLight[]
}

export const WALL_SIDES: readonly WallSide[] = ['back', 'front', 'left', 'right']

export const WALL_LABELS: Record<WallSide, string> = {
  back: 'Задняя',
  front: 'Передняя',
  left: 'Левая',
  right: 'Правая',
}

export const FLOOR_STYLE_LABELS: Record<FloorStyle, string> = {
  parquet: 'Паркет',
  tile: 'Плитка',
  concrete: 'Бетон',
}

export const LIGHT_KIND_LABELS: Record<RoomLightKind, string> = {
  ceiling: 'Потолочный',
  spot: 'Точечный',
  led: 'LED-подсветка',
}

export const ROOM_LIMITS = {
  minWidth: 1500,
  maxWidth: 20000,
  minDepth: 1500,
  maxDepth: 20000,
  minHeight: 2200,
  maxHeight: 6000,
} as const

/** Максимум вершин произвольного контура планировки. */
export const MAX_OUTLINE_POINTS = 48

/** Предельный модуль координаты контура: половина maxWidth/maxDepth. */
export const OUTLINE_COORD_LIMIT = ROOM_LIMITS.maxWidth / 2

export const DEFAULT_WALL_COLOR = '#F1EDE4'
export const DEFAULT_FLOOR_COLOR = '#B08968'

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function color(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : fallback
}

function point(value: unknown): PlanPoint | null {
  if (!value || typeof value !== 'object')
    return null
  const r = value as Record<string, unknown>
  const x = num(r.x, Number.NaN)
  const z = num(r.z, Number.NaN)
  if (!Number.isFinite(x) || !Number.isFinite(z))
    return null
  return {
    x: clamp(Math.round(x), -OUTLINE_COORD_LIMIT, OUTLINE_COORD_LIMIT),
    z: clamp(Math.round(z), -OUTLINE_COORD_LIMIT, OUTLINE_COORD_LIMIT),
  }
}

/**
 * Нормализация произвольного контура планировки:
 * валидирует вершины, центрирует контур по ограничивающему прямоугольнику
 * в начале координат (как прямоугольная комната). Возвращает null, если
 * контур отсутствует или содержит менее 3 корректных вершин.
 */
export function sanitizeOutline(raw: unknown): PlanPoint[] | null {
  if (!Array.isArray(raw))
    return null
  const points = raw
    .map(point)
    .filter((p): p is PlanPoint => p !== null)
    .slice(0, MAX_OUTLINE_POINTS)
  if (points.length < 3)
    return null
  const bounds = outlineBounds(points)
  if (!bounds)
    return null
  const cx = (bounds.minX + bounds.maxX) / 2
  const cz = (bounds.minZ + bounds.maxZ) / 2
  return points.map(p => ({ x: p.x - cx, z: p.z - cz }))
}

/** Ограничивающий прямоугольник контура в плане (мм); null для пустого контура. */
export function outlineBounds(
  outline: readonly PlanPoint[] | null,
): { minX: number, maxX: number, minZ: number, maxZ: number } | null {
  if (!outline || outline.length === 0)
    return null
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of outline) {
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
    minZ = Math.min(minZ, p.z)
    maxZ = Math.max(maxZ, p.z)
  }
  return { minX, maxX, minZ, maxZ }
}

/** Габариты (ширина×глубина) ограничивающего прямоугольника контура, мм. */
export function outlineSize(
  outline: readonly PlanPoint[] | null,
): { width: number, depth: number } | null {
  const b = outlineBounds(outline)
  if (!b)
    return null
  return { width: b.maxX - b.minX, depth: b.maxZ - b.minZ }
}

/** Число рёбер контура (ребро i соединяет вершины i и i+1 по модулю n). */
export function edgeCount(outline: readonly PlanPoint[] | null): number {
  return outline ? outline.length : 0
}

/** Конец i-го ребра контура: от вершины i к вершине i+1 (замкнутый контур). */
export function edgeSegment(
  outline: readonly PlanPoint[] | null,
  edge: number,
): { x1: number, z1: number, x2: number, z2: number } | null {
  if (!outline || outline.length < 3)
    return null
  const n = outline.length
  const a = outline[((edge % n) + n) % n]!
  const b = outline[(((edge + 1) % n) + n) % n]!
  return { x1: a.x, z1: a.z, x2: b.x, z2: b.z }
}

/** Длина i-го ребра контура, мм. */
export function edgeLength(outline: readonly PlanPoint[] | null, edge: number): number {
  const s = edgeSegment(outline, edge)
  if (!s)
    return 0
  return Math.hypot(s.x2 - s.x1, s.z2 - s.z1)
}

/** Идентификаторы встроенных шаблонов планировки. */
export type OutlinePreset = 'rectangle' | 'lShape' | 'tShape' | 'uShape'

export const OUTLINE_PRESETS: readonly OutlinePreset[] = [
  'rectangle',
  'lShape',
  'tShape',
  'uShape',
]

/**
 * Построить контур по шаблону в габарите width×depth (мм).
 * Возвращается центрированный контур (anti-clockwise в плане X/Z).
 */
export function makeOutlinePreset(
  preset: OutlinePreset,
  width: number,
  depth: number,
): PlanPoint[] {
  const w = clamp(Math.round(width), ROOM_LIMITS.minWidth, ROOM_LIMITS.maxWidth)
  const d = clamp(Math.round(depth), ROOM_LIMITS.minDepth, ROOM_LIMITS.maxDepth)
  const hw = w / 2
  const hd = d / 2
  let points: PlanPoint[]
  switch (preset) {
    case 'lShape': {
      const cutW = Math.round(w * 0.45)
      const cutD = Math.round(d * 0.45)
      points = [
        { x: -hw, z: -hd },
        { x: hw, z: -hd },
        { x: hw, z: hd - cutD },
        { x: hw - cutW, z: hd - cutD },
        { x: hw - cutW, z: hd },
        { x: -hw, z: hd },
      ]
      break
    }
    case 'tShape': {
      const armW = Math.round(w * 0.35)
      const armD = Math.round(d * 0.45)
      points = [
        { x: -hw, z: -hd },
        { x: hw, z: -hd },
        { x: hw, z: -hd + armD },
        { x: armW / 2, z: -hd + armD },
        { x: armW / 2, z: hd },
        { x: -armW / 2, z: hd },
        { x: -armW / 2, z: -hd + armD },
        { x: -hw, z: -hd + armD },
      ]
      break
    }
    case 'uShape': {
      const notchW = Math.round(w * 0.42)
      const notchD = Math.round(d * 0.5)
      points = [
        { x: -hw, z: -hd },
        { x: hw, z: -hd },
        { x: hw, z: hd },
        { x: hw - notchW, z: hd },
        { x: hw - notchW, z: hd - notchD },
        { x: -hw + notchW, z: hd - notchD },
        { x: -hw + notchW, z: hd },
        { x: -hw, z: hd },
      ]
      break
    }
    default:
      return [
        { x: -hw, z: -hd },
        { x: hw, z: -hd },
        { x: hw, z: hd },
        { x: -hw, z: hd },
      ]
  }
  return sanitizeOutline(points) ?? []
}

/** Масштабировать контур под новые габариты ограничивающего прямоугольника. */
export function scaleOutline(
  outline: readonly PlanPoint[],
  targetWidth: number,
  targetDepth: number,
): PlanPoint[] {
  const size = outlineSize(outline)
  if (!size || size.width <= 0 || size.depth <= 0)
    return outline.map(p => ({ ...p }))
  const sx = clamp(targetWidth, ROOM_LIMITS.minWidth, ROOM_LIMITS.maxWidth) / size.width
  const sz = clamp(targetDepth, ROOM_LIMITS.minDepth, ROOM_LIMITS.maxDepth) / size.depth
  return sanitizeOutline(outline.map(p => ({
    x: Math.round(p.x * sx),
    z: Math.round(p.z * sz),
  }))) ?? outline.map(p => ({ ...p }))
}

/**
 * Разобрать импорт планировки из текста: CSV/TSV строк «x,z» или «x;z»
 * (координаты в мм) либо JSON-массив точек [{x,z}] / [[x,z]].
 * Возвращает нормализованный контур или null при некорректных данных.
 */
export function parseOutlineImport(text: string): PlanPoint[] | null {
  const raw = text.trim()
  if (!raw)
    return null
  if (raw.startsWith('[') || raw.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(raw)
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
          ? (parsed as Record<string, unknown>).outline
          : null
      if (!Array.isArray(arr))
        return null
      const points = arr.map((item) => {
        if (Array.isArray(item))
          return { x: num(item[0], Number.NaN), z: num(item[1], Number.NaN) }
        if (item && typeof item === 'object')
          return { x: num((item as Record<string, unknown>).x, Number.NaN), z: num((item as Record<string, unknown>).z, Number.NaN) }
        return null
      })
      return sanitizeOutline(points)
    } catch {
      return null
    }
  }
  const points: PlanPoint[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || /^(?:x|px|координата|point)/i.test(trimmed))
      continue
    const parts = trimmed.split(/[;,\s]+/).filter(Boolean)
    if (parts.length < 2)
      continue
    const x = Number(parts[0]!.replace(',', '.'))
    const z = Number(parts[1]!.replace(',', '.'))
    if (Number.isFinite(x) && Number.isFinite(z))
      points.push({ x, z })
  }
  return sanitizeOutline(points)
}

/** Привести проёмы к допустимым ребрам/стенам и длинам после смены контура. */
export function clampRoomOpenings(room: RoomConfig): RoomConfig {
  const clampOne = (o: RoomOpening): RoomOpening => {
    if (room.outline && room.outline.length >= 3) {
      const edge = clamp(Math.round(o.edge ?? 0), 0, room.outline.length - 1)
      const len = edgeLength(room.outline, edge)
      return {
        ...o,
        edge,
        offset: clamp(o.offset, 0, Math.max(0, len - o.width)),
      }
    }
    const { edge: _edge, ...rest } = o
    const len = wallLength(room, o.wall)
    return { ...rest, offset: clamp(o.offset, 0, Math.max(0, len - o.width)) }
  }
  return {
    ...room,
    windows: room.windows.map(clampOne),
    doors: room.doors.map(clampOne),
  }
}

export function defaultRoom(
  width = 5000,
  depth = 4000,
  height = 2700,
): RoomConfig {
  return {
    enabled: true,
    width: clamp(Math.round(width), ROOM_LIMITS.minWidth, ROOM_LIMITS.maxWidth),
    depth: clamp(Math.round(depth), ROOM_LIMITS.minDepth, ROOM_LIMITS.maxDepth),
    height: clamp(Math.round(height), ROOM_LIMITS.minHeight, ROOM_LIMITS.maxHeight),
    wallColor: DEFAULT_WALL_COLOR,
    floorColor: DEFAULT_FLOOR_COLOR,
    floorStyle: 'parquet',
    lighting: 'day',
    showCeiling: false,
    outline: null,
    windows: [
      {
        id: 'window-1',
        wall: 'back',
        offset: 1200,
        width: 1400,
        height: 1500,
        sill: 850,
      },
    ],
    doors: [],
    lights: [
      { id: 'light-1', kind: 'ceiling', x: 0, y: height, z: 0, intensity: 1 },
    ],
  }
}

function sanitizeOpening(
  raw: unknown,
  outline: readonly PlanPoint[] | null = null,
): RoomOpening | null {
  if (!raw || typeof raw !== 'object')
    return null
  const r = raw as Record<string, unknown>
  const wall = WALL_SIDES.includes(r.wall as WallSide)
    ? (r.wall as WallSide)
    : 'back'
  const opening: RoomOpening = {
    id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
    wall,
    offset: Math.max(0, num(r.offset, 0)),
    width: clamp(num(r.width, 1200), 200, 8000),
    height: clamp(num(r.height, 1500), 200, 6000),
    sill: Math.max(0, num(r.sill, 0)),
  }
  if (outline && outline.length >= 3) {
    const n = outline.length
    opening.edge = clamp(Math.round(num(r.edge, 0)), 0, n - 1)
    // Смещение проёма ограничиваем длиной его ребра.
    const len = edgeLength(outline, opening.edge)
    opening.offset = clamp(opening.offset, 0, Math.max(0, len - opening.width))
  }
  return opening
}

function sanitizeLight(raw: unknown, roomHeight: number): RoomLight | null {
  if (!raw || typeof raw !== 'object')
    return null
  const r = raw as Record<string, unknown>
  const kind: RoomLightKind
    = r.kind === 'spot' || r.kind === 'led' ? r.kind : 'ceiling'
  const defaultY = kind === 'led' ? 1400 : roomHeight
  return {
    id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
    kind,
    x: num(r.x, 0),
    y: clamp(num(r.y, defaultY), 0, roomHeight),
    z: num(r.z, 0),
    intensity: clamp(num(r.intensity, 1), 0.2, 3),
  }
}

/** Нормализация комнаты из сохранённого проекта (legacy → комната по умолчанию). */
export function sanitizeRoom(raw: unknown): RoomConfig {
  const fallback = defaultRoom()
  if (!raw || typeof raw !== 'object')
    return fallback
  const r = raw as Record<string, unknown>
  const outline = sanitizeOutline(r.outline)
  const size = outlineSize(outline)
  const width = size
    ? clamp(Math.round(size.width), ROOM_LIMITS.minWidth, ROOM_LIMITS.maxWidth)
    : clamp(
        Math.round(num(r.width, fallback.width)),
        ROOM_LIMITS.minWidth,
        ROOM_LIMITS.maxWidth,
      )
  const depth = size
    ? clamp(Math.round(size.depth), ROOM_LIMITS.minDepth, ROOM_LIMITS.maxDepth)
    : clamp(
        Math.round(num(r.depth, fallback.depth)),
        ROOM_LIMITS.minDepth,
        ROOM_LIMITS.maxDepth,
      )
  const height = clamp(
    Math.round(num(r.height, fallback.height)),
    ROOM_LIMITS.minHeight,
    ROOM_LIMITS.maxHeight,
  )
  const floorStyle: FloorStyle
    = r.floorStyle === 'tile' || r.floorStyle === 'concrete'
      ? r.floorStyle
      : 'parquet'
  const lighting: LightingMode = r.lighting === 'evening' ? 'evening' : 'day'
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
  const windows = list(r.windows)
    .map(o => sanitizeOpening(o, outline))
    .filter((o): o is RoomOpening => o !== null)
  const doors = list(r.doors)
    .map(o => sanitizeOpening(o, outline))
    .filter((o): o is RoomOpening => o !== null)
  const lights = list(r.lights)
    .map(l => sanitizeLight(l, height))
    .filter((l): l is RoomLight => l !== null)
  return {
    enabled: r.enabled !== false,
    width,
    depth,
    height,
    wallColor: color(r.wallColor, fallback.wallColor),
    floorColor: color(r.floorColor, fallback.floorColor),
    floorStyle,
    lighting,
    showCeiling: r.showCeiling === true,
    outline,
    windows: windows.length ? windows : fallback.windows,
    doors,
    lights: lights.length ? lights : [{ ...fallback.lights[0]!, y: height }],
  }
}

/** Сценарии освещения: интенсивности студийного света и светильников. */
export interface LightingRig {
  ambient: number
  key: number
  fill: number
  rim: number
  hemi: number
  windowColor: number
  roomLightScale: number
}

export function lightingRig(mode: LightingMode): LightingRig {
  if (mode === 'evening') {
    return {
      ambient: 0.12,
      key: 0.18,
      fill: 0.1,
      rim: 0.12,
      hemi: 0.08,
      windowColor: 0x26324A,
      roomLightScale: 1.6,
    }
  }
  return {
    ambient: 0.32,
    key: 1.15,
    fill: 0.4,
    rim: 0.35,
    hemi: 0.18,
    windowColor: 0xFFF6E0,
    roomLightScale: 0.35,
  }
}

/**
 * Подогнать комнату под габарит мебели (с запасом по периметру).
 * Комната центрирована в начале координат, поэтому берём максимум |координаты|.
 */
export function fitRoomToModules(
  modules: Pick<Module, 'position' | 'dimensions'>[],
  room: RoomConfig,
  margin = 400,
): RoomConfig {
  if (!modules.length)
    return { ...room, windows: [...room.windows], doors: [...room.doors], lights: [...room.lights] }
  let maxAbsX = 0
  let maxAbsZ = 0
  let maxY = 0
  for (const mod of modules) {
    const { width, depth, height } = mod.dimensions
    const cx = mod.position.x
    const cz = mod.position.z
    maxAbsX = Math.max(maxAbsX, Math.abs(cx) + width / 2)
    maxAbsZ = Math.max(maxAbsZ, Math.abs(cz) + depth / 2)
    maxY = Math.max(maxY, mod.position.y + height)
  }
  const width = clamp(
    Math.ceil((maxAbsX * 2 + margin * 2) / 100) * 100,
    ROOM_LIMITS.minWidth,
    ROOM_LIMITS.maxWidth,
  )
  const depth = clamp(
    Math.ceil((maxAbsZ * 2 + margin * 2) / 100) * 100,
    ROOM_LIMITS.minDepth,
    ROOM_LIMITS.maxDepth,
  )
  const height = clamp(
    Math.ceil((maxY + margin) / 100) * 100,
    ROOM_LIMITS.minHeight,
    ROOM_LIMITS.maxHeight,
  )
  const next: RoomConfig = {
    ...room,
    width,
    depth,
    height,
    outline: room.outline ? scaleOutline(room.outline, width, depth) : null,
    windows: room.windows.map(w => ({ ...w })),
    doors: room.doors.map(d => ({ ...d })),
    lights: room.lights.map(l => ({ ...l })),
  }
  return clampRoomOpenings(next)
}

export interface WallPlacement {
  position: { x: number, y: number, z: number }
  rotationY: number
}

/**
 * Поставить модуль вплотную к стене комнаты (задняя/передняя/левая/правая)
 * передом внутрь комнаты. Тангенциальная координата сохраняется и
 * ограничивается габаритом комнаты.
 */
export function placeModuleAtWall(
  mod: Pick<Module, 'position' | 'dimensions'>,
  wall: WallSide,
  room: RoomConfig,
): WallPlacement {
  const { width, depth } = mod.dimensions
  const halfW = room.width / 2
  const halfD = room.depth / 2
  const clampX = (x: number, span: number) =>
    clamp(x, -halfW + span / 2, halfW - span / 2)
  const clampZ = (z: number, span: number) =>
    clamp(z, -halfD + span / 2, halfD - span / 2)

  switch (wall) {
    case 'back':
      return {
        position: {
          x: clampX(mod.position.x, width),
          y: mod.position.y,
          z: -halfD + depth / 2,
        },
        rotationY: 0,
      }
    case 'front':
      return {
        position: {
          x: clampX(mod.position.x, width),
          y: mod.position.y,
          z: halfD - depth / 2,
        },
        rotationY: 180,
      }
    case 'left':
      // Поворот +90°: перед модуля (+Z) смотрит в +X, внутрь комнаты.
      return {
        position: {
          x: -halfW + depth / 2,
          y: mod.position.y,
          z: clampZ(mod.position.z, width),
        },
        rotationY: 90,
      }
    case 'right':
      // Поворот 270° (-90°): перед модуля смотрит в -X, внутрь комнаты.
      return {
        position: {
          x: halfW - depth / 2,
          y: mod.position.y,
          z: clampZ(mod.position.z, width),
        },
        rotationY: 270,
      }
  }
}

/** Габарит помещения по стене: длина стены и границы проёма. */
export function wallLength(room: Pick<RoomConfig, 'width' | 'depth'>, wall: WallSide): number {
  return wall === 'back' || wall === 'front' ? room.width : room.depth
}
