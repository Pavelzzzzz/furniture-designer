import type { Module } from '@/engine/model/project'
import type { StandardsProvider, StructuralNorms } from '@/engine/standards/provider'
import { buildCounterRuns } from '@/engine/cabinet/counterRuns'
import { doorTypeOf } from '@/engine/cabinet/presets'
import { STATIC_STANDARDS_PROVIDER, STATIC_STRUCTURAL_NORMS } from '@/engine/standards/staticFixtures'
import { paramNum } from '@/utils/params'

/**
 * Конструктор (структурный движок): точные расчёты крепежа по соединениям
 * корпуса и проверки полк на прогиб. Заменяет грубую оценку «8 конфирматов
 * + 4 эксцентрика» в hardware/selector.ts и питает вкладку «Конструктор».
 */

export type IssueSeverity = 'warning' | 'error'

export interface StructuralIssue {
  code: string
  severity: IssueSeverity
  moduleId?: string
  moduleName?: string
  /** Текст для пользователя (русский). */
  message: string
}

/** Точный план крепежа модуля по его соединениям. */
export interface ModuleFasteners {
  confirmats: number // Конфирмат 7×50 — углы корпуса
  eccentrics: number // Экцентрик 15мм — съёмные соединения высоких корпусов
  hinges: number // Петли на фасадах
  slides: number // Направляющие ящиков (по одной паре на ящик)
  shelfPins: number // Полкодержатели под регулируемые полки
  wallAnchors: number // Кронштейны подвеса навесных модулей
}

/**
 * Типы, у которых есть корпус из боковин/дна/крышки. Свободный конструктор
 * ('custom') сюда не входит: панели произвольны и соединения из них вывести
 * нельзя — план крепежа для него будет нулевым до явного задания соединений.
 */
const CARCASS_TYPES = new Set([
  'cabinet',
  'base_cabinet',
  'wall_cabinet',
  'corner_cabinet',
  'corner_angled',
  'drawer_unit',
  'cargo',
])

/** Базовый норматив, на который рассчитаны пределы пролёта (кг/м). */
export const SHELF_BASE_LOAD = STATIC_STRUCTURAL_NORMS.shelfBaseLoadKgPerM

/**
 * Предел пролёта полки для толщины ЛДСП при базовой нагрузке (`norms`).
 * Прогиб ∝ q·L⁴/t³, поэтому допустимый пролёт при другой нагрузке:
 * L = L₀·(q₀/q)^¼ — жёсткость растёт как куб толщины, нагрузка линейна.
 */
export function maxShelfSpan(
  thicknessMm: number,
  norms: StructuralNorms = STATIC_STRUCTURAL_NORMS,
): number {
  const preset = norms.shelfSpanPresets.find(p => thicknessMm >= p.minThicknessMm)
  return preset?.maxSpanMm ?? norms.shelfSpanPresets.at(-1)?.maxSpanMm ?? 900
}

/** Допустимый пролёт полки с учётом фактической нагрузки (кг/м). */
export function maxShelfSpanForLoad(
  thicknessMm: number,
  loadKgPerMeter: number,
  norms: StructuralNorms = STATIC_STRUCTURAL_NORMS,
): number {
  const q = Math.max(loadKgPerMeter, 1)
  return Math.round(
    maxShelfSpan(thicknessMm, norms) * (norms.shelfBaseLoadKgPerM / q) ** 0.25,
  )
}

/** Конфирматов на одно соединение «боковина ↔ крышка/дно» по глубине корпуса. */
function confirmatsPerJoint(depthMm: number): number {
  return Math.min(4, Math.max(2, Math.round(depthMm / 150)))
}

/** Петель на фасад: переиспользуем правило из boring.ts (3 для высоких). */
function hingesForDoorHeight(doorHeightMm: number): number {
  return doorHeightMm > 2000 ? 3 : 2
}

/** Кронштейны подвеса навесного модуля: не меньше 4, больше — при ширине. */
function wallAnchorsFor(widthMm: number): number {
  const points = Math.min(3, Math.max(1, Math.ceil(widthMm / 500)))
  return Math.max(4, points * 2)
}

/** Точный план крепежа одного модуля (нули для техники и дверей). */
export function moduleFastenerPlan(mod: Module): ModuleFasteners {
  const plan: ModuleFasteners = {
    confirmats: 0,
    eccentrics: 0,
    hinges: 0,
    slides: 0,
    shelfPins: 0,
    wallAnchors: 0,
  }

  // Техника и полки-пролёты крепежа по корпусу не имеют.
  if (!CARCASS_TYPES.has(mod.type) && mod.type !== 'door_swing')
    return plan

  if (CARCASS_TYPES.has(mod.type)) {
    // Четыре угловых соединения: крышка и дно с каждой боковиной.
    plan.confirmats = 4 * confirmatsPerJoint(mod.dimensions.depth)
    // Экцентрики — только в высоких корпусах со съёмными элементами (Шкаф, Карго).
    if (mod.type === 'cabinet' || mod.type === 'cargo')
      plan.eccentrics = 4
    const shelves = Math.max(0, paramNum(mod.parameters.shelfCount, 0))
    plan.shelfPins = shelves * 4 // по два полкодержателя на каждый конец полки… с запасом на задние
  }

  if (mod.type === 'wall_cabinet')
    plan.wallAnchors = wallAnchorsFor(mod.dimensions.width)

  const doors = Math.max(0, paramNum(mod.parameters.doorCount, 0))
  const doorLeaves = mod.type === 'door_swing' ? Math.max(doors, 1) : doors
  // Раздвижные фасады ездят по трекам без петель — фурнитура считаться не должна.
  if (doorLeaves > 0 && doorTypeOf(mod.parameters) !== 'sliding')
    plan.hinges = doorLeaves * hingesForDoorHeight(mod.dimensions.height)

  if (mod.type === 'drawer_unit')
    plan.slides = Math.max(1, Math.round(paramNum(mod.parameters.drawerCount, 3)))
  if (mod.type === 'cargo') {
    plan.slides = Math.max(1, Math.round(paramNum(mod.parameters.shelfCount, 4)) // корзина на направляющих
    || 1)
  }

  return plan
}

