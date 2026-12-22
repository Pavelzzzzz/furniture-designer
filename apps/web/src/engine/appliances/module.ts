import type { ApplianceModel } from './catalog'
import type { Module } from '@/engine/model/project'
import {
  APPLIANCE_ELEVATION,
  applianceBestOffer,
} from './catalog'

/**
 * Превращает модель из каталога в модуль проекта (`type: 'appliance'`).
 *
 * Размещение бесконтактное: новый прибор встаёт справа от самого правого
 * существующего модуля (левый край касается его правого края), элевация —
 * типовая для категории (холодильник на полу, духовка в нише, панель на
 * столешнице, СВЧ на уровне глаз). Позиция потом редактируется в свойствах.
 */
export function applianceToModule(
  model: ApplianceModel,
  existing: readonly Module[] = [],
): Omit<Module, 'id' | 'number'> {
  let rightEdge = 0
  for (const m of existing)
    rightEdge = Math.max(rightEdge, m.position.x + m.dimensions.width / 2)

  return {
    type: 'appliance',
    name: model.name,
    position: {
      x: rightEdge + model.dimensions.width / 2,
      y: APPLIANCE_ELEVATION[model.category],
      z: 0,
    },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { ...model.dimensions },
    parameters: {
      category: model.category,
      applianceId: model.id,
      brand: model.brand,
      modelCode: model.model,
      finish: model.finish,
      price: applianceBestOffer(model)?.price ?? 0,
      currency: applianceBestOffer(model)?.currency ?? 'BYN',
      powerW: model.powerW ?? 0,
    },
    children: [],
  }
}
