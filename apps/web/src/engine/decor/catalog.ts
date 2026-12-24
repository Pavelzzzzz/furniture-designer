/**
 * Каталог декора для сцены: предметы для масштаба и «обжитости» интерьера.
 * Декор не входит в детали/смету — это только визуальные объекты проекта.
 */

export type DecorKind = 'plant' | 'vase' | 'board' | 'kettle' | 'bowl'

export interface DecorModel {
  kind: DecorKind
  name: string
  icon: string
  /** Габариты предмета, мм (ширина × высота × глубина). */
  size: { width: number, height: number, depth: number }
}

export const DECOR_CATALOG: readonly DecorModel[] = [
  { kind: 'plant', name: 'Растение', icon: '🪴', size: { width: 260, height: 420, depth: 260 } },
  { kind: 'vase', name: 'Ваза', icon: '🏺', size: { width: 160, height: 320, depth: 160 } },
  { kind: 'board', name: 'Разделочная доска', icon: '🪵', size: { width: 380, height: 40, depth: 260 } },
  { kind: 'kettle', name: 'Чайник', icon: '🫖', size: { width: 200, height: 240, depth: 200 } },
  { kind: 'bowl', name: 'Миска с фруктами', icon: '🍎', size: { width: 300, height: 160, depth: 300 } },
]

export function decorModel(kind: string): DecorModel | undefined {
  return DECOR_CATALOG.find(d => d.kind === kind)
}

export function isDecorKind(value: unknown): value is DecorKind {
  return typeof value === 'string' && DECOR_CATALOG.some(d => d.kind === value)
}
