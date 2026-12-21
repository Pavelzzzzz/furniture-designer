import type { Module } from '@/engine/model/project'
import { paramNum } from '@/utils/params'
import { doorTypeOf } from './presets'

/** Semantic material role of a rendered box. */
export type VisualRole =
  | 'body'
  | 'back'
  | 'front'
  | 'handle'
  /** Техника: нержавеющая сталь / металлик, тёмное стекло, белая эмаль. */
  | 'steel'
  | 'glass'
  | 'enamel'
  /** Столешница над напольными модулями (постформинг/керамика/кварц). */
  | 'counter'

/**
 * Axis-aligned box in module-local coordinates (mm).
 * The origin is the center of the module bounding box, so x is right,
 * y is up and z is toward the viewer (front of the cabinet).
 */
export interface VisualBox {
  x: number
  y: number
  z: number
  width: number
  height: number
  depth: number
  role: VisualRole
  /** Поворот вокруг вертикальной оси Y (рад), например диагональный фасад углового модуля. */
  rotationY?: number
}

type VisualModule = Pick<Module, 'type' | 'dimensions' | 'parameters' | 'panels'>

function safeDim(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback
}

function box(
  role: VisualRole,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  rotationY?: number,
): VisualBox {
  return rotationY
    ? { x, y, z, width, height, depth, role, rotationY }
    : { x, y, z, width, height, depth, role }
}

/** Carcass cabinet: side panels, top/bottom, back, optional shelves and doors. */
function cabinetBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 800)
  const h = safeDim(mod.dimensions.height, 2400)
  const d = safeDim(mod.dimensions.depth, 600)
  const params = mod.parameters

  // Panel thickness never exceeds a quarter of the smallest dimension.
  const t = Math.min(
    Math.max(paramNum(params.thickness, 16), 1),
    w / 4,
    h / 4,
    d / 4,
  )
  const backT = Math.min(Math.max(paramNum(params.backThickness, 3), 0), d / 8)
  const doorCount = Math.max(0, Math.round(paramNum(params.doorCount, 0)))
  const shelfCount = Math.max(0, Math.round(paramNum(params.shelfCount, 0)))
  const sliding = doorCount > 0 && doorTypeOf(params) === 'sliding'

  // Фасады занимают переднюю часть габарита: петлевые — один слой,
  // раздвижные — два трека (передняя и задняя створки с зазором).
  const doorT = sliding
    ? Math.min(18, d / 6)
    : doorCount > 0 ? Math.min(18, d / 4) : 0
  const trackGap = sliding ? Math.min(6, d / 24) : 0
  const frontZone = sliding ? 2 * doorT + trackGap : doorT
  const carcassD = Math.max(d - frontZone, 1)
  const carcassZ = -frontZone / 2
  const innerW = Math.max(w - 2 * t, 1)
  const innerH = Math.max(h - 2 * t, 1)
  const boxes: VisualBox[] = []

  // Side panels
  boxes.push(box('body', -(w / 2 - t / 2), 0, carcassZ, t, h, carcassD))
  boxes.push(box('body', w / 2 - t / 2, 0, carcassZ, t, h, carcassD))
  // Top and bottom
  boxes.push(box('body', 0, h / 2 - t / 2, carcassZ, innerW, t, carcassD))
  boxes.push(box('body', 0, -(h / 2 - t / 2), carcassZ, innerW, t, carcassD))
  // Back panel (inset between sides and top/bottom to avoid coplanar faces)
  if (backT > 0)
    boxes.push(box('back', 0, 0, -d / 2 + backT / 2, innerW, innerH, backT))

  // Shelves evenly spaced in the inner height
  if (shelfCount > 0 && innerH > t) {
    const shelfD = Math.max(carcassD - backT, 1)
    const shelfZ = carcassZ - backT / 2
    for (let i = 1; i <= shelfCount; i++) {
      const y = -h / 2 + t + (innerH * i) / (shelfCount + 1)
      boxes.push(box('body', 0, y, shelfZ, innerW, t, shelfD))
    }
  }

  // Front doors + handles on the free edge. Раздвижные створки идут по двум
  // трекам с перекрытием внахлёст; каждая створка — часть корпуса шкафа.
  if (sliding) {
    const overlap = Math.min(40, w / 8)
    const leafW = Math.max((w + overlap * (doorCount - 1)) / doorCount, 1)
    const spacing = leafW - overlap
    const frontZ = d / 2 - doorT / 2
    const backZ = d / 2 - doorT - trackGap - doorT / 2
    const handleW = Math.max(Math.min(12, leafW / 5), 4)
    const handleH = Math.max(Math.min(140, h * 0.08), 20)
    const handleD = Math.max(Math.min(16, d / 30), 4)
    for (let i = 0; i < doorCount; i++) {
      const cx = -w / 2 + leafW / 2 + i * spacing
      const onFront = i % 2 === 0
      const z = onFront ? frontZ : backZ
      boxes.push(box('front', cx, 0, z, leafW, h, doorT))
      // Ручка — сразу за своим полотном; сторона чередуется к центру пары.
      const side = onFront ? 1 : -1
      const hx = cx + side * Math.max(leafW / 2 - Math.min(50, leafW / 4), 0)
      boxes.push(
        box('handle', hx, 0, z + doorT / 2 + handleD / 2, handleW, handleH, handleD),
      )
    }
  } else if (doorCount > 0) {
    const gap = 2
    const doorW = Math.max((w - gap * (doorCount - 1)) / doorCount, 1)
    const doorZ = d / 2 - doorT / 2
    const handleW = Math.max(Math.min(12, doorW / 5), 4)
    const handleH = Math.max(Math.min(140, h * 0.08), 20)
    const handleD = Math.max(Math.min(16, d / 12), 4)
    const handleZ = doorZ + doorT / 2 + handleD / 2
    for (let i = 0; i < doorCount; i++) {
      const cx = -w / 2 + doorW / 2 + i * (doorW + gap)
      boxes.push(box('front', cx, 0, doorZ, doorW, h, doorT))
      // Two doors meet in the middle: handles sit on their meeting edges.
      const side = doorCount > 1 && i % 2 === 1 ? -1 : 1
      const hx = cx + side * Math.max(doorW / 2 - Math.min(50, doorW / 4), 0)
      boxes.push(box('handle', hx, 0, handleZ, handleW, handleH, handleD))
    }
  }

  return boxes
}

