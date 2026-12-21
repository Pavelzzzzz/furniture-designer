import type { NestingAlgorithm } from './algorithms'
import type { NestingResult } from './guillotine'
import type { Part } from '@/engine/model/project'

export interface NestingInput {
  parts: Part[]
  sheetWidth: number
  sheetHeight: number
  kerf: number
  allowRotation: boolean
}

/** Стратегия алгоритма раскроя (паттерн Strategy). */
export interface NestingStrategy {
  readonly id: NestingAlgorithm
  nest: (input: NestingInput) => NestingResult
}
