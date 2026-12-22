import type { VisualBox } from '@/engine/cabinet/visuals'
import type { Module } from '@/engine/model/project'
import { doorTypeOf } from '@/engine/cabinet/presets'
import { buildModuleVisuals } from '@/engine/cabinet/visuals'
import { paramNum } from '@/utils/params'

/** Тип подвижного элемента: петлевая дверь, раздвижная створка или ящик. */
export type OpeningKind = 'hinge' | 'sliding' | 'drawer'

export interface OpeningSpec {
  /** Стабильный ключ `<moduleId>#<slot>` для привязки состояния анимации. */
  key: string
  moduleId: string
  moduleName: string
  kind: OpeningKind
  label: string
  /** Индексы визуальных боксов, которые движутся вместе (полотно + ручка). */
  boxIndexes: number[]
  /** Сторона петли относительно центра полотна (-1 слева, +1 справа). */
  hingeSide?: -1 | 1
  /** Максимальный угол открытия петлевой двери (градусы). */
  maxAngleDeg?: number
  /** Максимальный ход раздвижной створки / выдвижения ящика (мм). */
  travelMm?: number
}

/** Бокс после применения открытия: положение в локальных координатах + поворот вокруг Y (рад). */
export interface PosedBox extends VisualBox {
  rotationY?: number
}

type OpeningModule = Pick<Module, 'id' | 'name' | 'type' | 'dimensions' | 'parameters'>

const HINGE_CABINET_TYPES = new Set([
  'cabinet',
  'base_cabinet',
  'wall_cabinet',
  'corner_cabinet',
  'corner_angled',
])

const DEFAULT_HINGE_ANGLE = 110
const MAX_HINGE_ANGLE = 170

function hingeAngle(mod: OpeningModule): number {
  const raw = paramNum(mod.parameters.hingeAngle, DEFAULT_HINGE_ANGLE)
  return Math.min(Math.max(raw, 0), MAX_HINGE_ANGLE)
}

/** Ход ящика: почти на всю глубину корпуса, но не более 500 мм (стандартные направляющие). */
function drawerTravel(mod: OpeningModule): number {
  const d = mod.dimensions.depth
  return Math.min(Math.max(d - 40, 0), 500)
}

/** Ход раздвижной створки: ширина створки минус перекрытие (как в doorSlidingBoxes). */
function slidingTravel(mod: OpeningModule): number {
  const w = mod.dimensions.width
  const overlap = Math.max(Math.min(40, w / 8), 0)
  return Math.max(w / 2 - overlap / 2, 0)
}

/** Полотно + его ручка: в генераторах ручка всегда идёт сразу за полотном. */
function withFollowingHandle(boxes: VisualBox[], panelIdx: number): number[] {
  const next = panelIdx + 1
  return boxes[next]?.role === 'handle' ? [panelIdx, next] : [panelIdx]
}

/** Полотно + ручки на его стороне по Z (для раздвижных створок на разных треках). */
function withHandleOnSide(boxes: VisualBox[], panelIdx: number): number[] {
  const idx = [panelIdx]
  const panelZ = boxes[panelIdx]!.z
  boxes.forEach((b, i) => {
    if (i !== panelIdx && b.role === 'handle' && Math.sign(b.z) === Math.sign(panelZ) && b.z !== 0)
      idx.push(i)
  })
  return idx.sort((a, b) => a - b)
}