/** Drawer: front panel with handle and an open-top box behind it. */
function drawerBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 600)
  const h = safeDim(mod.dimensions.height, 200)
  const d = safeDim(mod.dimensions.depth, 500)
  const t = Math.min(
    Math.max(paramNum(mod.parameters.thickness, 16), 1),
    w / 4,
    h / 4,
    d / 4,
  )

  const frontT = Math.min(18, d / 4)
  const wallT = Math.max(6, t * 0.6)
  const bottomT = Math.max(4, wallT * 0.5)
  const innerW = Math.max(w - 2 * wallT, 1)
  const bodyH = Math.max(Math.min(h * 0.75, h - 2 * wallT), wallT)
  const bodyD = Math.max(d - frontT, 1)
  const bodyZ = -frontT / 2
  const boxes: VisualBox[] = []

  // Front panel
  boxes.push(box('front', 0, 0, d / 2 - frontT / 2, w, h, frontT))
  // Drawer box: bottom, sides and back
  boxes.push(
    box('body', 0, -bodyH / 2 + bottomT / 2, bodyZ, innerW, bottomT, bodyD),
  )
  boxes.push(box('body', -(w / 2 - wallT / 2), 0, bodyZ, wallT, bodyH, bodyD))
  boxes.push(box('body', w / 2 - wallT / 2, 0, bodyZ, wallT, bodyH, bodyD))
  boxes.push(box('body', 0, 0, -d / 2 + wallT / 2, innerW, bodyH, wallT))
  // Handle near the top edge of the front
  const handleW = Math.max(Math.min(w * 0.4, 200), 20)
  const handleH = Math.max(Math.min(h * 0.1, 16), 4)
  const handleD = 16
  boxes.push(
    box(
      'handle',
      0,
      h / 2 - Math.min(40, h / 4),
      d / 2 + handleD / 2,
      handleW,
      handleH,
      handleD,
    ),
  )

  return boxes
}

