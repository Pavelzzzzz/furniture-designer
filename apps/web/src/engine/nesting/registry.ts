import type { NestingAlgorithm } from './algorithms'
import type { NestingResult } from './guillotine'
import type { NestingInput, NestingStrategy } from './strategy'

/** Реестр стратегий раскроя по идентификатору алгоритма. */
export class NestingRegistry {
  private readonly strategies = new Map<NestingAlgorithm, NestingStrategy>()

  register(strategy: NestingStrategy): this {
    this.strategies.set(strategy.id, strategy)
    return this
  }

  get(id: NestingAlgorithm): NestingStrategy | undefined {
    return this.strategies.get(id)
  }

  has(id: NestingAlgorithm): boolean {
    return this.strategies.has(id)
  }

  ids(): NestingAlgorithm[] {
    return [...this.strategies.keys()]
  }

  nest(id: NestingAlgorithm, input: NestingInput): NestingResult {
    const strategy = this.strategies.get(id)
    if (!strategy)
      throw new Error(`Неизвестный алгоритм раскроя: ${id}`)
    return strategy.nest(input)
  }
}
