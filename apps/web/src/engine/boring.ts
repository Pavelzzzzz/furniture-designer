/**
 * Фаза 2: расчёт присадки (boring).
 *
 * Используется отраслевой стандарт 32-й системы (system 32, EN 14793):
 * - Ø5 мм отверстия под полкодержатели/шуфлядные направляющие,
 *   первое отверстие — 37 мм от кромки, шаг 32 мм;
 * - чашки петель Ø35 мм, глубина 12.5 мм, центр чашки — 20.5 мм
 *   от кромки фасада (3 мм зазор + радиус 17.5 мм) для накладного фасада;
 * - петли располагаются по 100 мм от верхнего/нижнего края фасада,
 *   средние петли — равномерно между крайними.
 *
 * Роль панели определяется по имени детали (имена задаёт генератор
 * корпусов engine/cabinet/generator.ts):
 * - «Боковина» -> колонна отверстий 32-й системы по высоте;
 * - «Дверь ...» (не раздвижная) -> чашки петель Ø35;
 * - остальные детали (полка, задняя стенка, верх/низ) -> без присадки.
 */

/** Стандарт 32-й системы: шаг, отступ первого отверстия, диаметр. */
export const SYSTEM_32 = {
  pitch: 32,
  firstHole: 37,
  diameter: 5,
} as const

/** Чашка петли (Blum CLIP top и аналоги): диаметр, глубина, отступ центра. */
export const HINGE_CUP = {
  diameter: 35,
  depth: 12.5,
  /** Расстояние от кромки фасада до центра чашки (накладной фасад). */
  edgeDistance: 20.5,
  /** Отступ центра крайних петель от верхнего/нижнего края фасада. */
  endOffset: 100,
} as const

export type BoringHoleKind = 'system32' | 'hinge_cup'

export interface BoringHole {
  /** мм от левого края панели */
  x: number
  /** мм от верхнего края панели */
  y: number
  /** мм */
  diameter: number
  kind: BoringHoleKind
}

export interface BoredPart {
  partId: string
  name: string
  /** Порядковые номера деталей проекта, вошедших в эту карту (объединение по имени). */
  numbers: number[]
  /** мм, ширина панели как на карте раскроя */
  width: number
  /** мм, высота панели */
  height: number
  quantity: number
  holes: BoringHole[]
}

function round1(x: number): number {
  return Math.round(x * 10) / 10
}

/**
 * Позиции отверстий 32-й системы вдоль панели: первое — 37 мм от кромки,
 * далее с шагом 32 мм, пока умещается в длину панели (с отступом 37 мм
 * с обеих сторон).
 */
export function system32Positions(
  panelLength: number,
  pitch: number = SYSTEM_32.pitch,
  first: number = SYSTEM_32.firstHole,
): number[] {
  if (!Number.isFinite(panelLength) || panelLength < 2 * first)
    return []
  const positions: number[] = []
  for (let v = first; v <= panelLength - first + 1e-9; v += pitch)
    positions.push(round1(v))
  return positions
}

/**
 * Позиции чашек петель на фасаде. Крайние петли — по
 * HINGE_CUP.endOffset от верхнего/нижнего края, средние — равномерно.
 * Ось X — HINGE_CUP.edgeDistance от левого края (левые петли).
 */
export function hingeCupPositions(
  doorHeight: number,
  hingesPerDoor: number,
): BoringHole[] {
  if (!Number.isFinite(doorHeight) || hingesPerDoor <= 0)
    return []
  const { edgeDistance, endOffset, diameter } = HINGE_CUP
  const ys: number[] = []
  if (hingesPerDoor === 1) {
    ys.push(round1(doorHeight / 2))
  } else {
    const span = doorHeight - 2 * endOffset
    for (let i = 0; i < hingesPerDoor; i++) {
      const t = hingesPerDoor === 1 ? 0.5 : i / (hingesPerDoor - 1)
      ys.push(round1(Math.min(endOffset + t * Math.max(span, 0), doorHeight)))
    }
  }
  return ys.map(y => ({ x: edgeDistance, y, diameter, kind: 'hinge_cup' as const }))
}

/** Тип роли панели по имени детали. */
export type PartRole = 'side' | 'door' | 'plain'

export function classifyPartRole(name: string): PartRole {
  const n = name.toLowerCase()
  if (n.includes('боковин'))
    return 'side'
  if (n.includes('двер') && !n.includes('раздвиж'))
    return 'door'
  return 'plain'
}

/** Число петель на фасаде: как в hardware/selector — 3 для высоких, иначе 2. */
export function hingesPerDoorForHeight(doorHeight: number): number {
  return doorHeight > 2000 ? 3 : 2
}

/** Схема отверстий одной детали (роль по имени). */
export function holesForPart(width: number, height: number, name: string): BoringHole[] {
  const role = classifyPartRole(name)
  if (role === 'side') {
    // Колонна 32-й системы по высоте боковины, X — от переднего края.
    return system32Positions(height).map(y => ({
      x: SYSTEM_32.firstHole,
      y,
      diameter: SYSTEM_32.diameter,
      kind: 'system32' as const,
    }))
  }
  if (role === 'door') {
    return hingeCupPositions(height, hingesPerDoorForHeight(height))
  }
  return []
}

/**
 * Карты присадки по списку деталей проекта: одна карта на имя детали
 * (учитывает quantity для подсчёта отверстий в смете). Номера деталей
 * проекта собираются в numbers — при объединении одинаковых имён.
 */
export function boringMapsForParts(parts: Array<{ id: string, number: number, name: string, width: number, height: number, quantity: number }>): BoredPart[] {
  const byName = new Map<string, BoredPart>()
  for (const p of parts) {
    const existing = byName.get(p.name)
    if (existing) {
      existing.quantity += p.quantity
      existing.numbers.push(p.number)
      continue
    }
    byName.set(p.name, {
      partId: p.id,
      name: p.name,
      numbers: [p.number],
      width: p.width,
      height: p.height,
      quantity: p.quantity,
      holes: holesForPart(p.width, p.height, p.name),
    })
  }
  return [...byName.values()]
}

/** Общее число отверстий в проекте (для строки услуги boring в смете). */
export function countBoringHoles(
  parts: Array<{ name: string, width: number, height: number, quantity: number }>,
): number {
  let total = 0
  for (const p of parts)
    total += holesForPart(p.width, p.height, p.name).length * p.quantity
  return total
}