/** Shelf: a single horizontal board matching the module bounds. */
function shelfBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 800)
  const h = safeDim(mod.dimensions.height, 18)
  const d = safeDim(mod.dimensions.depth, 300)
  return [box('body', 0, 0, 0, w, h, d)]
}

/** Hinged door: thin panel with a vertical handle on the latch side. */
function doorSwingBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 600)
  const h = safeDim(mod.dimensions.height, 2000)
  const d = safeDim(mod.dimensions.depth, 20)
  const handleW = Math.max(Math.min(14, w / 8), 4)
  const handleH = Math.max(Math.min(160, h * 0.1), 30)
  const handleD = Math.max(Math.min(d * 0.8, 16), 4)
  const hx = w / 2 - Math.max(Math.min(60, w / 4), handleW / 2)
  return [
    box('front', 0, 0, 0, w, h, d),
    box('handle', hx, 0, d / 2 + handleD / 2, handleW, handleH, handleD),
  ]
}

/** Sliding door: two overlapping leaves on separate tracks, track and handles. */
function doorSlidingBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 1200)
  const h = safeDim(mod.dimensions.height, 2400)
  const d = safeDim(mod.dimensions.depth, 40)

  const overlap = Math.min(40, w / 8)
  const leafW = w / 2 + overlap / 2
  const leafT = Math.max(Math.min(d / 2, 18), 4)
  const leafZ = Math.max(d / 4, leafT / 2)
  const centerOffset = w / 4 - overlap / 4
  const handleW = Math.max(Math.min(12, leafW / 5), 4)
  const handleH = Math.max(Math.min(160, h * 0.08), 30)
  const handleD = Math.max(Math.min(d / 4, 14), 4)

  return [
    // Leaves sit on the front/back halves of the bounding box
    box('front', -centerOffset, 0, leafZ, leafW, h, leafT),
    box('front', centerOffset, 0, -leafZ, leafW, h, leafT),
    // Bottom track
    box('handle', 0, -h / 2 + 8, 0, w, 10, d),
    // Handles near the meeting edges
    box(
      'handle',
      -overlap / 2 - handleW,
      0,
      leafZ + leafT / 2 + handleD / 2,
      handleW,
      handleH,
      handleD,
    ),
    box(
      'handle',
      overlap / 2 + handleW,
      0,
      -leafZ - leafT / 2 - handleD / 2,
      handleW,
      handleH,
      handleD,
    ),
  ]
}

/** Тумба с выдвижными ящиками: корпус и стопка фасадов с ручками. */
function drawerUnitBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 600)
  const h = safeDim(mod.dimensions.height, 850)
  const d = safeDim(mod.dimensions.depth, 600)
  const params = mod.parameters
  const t = Math.min(Math.max(paramNum(params.thickness, 16), 1), w / 4, h / 4, d / 4)
  const backT = Math.min(Math.max(paramNum(params.backThickness, 3), 0), d / 8)
  const count = Math.max(1, Math.round(paramNum(params.drawerCount, 3)))

  const doorT = Math.min(18, d / 4)
  const carcassD = d - doorT
  const innerW = Math.max(w - 2 * t, 1)
  const innerH = Math.max(h - 2 * t, 1)
  const boxes: VisualBox[] = []

  // Корпус: боковины, верх/низ, задняя стенка.
  boxes.push(box('body', -(w / 2 - t / 2), 0, -doorT / 2, t, h, carcassD))
  boxes.push(box('body', w / 2 - t / 2, 0, -doorT / 2, t, h, carcassD))
  boxes.push(box('body', 0, h / 2 - t / 2, -doorT / 2, innerW, t, carcassD))
  boxes.push(box('body', 0, -(h / 2 - t / 2), -doorT / 2, innerW, t, carcassD))
  if (backT > 0)
    boxes.push(box('back', 0, 0, -d / 2 + backT / 2, innerW, innerH, backT))

  // Фасады ящиков стопкой сверху вниз; ручка идёт сразу за своим фасадом.
  const gap = 3
  const usableH = Math.max(innerH - gap * (count - 1), count)
  const frontH = Math.max(usableH / count, 1)
  const frontW = Math.max(w - 2, 1)
  const frontZ = d / 2 - doorT / 2
  const handleW = Math.max(Math.min(w * 0.55, 320), 20)
  const handleH = Math.max(Math.min(frontH * 0.14, 18), 6)
  const handleD = Math.max(Math.min(d / 30, 20), 4)
  for (let i = 0; i < count; i++) {
    const yTop = h / 2 - t - i * (frontH + gap)
    const cy = yTop - frontH / 2
    boxes.push(box('front', 0, cy, frontZ, frontW, frontH, doorT))
    const inset = Math.max(Math.min(frontH * 0.08, 18), 2)
    boxes.push(
      box(
        'handle',
        0,
        yTop - inset - handleH / 2,
        frontZ + doorT / 2 + handleD / 2,
        handleW,
        handleH,
        handleD,
      ),
    )
  }
  return boxes
}

