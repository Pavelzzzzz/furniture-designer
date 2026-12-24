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

function sanitizeOpening(raw: unknown): RoomOpening | null {
  if (!raw || typeof raw !== 'object')
    return null
  const r = raw as Record<string, unknown>
  const wall = WALL_SIDES.includes(r.wall as WallSide)
    ? (r.wall as WallSide)
    : 'back'
  return {
    id: typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID(),
    wall,
    offset: Math.max(0, num(r.offset, 0)),
    width: clamp(num(r.width, 1200), 200, 8000),
    height: clamp(num(r.height, 1500), 200, 6000),
    sill: Math.max(0, num(r.sill, 0)),
  }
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
  const width = clamp(
    Math.round(num(r.width, fallback.width)),
    ROOM_LIMITS.minWidth,
    ROOM_LIMITS.maxWidth,
  )
  const depth = clamp(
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
    .map(sanitizeOpening)
    .filter((o): o is RoomOpening => o !== null)
  const doors = list(r.doors)
    .map(sanitizeOpening)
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
  return {
    ...room,
    width,
    depth,
    height,
    windows: room.windows.map(w => ({ ...w })),
    doors: room.doors.map(d => ({ ...d })),
    lights: room.lights.map(l => ({ ...l })),
  }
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
