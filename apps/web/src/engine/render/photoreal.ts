import type { VisualRole } from '@/engine/cabinet/visuals'
import type { Material } from '@/engine/model/project'

/**
 * PBR-параметры отрисовки одной роли панели в фотореалистичном режиме:
 * цвет, шероховатость, металличность и необходимость текстуры.
 */
export interface PbrParams {
  color: number
  roughness: number
  metalness: number
  /** true — под панель кладётся процедурная текстура (текстура ЛДСП/дерева). */
  textured: boolean
}

/** Цвета по умолчанию для ролей, когда материал проекта не задан. */
const DEFAULT_COLORS: Record<VisualRole, number> = {
  body: 0xD4A574,
  back: 0xBC8F5E,
  front: 0xE3BE96,
  handle: 0x4B5563,
  steel: 0xB8BEC4,
  glass: 0x1A1D21,
  enamel: 0xF2F1EC,
  counter: 0x7E8590,
}

function hexToNumber(color: string | undefined, fallback: number): number {
  if (!color)
    return fallback
  const parsed = Number.parseInt(color.replace('#', ''), 16)
  return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * Шероховатость фасада зависит от типа.material фасада: акрил/стекло —
 * глянец, МДФ — полумат, ЛДСП — матовая кромка.
 */
export function facadeRoughness(material: Material | undefined): number {
  switch (material?.type) {
    case 'acrylic':
      return 0.08
    case 'glass':
      return 0.05
    case 'mdf':
      return 0.45
    default:
      return 0.6
  }
}

/**
 * PBR-параметры конкретной роли панели с учётом материала проекта.
 * material — материал, соответствующий роли (или undefined → дефолты).
 */
export function pbrParamsForRole(
  role: VisualRole,
  material?: Material,
): PbrParams {
  const color = hexToNumber(material?.color, DEFAULT_COLORS[role])
  switch (role) {
    case 'handle':
      // Хромированная ручка: высокое отражение, заметный металл.
      return { color: 0xC6CBD1, roughness: 0.18, metalness: 1.0, textured: false }
    case 'steel':
      // Нержавеющая сталь техники.
      return { color, roughness: 0.22, metalness: 1.0, textured: false }
    case 'glass':
      // Тёмное стекло/стеклокерамика техники: гладкий диэлектрик с бликом.
      return { color, roughness: 0.04, metalness: 0.1, textured: false }
    case 'enamel':
      // Белая эмаль корпусов техники.
      return { color, roughness: 0.28, metalness: 0.04, textured: false }
    case 'counter':
      // Столешница (постформинг/кварц/керамика): гладкая, лёгкий блик, без текстуры ЛДСП.
      return { color, roughness: 0.25, metalness: 0.05, textured: false }
    case 'front':
      // Фасад: чуть более гладкий и «дорогой», чем корпус.
      return { color, roughness: Math.min(0.55, facadeRoughness(material)), metalness: 0.02, textured: true }
    case 'back':
      return { color, roughness: 0.82, metalness: 0, textured: false }
    case 'body':
    default:
      // ЛДСП-корпус: матовая поверхность с текстурой декора.
      return { color, roughness: 0.72, metalness: 0.02, textured: true }
  }
}

/**
 * Материал проекта, применимый к роли.
 * Корпус/спинка берут выбранный ЛДСП (defaultMaterialId) или первый ЛДСП.
 * Фасады берут выделенный фасадный материал (mdf/acrylic/glass); если выбран
 * именно фасадный материал — он приоритетен. Это даёт реалистичный двухтон:
 * корпус одного декора, фасады — другого.
 */
export function materialForRole(
  materials: Material[],
  role: VisualRole,
  defaultMaterialId: string,
  countertopMaterialId = '',
): Material | undefined {
  const byId = materials.find(m => m.id === defaultMaterialId)
  switch (role) {
    case 'front': {
      // Если пользователь выбрал фасадный материал — применяем его.
      if (byId && (byId.type === 'acrylic' || byId.type === 'glass' || byId.type === 'mdf'))
        return byId
      const facades = materials.filter(
        m => m.type === 'acrylic' || m.type === 'glass' || m.type === 'mdf',
      )
      if (facades[0])
        return facades[0]
      // Нет отдельного фасадного материала — берём выбранный/любой листовой.
      if (byId && byId.type !== 'edge' && byId.type !== 'countertop')
        return byId
      return materials.find(m => m.type === 'ldsp')
    }
    case 'handle':
    case 'steel':
    case 'glass':
    case 'enamel':
      return undefined // ручки и корпуса техники — собственные материалы
    case 'counter': {
      // Столешница берёт выбранный материал типа countertop или первый из проекта.
      const selectedCountertop = materials.find(
        m => m.id === countertopMaterialId && m.type === 'countertop',
      )
      if (selectedCountertop)
        return selectedCountertop
      if (byId?.type === 'countertop')
        return byId
      return materials.find(m => m.type === 'countertop')
    }
    case 'body':
    case 'back':
    default:
      if (byId?.type === 'ldsp')
        return byId
      return materials.find(m => m.type === 'ldsp')
  }
}

/** Палитра интерьера: стены, пол-паркет, цоколь, окно. */
export interface InteriorTheme {
  wall: number
  floor: number
  windowLight: number
  /** Интенсивность «оконного» направленного света. */
  sunIntensity: number
}

export function defaultInteriorTheme(): InteriorTheme {
  return {
    wall: 0xF1EDE4,
    floor: 0xB08968,
    windowLight: 0xFFF6E0,
    sunIntensity: 1.6,
  }
}