/** Карго: узкий выдвижной пенал с фасадом, ручкой и стальными корзинами. */
function cargoBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 250)
  const h = safeDim(mod.dimensions.height, 2100)
  const d = safeDim(mod.dimensions.depth, 550)
  const params = mod.parameters
  const t = Math.min(Math.max(paramNum(params.thickness, 16), 1), w / 4, h / 4, d / 4)
  const backT = Math.min(Math.max(paramNum(params.backThickness, 3), 0), d / 8)
  const basketCount = Math.max(1, Math.round(paramNum(params.shelfCount, 4)))

  const doorT = Math.min(18, d / 4)
  const carcassD = d - doorT
  const innerW = Math.max(w - 2 * t, 1)
  const innerH = Math.max(h - 2 * t, 1)
  const boxes: VisualBox[] = []

  // Неподвижный корпус.
  boxes.push(box('body', -(w / 2 - t / 2), 0, -doorT / 2, t, h, carcassD))
  boxes.push(box('body', w / 2 - t / 2, 0, -doorT / 2, t, h, carcassD))
  boxes.push(box('body', 0, h / 2 - t / 2, -doorT / 2, innerW, t, carcassD))
  boxes.push(box('body', 0, -(h / 2 - t / 2), -doorT / 2, innerW, t, carcassD))
  if (backT > 0)
    boxes.push(box('back', 0, 0, -d / 2 + backT / 2, innerW, innerH, backT))

  // Выдвижная часть: высокий фасад, ручка и корзины (индексы после фасада
  // считаются подвижными в collectModuleOpenings).
  const frontZ = d / 2 - doorT / 2
  boxes.push(box('front', 0, 0, frontZ, w, h, doorT))
  const handleW = Math.max(Math.min(12, w / 5), 4)
  const handleH = Math.max(Math.min(h * 0.35, 600), 40)
  const handleD = Math.max(Math.min(18, d / 20), 4)
  const hx = w / 2 - Math.max(Math.min(w * 0.2, 40), handleW)
  boxes.push(
    box(
      'handle',
      hx,
      0,
      frontZ + doorT / 2 + handleD / 2,
      handleW,
      handleH,
      handleD,
    ),
  )

  const basketH = Math.min(
    Math.max((innerH / (basketCount + 1)) * 0.3, 30),
    140,
    innerH / (basketCount + 1),
  )
  const basketW = Math.max(innerW - 12, 1)
  const basketD = Math.max(d - doorT - backT - 20, 1)
  const basketZ = (backT - doorT) / 2
  const rimT = 6
  for (let i = 1; i <= basketCount; i++) {
    const yBase = -h / 2 + t + (innerH * i) / (basketCount + 1) - basketH / 2
    boxes.push(box('steel', 0, yBase + 3, basketZ, basketW, 6, basketD))
    boxes.push(
      box(
        'steel',
        0,
        yBase + basketH / 2,
        basketZ + basketD / 2 - rimT / 2,
        basketW,
        basketH,
        rimT,
      ),
    )
    boxes.push(
      box(
        'steel',
        0,
        yBase + basketH / 2,
        basketZ - basketD / 2 + rimT / 2,
        basketW,
        basketH,
        rimT,
      ),
    )
    boxes.push(
      box(
        'steel',
        -(basketW / 2 - rimT / 2),
        yBase + basketH / 2,
        basketZ,
        rimT,
        basketH,
        basketD,
      ),
    )
    boxes.push(
      box(
        'steel',
        basketW / 2 - rimT / 2,
        yBase + basketH / 2,
        basketZ,
        rimT,
        basketH,
        basketD,
      ),
    )
  }
  return boxes
}

