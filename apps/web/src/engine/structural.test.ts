import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import {
  maxShelfSpan,
  maxShelfSpanForLoad,
  moduleFastenerPlan,
  SHELF_BASE_LOAD,
  shelfCheckForModule,
  structuralIssuesForProject,
} from './structural'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'base_cabinet',
    name: 'Модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 600, height: 720, depth: 600 },
    parameters: { thickness: 16, backThickness: 3, shelfCount: 1, doorCount: 2 },
    children: [],
    ...overrides,
  }
}

describe('counter depth consistency', () => {
  it('предупреждает о рассогласованных глубинах в ряду единой столешницы', () => {
    const issues = structuralIssuesForProject([
      makeModule({ id: 'a', position: { x: 300, y: 0, z: 0 } }),
      makeModule({ id: 'b', position: { x: 900, y: 0, z: 0 }, dimensions: { width: 600, height: 720, depth: 450 } }),
    ])
    const issue = issues.find(i => i.code === 'counter_depth_mismatch')
    expect(issue).toBeDefined()
    expect(issue!.severity).toBe('warning')
    expect(issue!.message).toContain('глубины')
  })

  it('не предупреждает при одинаковых глубинах', () => {
    const issues = structuralIssuesForProject([
      makeModule({ id: 'a', position: { x: 300, y: 0, z: 0 } }),
      makeModule({ id: 'b', position: { x: 900, y: 0, z: 0 } }),
    ])
    expect(issues.some(i => i.code === 'counter_depth_mismatch')).toBe(false)
  })

  it('не предупреждает для разнесённых модулей', () => {
    const issues = structuralIssuesForProject([
      makeModule({ id: 'a', position: { x: 300, y: 0, z: 0 } }),
      makeModule({ id: 'b', position: { x: 2400, y: 0, z: 0 }, dimensions: { width: 600, height: 720, depth: 450 } }),
    ])
    expect(issues.some(i => i.code === 'counter_depth_mismatch')).toBe(false)
  })
})

describe('maxShelfSpan', () => {
  it('gives 900/1000/1100 mm for 16/18/25 mm ЛДСП at the base load', () => {
    expect(maxShelfSpan(16)).toBe(900)
    expect(maxShelfSpan(18)).toBe(1000)
    expect(maxShelfSpan(25)).toBe(1100)
  })

  it('shortens the span for heavier loads and lengthens for lighter', () => {
    const base = maxShelfSpanForLoad(16, 30)
    expect(base).toBe(900)
    expect(maxShelfSpanForLoad(16, 60)).toBeLessThan(base)
    expect(maxShelfSpanForLoad(25, 10)).toBeGreaterThan(maxShelfSpanForLoad(16, 30))
  })

  it('never divides by zero for a nonsense load', () => {
    expect(Number.isFinite(maxShelfSpanForLoad(16, 0))).toBe(true)
  })
})

describe('moduleFastenerPlan', () => {
  it('counts confirmats per joint depth and shelf pins per shelf', () => {
    // Глубина 600 → round(600/150)=4 конфирмата на соединение × 4 соединения.
    const plan = moduleFastenerPlan(makeModule({ type: 'cabinet', parameters: { thickness: 16, shelfCount: 4 } }))
    expect(plan.confirmats).toBe(16)
    expect(plan.eccentrics).toBe(4) // высокий корпус со съёмными элементами
    expect(plan.shelfPins).toBe(16) // 4 на полку
  })

  it('scales confirmats with depth (2…4 per joint)', () => {
    const shallow = moduleFastenerPlan(makeModule({ dimensions: { width: 300, height: 720, depth: 300 } }))
    expect(shallow.confirmats).toBe(8) // round(300/150)=2 × 4 соединения
    const wide = moduleFastenerPlan(makeModule({ dimensions: { width: 600, height: 720, depth: 900 } }))
    expect(wide.confirmats).toBe(16) // cap at 4 per joint
  })

  it('gives wall cabinets anchors, never fewer than 4', () => {
    const narrow = moduleFastenerPlan(makeModule({ type: 'wall_cabinet', dimensions: { width: 400, height: 720, depth: 350 } }))
    expect(narrow.wallAnchors).toBe(4)
    const wide = moduleFastenerPlan(makeModule({ type: 'wall_cabinet', dimensions: { width: 1600, height: 720, depth: 350 } }))
    expect(wide.wallAnchors).toBe(6) // ceil(1600/500)=3 → capped at 3 points × 2
  })

  it('counts hinges per door by height (2 or 3)', () => {
    const low = moduleFastenerPlan(makeModule({ parameters: { doorCount: 2, thickness: 16, shelfCount: 0 } }))
    expect(low.hinges).toBe(4)
    const tall = moduleFastenerPlan(makeModule({ dimensions: { width: 600, height: 2400, depth: 600 }, parameters: { doorCount: 1, thickness: 16, shelfCount: 0 } }))
    expect(tall.hinges).toBe(3)
  })

  it('counts no hinges for sliding cabinet fronts', () => {
    const sliding = moduleFastenerPlan(makeModule({
      parameters: { doorCount: 2, doorType: 'sliding', thickness: 16, shelfCount: 0 },
    }))
    expect(sliding.hinges).toBe(0)
    expect(sliding.confirmats).toBeGreaterThan(0)
    const hinged = moduleFastenerPlan(makeModule({
      parameters: { doorCount: 2, doorType: 'hinged', thickness: 16, shelfCount: 0 },
    }))
    expect(hinged.hinges).toBe(4)
  })

  it('counts slides for drawer units and cargo', () => {
    const unit = moduleFastenerPlan(makeModule({ type: 'drawer_unit', parameters: { drawerCount: 4, thickness: 16, shelfCount: 0 } }))
    expect(unit.slides).toBe(4)
    const cargo = moduleFastenerPlan(makeModule({ type: 'cargo', parameters: { thickness: 16, shelfCount: 5 } }))
    expect(cargo.slides).toBeGreaterThanOrEqual(1)
  })

  it('returns zeros for appliances and non-carcass types', () => {
    const appliance = moduleFastenerPlan(makeModule({ type: 'appliance' }))
    expect(appliance).toEqual({ confirmats: 0, eccentrics: 0, hinges: 0, slides: 0, shelfPins: 0, wallAnchors: 0 })
  })
})

