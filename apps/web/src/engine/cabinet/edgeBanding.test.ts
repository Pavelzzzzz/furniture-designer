import { describe, expect, it } from 'vitest'
import { autoEdgeBanding } from './edgeBanding'

const NONE = { top: false, right: false, bottom: false, left: false }
const ALL = { top: true, right: true, bottom: true, left: true }
const FRONT_VERTICAL = { top: false, right: true, bottom: false, left: false }
const FRONT_HORIZONTAL = { top: true, right: false, bottom: false, left: false }

describe('autoEdgeBanding', () => {
  it('назначает кромку корпусным деталям по роли', () => {
    expect(autoEdgeBanding('Боковина')).toEqual(FRONT_VERTICAL)
    expect(autoEdgeBanding('Боковина левая')).toEqual(FRONT_VERTICAL)
    expect(autoEdgeBanding('Верх/Низ')).toEqual(FRONT_HORIZONTAL)
    expect(autoEdgeBanding('Полка 1')).toEqual(FRONT_HORIZONTAL)
    expect(autoEdgeBanding('Корзина 2')).toEqual(FRONT_HORIZONTAL)
    expect(autoEdgeBanding('Дно')).toEqual(FRONT_HORIZONTAL)
    expect(autoEdgeBanding('Крышка')).toEqual(FRONT_HORIZONTAL)
    expect(autoEdgeBanding('Дверь 1')).toEqual(ALL)
    expect(autoEdgeBanding('Фасад')).toEqual(ALL)
  })

  it('не назначает кромку задним стенкам и столешницам', () => {
    expect(autoEdgeBanding('Задняя стенка')).toEqual(NONE)
    expect(autoEdgeBanding('Столешница 1')).toEqual(NONE)
    expect(autoEdgeBanding('Панель')).toEqual(NONE)
    expect(autoEdgeBanding('')).toEqual(NONE)
  })

  it('учитывает особенности деталей ящика', () => {
    expect(autoEdgeBanding('Фасад ящика 1')).toEqual(ALL)
    expect(autoEdgeBanding('Боковина ящика 1')).toEqual(FRONT_HORIZONTAL)
    expect(autoEdgeBanding('Задняя стенка ящика 1')).toEqual(FRONT_HORIZONTAL)
    expect(autoEdgeBanding('Дно ящика 1')).toEqual(NONE)
  })
})