/**
 * Угловой скошенный модуль: пятиугольный план с диагональным фасадом под 45°.
 * Две стенки вдоль стен комнаты (назад и влево), срез переднего правого угла.
 */
function cornerAngledBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 900)
  const h = safeDim(mod.dimensions.height, 850)
  const d = safeDim(mod.dimensions.depth, 900)
  const params = mod.parameters
  const t = Math.min(Math.max(paramNum(params.thickness, 16), 1), w / 4, h / 4, d / 4)
  const backT = Math.min(Math.max(paramNum(params.backThickness, 3), 0), d / 8)
  const shelfCount = Math.max(0, Math.round(paramNum(params.shelfCount, 1)))
  const minSide = Math.min(w, d)
  const chamferRaw = paramNum(params.chamfer, minSide * 0.55)
  const c = Math.min(Math.max(chamferRaw, minSide * 0.25), minSide * 0.8)
  const doorT = Math.min(18, d / 4)
  const boxes: VisualBox[] = []

  if (backT > 0)
    boxes.push(box('back', 0, 0, -d / 2 + backT / 2, w, h, backT))
  // Левая стенка (вдоль стены), короткая правая и передняя-левая.
  boxes.push(box('body', -(w / 2 - t / 2), 0, 0, t, h, d))
  boxes.push(box('body', w / 2 - t / 2, 0, -c / 2, t, h, Math.max(d - c, 1)))
  boxes.push(box('body', -c / 2, 0, d / 2 - t / 2, Math.max(w - c, 1), h, t))

  // Пятиугольные дно/крыша/полки: два прямоугольника и ступенчатый треугольник.
  const addPlate = (y: number) => {
    boxes.push(box('body', -c / 2, y, 0, Math.max(w - c, 1), t, d))
    boxes.push(box('body', w / 2 - c / 2, y, -c / 2, c, t, Math.max(d - c, 1)))
    const apexX = w / 2 - c
    const apexZ = d / 2 - c
    const addTriangle = (ax: number, az: number, leg: number, level: number) => {
      if (level >= 3 || leg <= 0)
        return
      const half = leg / 2
      boxes.push(box('body', ax + half / 2, y, az + half / 2, half, t, half))
      addTriangle(ax, az + half, half, level + 1)
      addTriangle(ax + half, az, half, level + 1)
    }
    addTriangle(apexX, apexZ, c, 0)
  }
  addPlate(h / 2 - t / 2)
  addPlate(-(h / 2 - t / 2))
  const innerH = Math.max(h - 2 * t, 0)
  if (innerH > t) {
    for (let i = 1; i <= shelfCount; i++)
      addPlate(-h / 2 + t + (innerH * i) / (shelfCount + 1))
  }

  // Диагональный фасад под 45° внутри габарита + ручка на лицевой стороне.
  const theta = Math.PI / 4
  const cos = Math.cos(theta)
  const sin = Math.sin(theta)
  const doorW = Math.max(c * Math.SQRT2 - 6, 1)
  const doorH = Math.max(h - 2, 1)
  const mx = w / 2 - c / 2
  const mz = d / 2 - c / 2
  const doorCx = mx - sin * (doorT / 2)
  const doorCz = mz - cos * (doorT / 2)
  boxes.push(box('front', doorCx, 0, doorCz, doorW, doorH, doorT, theta))
  const handleW = Math.max(Math.min(12, doorW / 6), 4)
  const handleH = Math.max(Math.min(160, h * 0.12), 30)
  const handleD = Math.max(Math.min(20, doorT), 4)
  const localX = doorW / 2 - Math.max(Math.min(60, doorW / 4), handleW)
  const localZ = doorT / 2 + handleD / 2
  // Локальные оси повёрнутого фасада: +x → (cos, -sin), +z → (sin, cos).
  const hx = doorCx + localX * cos + localZ * sin
  const hz = doorCz - localX * sin + localZ * cos
  boxes.push(box('handle', hx, 0, hz, handleW, handleH, handleD, theta))
  return boxes
}