/** Параметры полки модуля для вкладки «Конструктор» (null — если полки нет). */
export interface ShelfCheck {
  /** Внутренний пролёт между боковинами, мм. */
  spanMm: number
  thicknessMm: number
  /** Фактическая нагрузка кг/м (норматив по типу модуля, если не задана). */
  loadKgPerMeter: number
  /** Допустимый пролёт при этой нагрузке и толщине, мм. */
  limitMm: number
}

/** Проверка полок модуля: пролёт, толщина, нагрузка и допустимый предел. */
export function shelfCheckForModule(
  mod: Module,
  norms: StructuralNorms = STATIC_STRUCTURAL_NORMS,
): ShelfCheck | null {
  const shelves = Math.max(0, paramNum(mod.parameters.shelfCount, 0))
  if (shelves <= 0 || !CARCASS_TYPES.has(mod.type))
    return null

  const thicknessMm = paramNum(mod.parameters.thickness, norms.defaultThicknessMm)
  const loadKgPerMeter = paramNum(
    mod.parameters.shelfLoadKgPerMeter,
    norms.shelfLoadByModuleType[mod.type] ?? norms.shelfBaseLoadKgPerM,
  )
  return {
    spanMm: mod.dimensions.width - 2 * thicknessMm,
    thicknessMm,
    loadKgPerMeter,
    limitMm: maxShelfSpanForLoad(thicknessMm, loadKgPerMeter, norms),
  }
}

/** Проверка одной полки модуля: пролёт между боковинами vs допустимый. */
function shelfSpanIssue(
  mod: Module,
  norms: StructuralNorms = STATIC_STRUCTURAL_NORMS,
): StructuralIssue | null {
  const check = shelfCheckForModule(mod, norms)
  if (!check || check.spanMm <= check.limitMm)
    return null

  const { spanMm: span, thicknessMm: thickness, loadKgPerMeter: load, limitMm: limit } = check
  const severity: IssueSeverity = span > limit * 1.3 ? 'error' : 'warning'
  return {
    code: 'shelf_span',
    severity,
    moduleId: mod.id,
    moduleName: mod.name,
    message: `«${mod.name}»: пролёт полки ${Math.round(span)} мм превышает допустимый `
      + `${limit} мм (ЛДСП ${thickness} мм при ${Math.round(load)} кг/м). `
      + 'Уменьшите ширину, добавьте стойку или увеличьте толщину до 25 мм.',
  }
}

/**
 * Рассогласование глубин в ряду единой столешницы: плита кладётся по
 * максимальной глубине, и у более коротких модулей появляется свес —
 * пользователь должен знать об этом до заказа.
 */
function counterDepthIssues(modules: Module[]): StructuralIssue[] {
  const issues: StructuralIssue[] = []
  for (const run of buildCounterRuns(modules)) {
    if (!run.depthMismatch)
      continue
    const first = modules.find(m => m.id === run.moduleIds[0])
    const depths = run.moduleIds
      .map(id => modules.find(m => m.id === id)?.dimensions.depth)
      .filter((d): d is number => d !== undefined)
    issues.push({
      code: 'counter_depth_mismatch',
      severity: 'warning',
      moduleId: run.moduleIds[0],
      moduleName: first?.name,
      message: `Ряд столешницы «${first?.name ?? run.moduleIds[0]}»: глубины модулей `
        + `различаются (${depths.join(' / ')} мм). `
        + 'Единая плита лёгла по максимальной глубине — у коротких модулей появится свес.',
    })
  }
  return issues
}

/** Все структурные замечания проекта для вкладки «Конструктор». */
export function structuralIssuesForProject(
  modules: Module[],
  standards: StandardsProvider = STATIC_STANDARDS_PROVIDER,
): StructuralIssue[] {
  const norms = standards.structural()
  const issues: StructuralIssue[] = []
  issues.push(...counterDepthIssues(modules))
  for (const mod of modules) {
    const span = shelfSpanIssue(mod, norms)
    if (span)
      issues.push(span)

    // Навесной модуль без запаса по креплению — напоминание о кронштейнах.
    if (mod.type === 'wall_cabinet' && mod.dimensions.width >= 1000) {
      issues.push({
        code: 'wide_wall_cabinet',
        severity: 'warning',
        moduleId: mod.id,
        moduleName: mod.name,
        message: `«${mod.name}»: широкий навесной модуль (${mod.dimensions.width} мм) — `
          + `используйте не менее ${wallAnchorsFor(mod.dimensions.width)} точек подвеса.`,
      })
    }
  }
  return issues
}
