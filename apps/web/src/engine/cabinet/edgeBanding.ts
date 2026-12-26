/**
 * Автоматическая раскладка кромки по роли детали.
 *
 * В проекте нет ручного редактора кромки, поэтому генератор проставляет
 * флаги по назначению панели (роль определяется по имени детали — тем же
 * соглашением, что и присадка/раскрой):
 * - боковины корпуса: передний вертикальный торец (`right`);
 * - горизонтальные панели (верх/низ, полки, корзины, дно, крышка):
 *   передний горизонтальный торец (`top`);
 * - фасады и двери: все четыре стороны;
 * - у ящиков: фасад — все стороны, боковина и задняя стенка — верх,
 *   дно — без кромки;
 * - задние стенки и столешницы (постформинг) — без кромки.
 */
export interface EdgeBandingFlags {
  top: boolean
  right: boolean
  bottom: boolean
  left: boolean
}

const NONE: EdgeBandingFlags = { top: false, right: false, bottom: false, left: false }
const ALL: EdgeBandingFlags = { top: true, right: true, bottom: true, left: true }
// Передний торец боковины: в соглашении генератора width=глубина, height=высота.
const FRONT_VERTICAL: EdgeBandingFlags = { top: false, right: true, bottom: false, left: false }
// Передний торец горизонтальной панели: width — вдоль ширины модуля.
const FRONT_HORIZONTAL: EdgeBandingFlags = { top: true, right: false, bottom: false, left: false }

function flags(edge: EdgeBandingFlags): EdgeBandingFlags {
  return { ...edge }
}

/** Кромка детали по её роли (определяется по имени). */
export function autoEdgeBanding(partName: string): EdgeBandingFlags {
  const n = partName.trim().toLowerCase()
  if (!n)
    return flags(NONE)

  // Столешницы — постформинг, кромка ПВХ на них не назначается.
  if (n.includes('столешниц'))
    return flags(NONE)

  // Ящики: у фасада все стороны, у боковины/задней стенки — верхняя грань,
  // дно остаётся без кромки.
  if (n.includes('ящик')) {
    if (n.includes('фасад'))
      return flags(ALL)
    if (n.includes('боковин') || n.includes('задн'))
      return flags(FRONT_HORIZONTAL)
    return flags(NONE)
  }

  if (n.includes('фасад') || n.startsWith('двер'))
    return flags(ALL)

  if (n.includes('боковин'))
    return flags(FRONT_VERTICAL)

  if (
    n.includes('полк')
    || n.includes('корзин')
    || n.startsWith('верх')
    || n.includes('низ')
    || n.includes('дно')
    || n.includes('крышк')
  ) {
    return flags(FRONT_HORIZONTAL)
  }

  if (n.includes('задн'))
    return flags(NONE)

  return flags(NONE)
}