/** Подвижные элементы одного модуля в порядке визуальных боксов. */
export function collectModuleOpenings(mod: OpeningModule): OpeningSpec[] {
  const boxes = buildModuleVisuals(mod)
  const fronts: number[] = []
  boxes.forEach((b, i) => {
    if (b.role === 'front')
      fronts.push(i)
  })
  if (!fronts.length)
    return []

  const base = {
    moduleId: mod.id,
    moduleName: mod.name,
  }

  if (mod.type === 'drawer') {
    // Ящик выдвигается целиком: фасад, короб и ручка.
    return [{
      ...base,
      key: `${mod.id}#0`,
      kind: 'drawer',
      label: 'Ящик',
      boxIndexes: boxes.map((_, i) => i),
      travelMm: drawerTravel(mod),
    }]
  }

  if (mod.type === 'drawer_unit') {
    // Тумба: каждый фасад выдвигается вместе со своей ручкой.
    return fronts.map((panel, i) => ({
      ...base,
      key: `${mod.id}#${i}`,
      kind: 'drawer' as const,
      label: `Ящик ${i + 1}`,
      boxIndexes: withFollowingHandle(boxes, panel),
      travelMm: drawerTravel(mod),
    }))
  }

  if (mod.type === 'cargo') {
    // Карго: фасад, ручка и все корзины выдвигаются единым блоком.
    const first = fronts[0]!
    return [{
      ...base,
      key: `${mod.id}#0`,
      kind: 'drawer',
      label: 'Карго',
      boxIndexes: boxes.map((_, i) => i).filter(i => i >= first),
      travelMm: drawerTravel(mod),
    }]
  }

  if (mod.type === 'door_sliding') {
    // Движется передняя (ближняя к зрителю) створка вместе со своей ручкой.
    const moving = fronts.reduce((best, i) => (boxes[i]!.z > boxes[best]!.z ? i : best), fronts[0]!)
    return [{
      ...base,
      key: `${mod.id}#0`,
      kind: 'sliding',
      label: 'Раздвижная створка',
      boxIndexes: withHandleOnSide(boxes, moving),
      travelMm: slidingTravel(mod),
    }]
  }

  if (mod.type === 'door_swing') {
    return [{
      ...base,
      key: `${mod.id}#0`,
      kind: 'hinge',
      label: 'Дверь',
      boxIndexes: withFollowingHandle(boxes, fronts[0]!),
      hingeSide: -1, // ручка справа → петля слева
      maxAngleDeg: hingeAngle(mod),
    }]
  }

  if (HINGE_CABINET_TYPES.has(mod.type)) {
    if (doorTypeOf(mod.parameters) === 'sliding') {
      // Раздвижные фасады шкафа: движется передняя (ближняя к зрителю)
      // створка вместе со своей ручкой; задняя остаётся на месте.
      const moving = fronts.reduce(
        (best, i) => (boxes[i]!.z > boxes[best]!.z ? i : best),
        fronts[0]!,
      )
      return [{
        ...base,
        key: `${mod.id}#0`,
        kind: 'sliding',
        label: 'Раздвижная дверь',
        boxIndexes: withFollowingHandle(boxes, moving),
        travelMm: slidingTravel(mod),
      }]
    }
    const doorCount = fronts.length
    return fronts.map((panel, door) => {
      // У парных дверей ручки сходятся в центре: 0-я слева (петля слева),
      // 1-я справа (петля справа), далее чередуются.
      const hingeSide: -1 | 1 = doorCount > 1 && door % 2 === 1 ? 1 : -1
      return {
        ...base,
        key: `${mod.id}#${door}`,
        kind: 'hinge' as const,
        label: doorCount > 1 ? `Дверь ${door + 1}` : 'Дверь',
        boxIndexes: withFollowingHandle(boxes, panel),
        hingeSide,
        maxAngleDeg: hingeAngle(mod),
      }
    })
  }

  return []
}

/** Все подвижные элементы проекта. */
export function collectOpenings(modules: OpeningModule[]): OpeningSpec[] {
  return modules.flatMap(collectModuleOpenings)
}

/**
 * Применить открытие к визуальным боксам модуля.
 *
 * - `hinge`: поворот вокруг вертикальной оси на ребре петли (угол = open·maxAngle);
 * - `sliding`: сдвиг передней створки вбок на open·travel;
 * - `drawer`: выдвижение вперёд (+z) на open·travel.
 *
 * Возвращает новый массив; при open=0 боксы совпадают с исходными.
 */
export function applyOpening(
  boxes: VisualBox[],
  spec: OpeningSpec,
  open: number,
): PosedBox[] {
  const t = Number.isFinite(open) ? Math.min(Math.max(open, 0), 1) : 0
  const out: PosedBox[] = boxes.map(b => ({ ...b }))
  if (t === 0)
    return out

  if (spec.kind === 'hinge') {
    const panelIdx = spec.boxIndexes[0]
    const panel = panelIdx !== undefined ? boxes[panelIdx] : undefined
    if (!panel)
      return out
    const side = spec.hingeSide ?? -1
    const theta = side * (spec.maxAngleDeg ?? DEFAULT_HINGE_ANGLE) * (Math.PI / 180) * t
    const cos = Math.cos(theta)
    const sin = Math.sin(theta)
    // Ось петли — вертикаль на ребре панели в плоскости полотна.
    // У диагонального фасада полотно уже повёрнуто на baseRot вокруг Y.
    const baseRot = panel.rotationY ?? 0
    const cosB = Math.cos(baseRot)
    const sinB = Math.sin(baseRot)
    const hx = panel.x + side * (panel.width / 2) * cosB
    const hz = panel.z - side * (panel.width / 2) * sinB
    for (const i of spec.boxIndexes) {
      const b = out[i]
      if (!b)
        continue
      const dx = b.x - hx
      const dz = b.z - hz
      b.x = hx + dx * cos + dz * sin
      b.z = hz - dx * sin + dz * cos
      b.rotationY = (b.rotationY ?? 0) + theta
    }
    return out
  }

  const travel = Math.max(spec.travelMm ?? 0, 0) * t
  for (const i of spec.boxIndexes) {
    const b = out[i]
    if (!b)
      continue
    if (spec.kind === 'sliding')
      b.x += travel
    else
      b.z += travel
  }
  return out
}
