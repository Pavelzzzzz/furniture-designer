export type NestingAlgorithm =
  | 'guillotine'
  | 'maxrects-bssf'
  | 'maxrects-bl'
  | 'maxrects-baf'
  | 'maxrects-bl sf'
  | 'guillotine-bssf-sas'
  | 'guillotine-bssf-las'
  | 'guillotine-baf-sas'
  | 'skyline-bl'
  | 'skyline-mwf'

export interface AlgorithmInfo {
  id: NestingAlgorithm
  name: string
  description: string
  category: 'shelf' | 'maxrects' | 'guillotine' | 'skyline'
  supportsRotation: boolean
  avgTimeMs: number
  bestFor: string
}

export const NESTING_ALGORITHMS: AlgorithmInfo[] = [
  {
    id: 'guillotine',
    name: 'Guillotine (Shelf)',
    description: 'Быстрый shelf-based алгоритм. Детали укладываются полками сверху вниз.',
    category: 'shelf',
    supportsRotation: false,
    avgTimeMs: 0.5,
    bestFor: 'Простые прямоугольные детали, MVP',
  },
  {
    id: 'maxrects-bssf',
    name: 'MaxRects BSSF',
    description: 'Best Short Side Fit — минимизирует остаток по короткой стороне.',
    category: 'maxrects',
    supportsRotation: true,
    avgTimeMs: 0.7,
    bestFor: 'Сложные раскладки, максимум утилизации',
  },
  {
    id: 'maxrects-bl',
    name: 'MaxRects BL',
    description: 'Best Long Side Fit — минимизирует остаток по длинной стороне.',
    category: 'maxrects',
    supportsRotation: true,
    avgTimeMs: 0.5,
    bestFor: 'Вытянутые листы',
  },
  {
    id: 'maxrects-baf',
    name: 'MaxRects BAF',
    description: 'Best Area Fit — минимизирует площадь максимального остатка.',
    category: 'maxrects',
    supportsRotation: true,
    avgTimeMs: 0.5,
    bestFor: 'Сбалансированная утилизация',
  },
  {
    id: 'maxrects-bl sf',
    name: 'MaxRects BLSF',
    description: 'Best Long Short Side — комбинация BL и SSF.',
    category: 'maxrects',
    supportsRotation: true,
    avgTimeMs: 0.5,
    bestFor: 'Компромисс между BL и BSSF',
  },
  {
    id: 'guillotine-bssf-sas',
    name: 'Guillotine BSSF-SAS',
    description: 'Shelf Area Split — разрезает полку по площади.',
    category: 'guillotine',
    supportsRotation: true,
    avgTimeMs: 0.5,
    bestFor: 'Стандартные раскрои',
  },
  {
    id: 'guillotine-bssf-las',
    name: 'Guillotine BSSF-LAS',
    description: 'Shelf Length Split — разрезает полку по длине.',
    category: 'guillotine',
    supportsRotation: true,
    avgTimeMs: 0.4,
    bestFor: 'Длинные узкие детали',
  },
  {
    id: 'guillotine-baf-sas',
    name: 'Guillotine BAF-SAS',
    description: 'Best Area Fit + Shelf Area Split.',
    category: 'guillotine',
    supportsRotation: true,
    avgTimeMs: 0.4,
    bestFor: 'Высокая утилизация',
  },
  {
    id: 'skyline-bl',
    name: 'Skyline BL',
    description: 'Bottom-Left skyline — детали укладываются на горизонтальную линию.',
    category: 'skyline',
    supportsRotation: true,
    avgTimeMs: 1.7,
    bestFor: 'Небольшие проекты',
  },
  {
    id: 'skyline-mwf',
    name: 'Skyline MWF',
    description: 'Max Width First — приоритет по ширине.',
    category: 'skyline',
    supportsRotation: true,
    avgTimeMs: 1.5,
    bestFor: 'Широкие листы',
  },
]

export function getAlgorithmInfo(id: NestingAlgorithm): AlgorithmInfo | undefined {
  return NESTING_ALGORITHMS.find(a => a.id === id)
}