function paramStr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function applianceShellRole(finish: string): VisualRole {
  return finish === 'white' ? 'enamel' : 'steel'
}

/** Холодильник: корпус, две камеры с зазором и две вертикальные ручки. */
function fridgeBoxes(w: number, h: number, d: number, shell: VisualRole): VisualBox[] {
  const doorT = Math.min(Math.max(d * 0.08, 12), 45)
  const bodyD = Math.max(d - doorT, 1)
  const gap = Math.min(12, h * 0.01)
  const topH = Math.max(Math.min(h * 0.32, h - gap * 2 - 1), h * 0.2)
  const bottomH = Math.max(h - topH - gap, 1)
  const handleW = Math.max(Math.min(w * 0.045, 26), 6)
  const handleD = Math.max(Math.min(d * 0.05, 30), 4)
  const handleH = Math.max(Math.min(bottomH * 0.45, topH * 0.6, 300), 20)
  const hx = w / 2 - Math.max(Math.min(w * 0.1, 60), 30)
  const hz = d / 2 + handleD / 2
  const lowerCy = -h / 2 + bottomH / 2
  const upperCy = h / 2 - topH / 2
  const lowerInset = Math.min(40, bottomH * 0.1)
  const upperInset = Math.min(40, topH * 0.1)
  return [
    box(shell, 0, 0, -doorT / 2, w, h, bodyD),
    box(shell, 0, lowerCy, d / 2 - doorT / 2, w, bottomH, doorT),
    box(shell, 0, upperCy, d / 2 - doorT / 2, w, topH, doorT),
    box(
      'handle',
      hx,
      lowerCy + bottomH / 2 - handleH / 2 - lowerInset,
      hz,
      handleW,
      handleH,
      handleD,
    ),
    box(
      'handle',
      hx,
      upperCy - topH / 2 + handleH / 2 + upperInset,
      hz,
      handleW,
      handleH,
      handleD,
    ),
  ]
}

/** Духовой шкаф: стальной корпус, тёмное стекло двери и панели управления, ручка и ручки-крутилки. */
function ovenBoxes(w: number, h: number, d: number): VisualBox[] {
  const panelT = Math.min(Math.max(d * 0.04, 8), 24)
  const bodyD = Math.max(d - panelT, 1)
  const ctrlH = Math.max(Math.min(h * 0.16, 90), 20)
  const gap = Math.min(8, h * 0.015)
  const doorH = Math.max(h - ctrlH - gap, 1)
  const doorCy = -h / 2 + doorH / 2
  const ctrlCy = h / 2 - ctrlH / 2
  const frontZ = d / 2 - panelT / 2
  const handleW = Math.max(Math.min(w * 0.72, 420), 40)
  const handleH = Math.max(Math.min(h * 0.035, 22), 8)
  const handleD = Math.max(Math.min(d * 0.05, 28), 4)
  const knob = Math.max(Math.min(ctrlH * 0.5, 34), 10)
  const handleCy = doorCy + doorH / 2 - handleH - Math.min(40, doorH * 0.08)
  return [
    box('steel', 0, 0, -panelT / 2, w, h, bodyD),
    box('glass', 0, doorCy, frontZ, w, doorH, panelT),
    box('glass', 0, ctrlCy, frontZ, w, ctrlH, panelT),
    box('handle', 0, handleCy, d / 2 + handleD / 2, handleW, handleH, handleD),
    box('handle', -(w / 2 - knob * 0.9), ctrlCy, d / 2 + 3, knob, knob, 6),
    box('handle', w / 2 - knob * 0.9, ctrlCy, d / 2 + 3, knob, knob, 6),
  ]
}

/** Варочная панель: стеклокерамическая плита и четыре конфорки. */
function hobBoxes(w: number, h: number, d: number): VisualBox[] {
  const padH = Math.min(Math.max(h * 0.08, 2), 6)
  const slabH = Math.max(h - padH, 1)
  const pad = Math.max(Math.min(w * 0.17, d * 0.17, 110), 20)
  const xs = [-(w / 2 - pad / 2 - w * 0.1), w / 2 - pad / 2 - w * 0.1]
  const zs = [-(d / 2 - pad / 2 - d * 0.1), d / 2 - pad / 2 - d * 0.1]
  const boxes = [box('glass', 0, -padH / 2, 0, w, slabH, d)]
  for (const z of zs) {
    for (const x of xs)
      boxes.push(box('steel', x, h / 2 - padH / 2, z, pad, padH, pad))
  }
  return boxes
}

