import type { NestingAlgorithm } from './algorithms'
import type { NestingResult } from './guillotine'
import type { NestingStrategy } from './strategy'
import type { Part } from '@/engine/model/project'
import {
  createGuillotineVariantStrategy,
  guillotineStrategy,
} from './guillotine'
import { createMaxRectsStrategy, type MaxRectsHeuristic } from './maxRects'
import { NestingRegistry } from './registry'
import { createSkylineStrategy, type SkylineHeuristic } from './skyline'

export type { NestingResult, PlacedPart, SheetLayout } from './guillotine'
export { NestingRegistry } from './registry'
export type { NestingInput, NestingStrategy } from './strategy'

/**
 * Глобальный реестр стратегий раскроя. Каждый идентификатор из
 * `NESTING_ALGORITHMS` зарегистрирован своей стратегией (Strategy + Registry);
 * новый алгоритм добавляется через `registerNestingStrategy` без правок UI.
 */
export const nestingRegistry = new NestingRegistry()

nestingRegistry.register(guillotineStrategy)
nestingRegistry.register(createGuillotineVariantStrategy('guillotine-bssf-sas', 'area'))
nestingRegistry.register(createGuillotineVariantStrategy('guillotine-bssf-las', 'max-side'))
nestingRegistry.register(createGuillotineVariantStrategy('guillotine-baf-sas', 'area'))

const MAX_RECTS_ALGORITHMS: Array<[NestingAlgorithm, MaxRectsHeuristic]> = [
  ['maxrects-bssf', 'bssf'],
  ['maxrects-bl', 'bl'],
  ['maxrects-baf', 'baf'],
  ['maxrects-bl sf', 'blsf'],
]
for (const [id, heuristic] of MAX_RECTS_ALGORITHMS)
  nestingRegistry.register(createMaxRectsStrategy(id, heuristic))

const SKYLINE_ALGORITHMS: Array<[NestingAlgorithm, SkylineHeuristic]> = [
  ['skyline-bl', 'bl'],
  ['skyline-mwf', 'mwf'],
]
for (const [id, heuristic] of SKYLINE_ALGORITHMS)
  nestingRegistry.register(createSkylineStrategy(id, heuristic))

export function registerNestingStrategy(strategy: NestingStrategy): void {
  nestingRegistry.register(strategy)
}

export function getNestingStrategy(
  id: NestingAlgorithm,
): NestingStrategy | undefined {
  return nestingRegistry.get(id)
}

/**
 * Главная точка раскроя: выбирает зарегистрированную стратегию по id.
 * По умолчанию включён поворот деталей на 90°.
 */
export function nestParts(
  parts: Part[],
  sheetWidth: number,
  sheetHeight: number,
  kerf: number,
  algorithm: NestingAlgorithm,
  allowRotation: boolean = true,
): NestingResult {
  return nestingRegistry.nest(algorithm, {
    parts,
    sheetWidth,
    sheetHeight,
    kerf,
    allowRotation,
  })
}
