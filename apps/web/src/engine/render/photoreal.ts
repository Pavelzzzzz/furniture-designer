import type { VisualRole } from '@/engine/cabinet/visuals'
import type { Material } from '@/stores/project'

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
    case 'steel':
      // Металл: ручки/профили и корпуса техники — металлическая шероховатость.
      return { color, roughness: role === 'steel' ? 0.28 : 0.35, metalness: 1.0, textured: false }
    case 'glass':
      // Тёмное стекло/стеклокерамика техники: гладкий диэлектрик.
      return { color, roughness: 0.06, metalness: 0.15, textured: false }
    case 'enamel':
      // Белая эмаль корпусов техники.
      return { color, roughness: 0.35, metalness: 0.05, textured: false }
    case 'front':
      return { color, roughness: facadeRoughness(material), metalness: 0, textured: true }
    case 'back':
      return { color, roughness: 0.75, metalness: 0, textured: false }
    case 'body':
    default:
      // ЛДСП-корпус: матовая поверхность с текстурой decorate.
      return { color, roughness: 0.65, metalness: 0, textured: true }
  }
}

/**
 * Материал проекта, применимый к роли: фасады берут материал типа
 * facade/acrylic/glass/mdf из секции фасадов, корпус — материал ЛДСП
 * (предпочтительно defaultMaterialId).
 */
export function materialForRole(
  materials: Material[],
  role: VisualRole,
  defaultMaterialId: string,
): Material | undefined {
  const byId = materials.find(m => m.id === defaultMaterialId)
  switch (role) {
    case 'front': {
      const facades = materials.filter(
        m => m.type === 'acrylic' || m.type === 'glass' || m.type === 'mdf',
      )
      return facades[0] ?? byId
    }
    case 'handle':
    case 'steel':
    case 'glass':
    case 'enamel':
      return undefined // ручки и корпуса техники — собственные материалы, материал проекта не нужен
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
