/**
 * Мастера-сценарии: быстро собрать типовую компоновку из пресетов
 * (кухня по стене, гардероб в нишу) с расстановкой в габарите комнаты.
 * Чистые функции — результат добавляется в проект одним шагом undo.
 */
import type { Module } from '@/engine/model/project'
import type { RoomConfig, WallSide } from '@/engine/room/room'
import { modulePreset } from '@/engine/cabinet/presets'
import { placeModuleAtWall, wallLength } from '@/engine/room/room'

export type ScenarioId = 'kitchen-wall' | 'wardrobe-niche'

export interface ScenarioModule {
  type: Module['type']
  name: string
  position: { x: number, y: number, z: number }
  rotation: { x: number, y: number, z: number }
  dimensions: { width: number, height: number, depth: number }
  parameters: Record<string, number | string | boolean>
  children: string[]
}

export interface ScenarioMeta {
  id: ScenarioId
  title: string
  icon: string
  description: string
}

export const SCENARIOS: readonly ScenarioMeta[] = [
  {
    id: 'kitchen-wall',
    title: 'Кухня по стене',
    icon: '🍳',
    description: 'Ряд напольных тумб и навесных шкафов вдоль выбранной стены комнаты',
  },
  {
    id: 'wardrobe-niche',
    title: 'Гардероб в нишу',
    icon: '🚪',
    description: 'Шкафы во всю высоту комнаты в нишу вдоль стены',
  },
]

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Собрать модули сценария. Возвращает пустой массив для неизвестного id.
 * Модули ориентированы передом внутрь комнаты (привязка к стене).
 */
export function buildScenario(
  id: ScenarioId,
  room: RoomConfig,
  wall: WallSide = 'back',
): ScenarioModule[] {
  const length = wallLength(room, wall)
  if (id === 'kitchen-wall') {
    const basePreset = modulePreset('base_cabinet')
    const wallPreset = modulePreset('wall_cabinet')
    const total = clamp(Math.floor((length - 200) / basePreset.dimensions.width), 1, 5)
    const usedWidth = basePreset.dimensions.width * total
    const startX = -usedWidth / 2 + basePreset.dimensions.width / 2
    const result: ScenarioModule[] = []
    for (let i = 0; i < total; i++) {
      const base = placeModuleAtWall(
        {
          position: { x: startX + i * basePreset.dimensions.width, y: basePreset.elevation, z: 0 },
          dimensions: { ...basePreset.dimensions },
        },
        wall,
        room,
      )
      result.push({
        type: 'base_cabinet',
        name: `${basePreset.label} ${i + 1}`,
        position: base.position,
        rotation: { x: 0, y: base.rotationY, z: 0 },
        dimensions: { ...basePreset.dimensions },
        parameters: { ...basePreset.parameters },
        children: [],
      })
    }
    const upperCount = total
    const upperStart = -wallPreset.dimensions.width * upperCount / 2
      + wallPreset.dimensions.width / 2
    for (let i = 0; i < upperCount; i++) {
      const placed = placeModuleAtWall(
        {
          position: {
            x: upperStart + i * wallPreset.dimensions.width,
            y: wallPreset.elevation,
            z: 0,
          },
          dimensions: { ...wallPreset.dimensions },
        },
        wall,
        room,
      )
      result.push({
        type: 'wall_cabinet',
        name: `${wallPreset.label} ${i + 1}`,
        position: placed.position,
        rotation: { x: 0, y: placed.rotationY, z: 0 },
        dimensions: { ...wallPreset.dimensions },
        parameters: { ...wallPreset.parameters },
        children: [],
      })
    }
    return result
  }

  if (id === 'wardrobe-niche') {
    const preset = modulePreset('cabinet')
    const width = 600
    const height = clamp(room.height - 100, 1800, 2700)
    const depth = clamp(Math.min(preset.dimensions.depth, room.depth - 400), 400, 700)
    const count = clamp(Math.floor((length - 200) / width), 1, 5)
    const startX = -width * count / 2 + width / 2
    const result: ScenarioModule[] = []
    for (let i = 0; i < count; i++) {
      const placed = placeModuleAtWall(
        {
          position: { x: startX + i * width, y: 0, z: 0 },
          dimensions: { width, height, depth },
        },
        wall,
        room,
      )
      result.push({
        type: 'cabinet',
        name: `${preset.label} ${i + 1}`,
        position: placed.position,
        rotation: { x: 0, y: placed.rotationY, z: 0 },
        dimensions: { width, height, depth },
        parameters: { ...preset.parameters, shelfCount: 5 },
        children: [],
      })
    }
    return result
  }

  return []
}
