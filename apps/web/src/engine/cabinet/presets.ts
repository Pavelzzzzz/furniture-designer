import type { Module } from '@/stores/project'

export type ModuleType = Module['type']

export interface ModuleDimensions {
  width: number
  height: number
  depth: number
}

export interface ModulePreset {
  type: ModuleType
  label: string
  icon: string
  /** Default bounding-box dimensions (mm). */
  dimensions: ModuleDimensions
  /** Elevation of the module bottom above the floor (mm). */
  elevation: number
  parameters: Record<string, number | string | boolean>
}

/**
 * Default shape and parameters for every module type in the palette.
 * Dimensions are in millimetres; position.y is the elevation of the module bottom.
 */
export const MODULE_PRESETS: readonly ModulePreset[] = [
  {
    type: 'cabinet',
    label: 'Шкаф',
    icon: '📦',
    dimensions: { width: 800, height: 2400, depth: 600 },
    elevation: 0,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 4,
      doorCount: 2,
    },
  },
  {
    type: 'base_cabinet',
    label: 'Напольный',
    icon: '🗄️',
    dimensions: { width: 800, height: 850, depth: 600 },
    elevation: 0,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 1,
      doorCount: 2,
    },
  },
  {
    type: 'wall_cabinet',
    label: 'Навесной',
    icon: '📐',
    dimensions: { width: 800, height: 700, depth: 300 },
    elevation: 1400,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 2,
      doorCount: 2,
    },
  },
  {
    type: 'corner_cabinet',
    label: 'Угловой',
    icon: '📐',
    dimensions: { width: 800, height: 850, depth: 800 },
    elevation: 0,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 1,
      doorCount: 1,
    },
  },
  {
    type: 'corner_angled',
    label: 'Угловой скошенный',
    icon: '🔺',
    dimensions: { width: 900, height: 850, depth: 900 },
    elevation: 0,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 1,
      doorCount: 1,
      chamfer: 500,
    },
  },
  {
    type: 'drawer',
    label: 'Ящик',
    icon: '🗃️',
    dimensions: { width: 600, height: 200, depth: 500 },
    elevation: 0,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 0,
      doorCount: 0,
    },
  },
  {
    type: 'drawer_unit',
    label: 'Тумба с ящиками',
    icon: '🧰',
    dimensions: { width: 600, height: 850, depth: 600 },
    elevation: 0,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 0,
      doorCount: 0,
      drawerCount: 3,
    },
  },
  {
    type: 'cargo',
    label: 'Карго',
    icon: '🧺',
    dimensions: { width: 250, height: 2100, depth: 600 },
    elevation: 0,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 4,
      doorCount: 1,
    },
  },
  {
    type: 'shelf',
    label: 'Полка',
    icon: '📏',
    dimensions: { width: 800, height: 18, depth: 300 },
    elevation: 0,
    parameters: {
      thickness: 18,
      backThickness: 0,
      shelfCount: 0,
      doorCount: 0,
    },
  },
  {
    type: 'door_swing',
    label: 'Дверь распашная',
    icon: '🚪',
    dimensions: { width: 600, height: 2000, depth: 20 },
    elevation: 0,
    parameters: {
      thickness: 18,
      backThickness: 0,
      shelfCount: 0,
      doorCount: 0,
    },
  },
  {
    type: 'door_sliding',
    label: 'Дверь раздвижная',
    icon: '🚪',
    dimensions: { width: 1200, height: 2400, depth: 40 },
    elevation: 0,
    parameters: {
      thickness: 18,
      backThickness: 0,
      shelfCount: 0,
      doorCount: 0,
    },
  },
  {
    type: 'custom',
    label: 'Свой модуль',
    icon: '🧩',
    dimensions: { width: 700, height: 900, depth: 600 },
    elevation: 0,
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 0,
      doorCount: 0,
    },
  },
  {
    type: 'appliance',
    label: 'Техника',
    icon: '🔌',
    dimensions: { width: 594, height: 595, depth: 570 },
    elevation: 750,
    parameters: {
      category: 'oven',
      applianceId: 'bosch-hbf014br0m',
      finish: 'black',
      thickness: 0,
      backThickness: 0,
      shelfCount: 0,
      doorCount: 0,
    },
  },
]

const PRESETS_BY_TYPE = new Map<string, ModulePreset>(
  MODULE_PRESETS.map(p => [p.type, p]),
)

const FALLBACK_PRESET: ModulePreset = {
  type: 'cabinet',
  label: 'Модуль',
  icon: '📦',
  dimensions: { width: 800, height: 2400, depth: 600 },
  elevation: 0,
  parameters: { thickness: 16, backThickness: 3, shelfCount: 0, doorCount: 0 },
}

/** Look up the preset for a module type; unknown/legacy types get a neutral fallback. */
export function modulePreset(type: string): ModulePreset {
  return PRESETS_BY_TYPE.get(type) ?? FALLBACK_PRESET
}