describe('structuralIssuesForProject', () => {
  it('flags a shelf span beyond the limit for its thickness and load', () => {
    // Внутренний пролёт 1200 − 2×16 = 1168 мм > 900 мм для ЛДСП 16.
    const mod = makeModule({ dimensions: { width: 1200, height: 720, depth: 600 }, parameters: { thickness: 16, shelfCount: 2 } })
    const issues = structuralIssuesForProject([mod])
    expect(issues).toHaveLength(1)
    expect(issues[0]!.code).toBe('shelf_span')
    expect(issues[0]!.message).toContain('1168')
  })

  it('escalates to error when the span is far beyond the limit', () => {
    // 2000 − 32 = 1968 мм > 1.3 × 900.
    const mod = makeModule({ dimensions: { width: 2000, height: 720, depth: 600 }, parameters: { thickness: 16, shelfCount: 2 } })
    expect(structuralIssuesForProject([mod])[0]!.severity).toBe('error')
  })

  it('respects a custom per-shelf load', () => {
    // Лёгкая нагрузка (10 кг/м) удваивает допустимый пролёт — 1168 мм проходит.
    const mod = makeModule({ dimensions: { width: 1200, height: 720, depth: 600 }, parameters: { thickness: 16, shelfCount: 2, shelfLoadKgPerMeter: 10 } })
    expect(structuralIssuesForProject([mod])).toEqual([])
  })

  it('warns about wide wall cabinets', () => {
    const mod = makeModule({ type: 'wall_cabinet', dimensions: { width: 1200, height: 720, depth: 350 }, parameters: { thickness: 16, shelfCount: 1 } })
    const codes = structuralIssuesForProject([mod]).map(i => i.code)
    expect(codes).toContain('wide_wall_cabinet')
  })

  it('is silent for modules without shelves', () => {
    const mod = makeModule({ dimensions: { width: 1200, height: 720, depth: 600 }, parameters: { thickness: 16, shelfCount: 0 } })
    expect(structuralIssuesForProject([mod])).toEqual([])
  })
})

describe('shelfCheckForModule', () => {
  it('reports span, default load and limit for a carcass with shelves', () => {
    const mod = makeModule({ dimensions: { width: 1000, height: 720, depth: 600 }, parameters: { thickness: 18, shelfCount: 1 } })
    const check = shelfCheckForModule(mod)!
    expect(check.spanMm).toBe(964) // 1000 − 2×18
    expect(check.thicknessMm).toBe(18)
    expect(check.loadKgPerMeter).toBe(SHELF_BASE_LOAD) // норматив по умолчанию
    expect(check.limitMm).toBe(maxShelfSpanForLoad(18, SHELF_BASE_LOAD))
  })

  it('uses the per-module load override when set', () => {
    const mod = makeModule({ parameters: { thickness: 16, shelfCount: 2, shelfLoadKgPerMeter: 60 } })
    expect(shelfCheckForModule(mod)!.loadKgPerMeter).toBe(60)
  })

  it('returns null without shelves or for non-carcass types', () => {
    expect(shelfCheckForModule(makeModule({ parameters: { shelfCount: 0, thickness: 16 } }))).toBeNull()
    expect(shelfCheckForModule(makeModule({ type: 'appliance', parameters: { shelfCount: 2 } }))).toBeNull()
    // Свой модуль — свободные панели, стандартная проверка полок не применяется.
    expect(shelfCheckForModule(makeModule({ type: 'custom', parameters: { shelfCount: 2 } }))).toBeNull()
  })
})