/** Микроволновка: корпус, стеклянная дверь, панель управления и ручка. */
function microwaveBoxes(w: number, h: number, d: number, shell: VisualRole): VisualBox[] {
  const doorT = Math.min(Math.max(d * 0.05, 8), 22)
  const bodyD = Math.max(d - doorT, 1)
  const frontZ = d / 2 - doorT / 2
  const gap = Math.min(6, w * 0.015)
  const ctrlW = Math.max(Math.min(w * 0.28, 140), 30)
  const doorW = Math.max(w - ctrlW - gap * 2, 1)
  const innerH = Math.max(h * 0.88, 1)
  const doorX = -w / 2 + doorW / 2
  const ctrlX = w / 2 - ctrlW / 2
  const handleW = Math.max(Math.min(w * 0.045, 22), 6)
  const handleH = Math.max(Math.min(h * 0.6, 160), 20)
  const handleD = Math.max(Math.min(d * 0.06, 24), 4)
  return [
    box(shell, 0, 0, -doorT / 2, w, h, bodyD),
    box('glass', doorX, 0, frontZ, doorW, innerH, doorT),
    box(shell, ctrlX, 0, frontZ, ctrlW, innerH, doorT),
    box(
      'handle',
      doorX + doorW / 2 + gap / 2,
      0,
      d / 2 + handleD / 2,
      handleW,
      handleH,
      handleD,
    ),
  ]
}

/** Кухонная мойка: чаша из нержавейки со стенками и сливным отверстием. */
function sinkBoxes(w: number, h: number, d: number): VisualBox[] {
  const wall = Math.min(Math.max(Math.min(w, d) * 0.04, 6), 20) // толщина стенок чаши
  const drain = Math.min(Math.max(Math.min(w, d) * 0.12, 30), 90) // диаметр слива
  return [
    box('steel', 0, -h / 2 + wall / 2, 0, w, wall, d), // дно чаши
    box('steel', -w / 2 + wall / 2, 0, 0, wall, h, d), // левая стенка
    box('steel', w / 2 - wall / 2, 0, 0, wall, h, d), // правая стенка
    box('steel', 0, 0, -d / 2 + wall / 2, w - wall * 2, h, wall), // задняя стенка
    box('steel', 0, 0, d / 2 - wall / 2, w - wall * 2, h, wall), // передняя стенка
    box('handle', 0, -h / 2 + wall + 1.5, 0, drain, 3, drain), // сливное отверстие
  ]
}

/** Бытовая техника из каталога: геометрия зависит от категории и отделки. */
function applianceBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 594)
  const h = safeDim(mod.dimensions.height, 595)
  const d = safeDim(mod.dimensions.depth, 570)
  const category = paramStr(mod.parameters.category, 'oven')
  const shell = applianceShellRole(paramStr(mod.parameters.finish, 'black'))
  switch (category) {
    case 'fridge':
      return fridgeBoxes(w, h, d, shell)
    case 'hob':
      return hobBoxes(w, h, d)
    case 'microwave':
      return microwaveBoxes(w, h, d, shell)
    case 'sink':
      return sinkBoxes(w, h, d)
    case 'oven':
    default:
      return ovenBoxes(w, h, d)
  }
}

/**
 * Build the composed 3D representation of a module as local boxes:
 * cabinets get a carcass with shelves and doors, a drawer gets a front and
 * an open box, a shelf is a single board, doors are thin panels, and an
 * appliance is modelled by category (fridge/oven/hob/microwave/sink).
 */
/** Типы напольных модулей, над которыми кладётся столешница. */
export const COUNTER_TYPES = new Set([
  'base_cabinet',
  'corner_cabinet',
  'corner_angled',
  'drawer_unit',
  'cargo',
])

/**
 * Толщина плиты столешницы: ~38 мм (постформинг), но не больше 1/6 высоты
 * модуля. Общая формула для per-module плиты и единой плиты ряда.
 */
export function counterSlabThickness(heightMm: number): number {
  return Math.min(38, Math.max(12, heightMm / 6))
}

/**
 * Сплоская плита столешницы поверх ОДНОГО модуля: занимает верхнюю часть
 * габарита (внутри границ — тесты containment), по всей ширине и глубине.
 * Рендерится только для модулей вне единого ряда (см. counterRuns.ts),
 * иначе плита дублируется.
 */
function counterSlabBox(mod: VisualModule): VisualBox {
  const w = safeDim(mod.dimensions.width, 800)
  const h = safeDim(mod.dimensions.height, 2400)
  const d = safeDim(mod.dimensions.depth, 600)
  const t = counterSlabThickness(h)
  return box('counter', 0, h / 2 - t / 2, 0, w, t, d)
}

export function buildModuleVisuals(mod: VisualModule): VisualBox[] {
  const boxes = moduleCoreBoxes(mod)
  if (COUNTER_TYPES.has(mod.type))
    boxes.push(counterSlabBox(mod))
  return boxes
}

function moduleCoreBoxes(mod: VisualModule): VisualBox[] {
  switch (mod.type) {
    case 'cabinet':
    case 'base_cabinet':
    case 'wall_cabinet':
    case 'corner_cabinet':
      return cabinetBoxes(mod)
    case 'corner_angled':
      return cornerAngledBoxes(mod)
    case 'drawer':
      return drawerBoxes(mod)
    case 'drawer_unit':
      return drawerUnitBoxes(mod)
    case 'cargo':
      return cargoBoxes(mod)
    case 'shelf':
      return shelfBoxes(mod)
    case 'door_swing':
      return doorSwingBoxes(mod)
    case 'door_sliding':
      return doorSlidingBoxes(mod)
    case 'appliance':
      return applianceBoxes(mod)
    case 'custom':
      return customBoxes(mod)
    default: {
      const w = safeDim(mod.dimensions.width, 800)
      const h = safeDim(mod.dimensions.height, 2400)
      const d = safeDim(mod.dimensions.depth, 600)
      return [box('body', 0, 0, 0, w, h, d)]
    }
  }
}

/**
 * Свободный конструктор: каждая панель — отдельный бокс. Панели заданы в
 * локальных координатах от левого нижнего заднего угла; VisualBox живёт в
 * системе с центром габаритов модуля, поэтому сдвигаем на полгабарита.
 */
function customBoxes(mod: VisualModule): VisualBox[] {
  const w = safeDim(mod.dimensions.width, 800)
  const h = safeDim(mod.dimensions.height, 2400)
  const d = safeDim(mod.dimensions.depth, 600)
  const panels = mod.panels ?? []
  if (panels.length === 0) {
    // Пустой конструктор: показываем габаритный короб.
    return [box('body', 0, 0, 0, w, h, d)]
  }
  return panels.map(p =>
    box(
      'body',
      p.x + p.sx / 2 - w / 2,
      p.y + p.sy / 2 - h / 2,
      p.z + p.sz / 2 - d / 2,
      Math.max(p.sx, 0.1),
      Math.max(p.sy, 0.1),
      Math.max(p.sz, 0.1),
    ),
  )
}

/**
 * Cheap change key for the visual geometry: rebuilding meshes is only needed
 * when the type, dimensions or the parameters that drive the layout change.
 */
export function visualKey(mod: VisualModule): string {
  const { width, height, depth } = mod.dimensions
  const p = mod.parameters
  return [
    mod.type,
    `${width}x${height}x${depth}`,
    paramNum(p.thickness, 16),
    paramNum(p.backThickness, 3),
    paramNum(p.shelfCount, 0),
    paramNum(p.doorCount, 0),
    paramStr(p.doorType, 'hinged'),
    paramNum(p.drawerCount, 0),
    paramNum(p.chamfer, 0),
    paramStr(p.category, ''),
    paramStr(p.finish, ''),
    // Панели конструктора: перестройка меша при любом их изменении.
    (mod.panels ?? []).map(q => `${q.x},${q.y},${q.z},${q.sx},${q.sy},${q.sz}`).join(';'),
  ].join('|')
}
