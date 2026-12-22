import type { StandardsProvider } from './provider'
import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { checkErgonomics } from '@/engine/ergonomics'
import { shelfCheckForModule, structuralIssuesForProject } from '@/engine/structural'
import {
  createKbStandardsProvider,
  standardsNormsFromKb,
} from './kbBackend'
import {
  createStaticFixturesStandardsProvider,
  STATIC_ERGONOMICS_NORMS,
  STATIC_STANDARDS_PROVIDER,
  STATIC_STRUCTURAL_NORMS,
} from './staticFixtures'

function makeModule(overrides: Partial<Module> = {}): Module {
  return {
    id: 'mod-1',
    number: 1,
    type: 'base_cabinet',
    name: 'Модуль',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 1000, height: 720, depth: 600 },
    parameters: { thickness: 16, backThickness: 3, shelfCount: 1, doorCount: 2 },
    children: [],
    ...overrides,
  }
}

const WIDE_NORMS: StandardsProvider = {
  structural: () => ({
    shelfBaseLoadKgPerM: 30,
    shelfLoadByModuleType: { base_cabinet: 30 },
    shelfSpanPresets: [{ minThicknessMm: 0, maxSpanMm: 1200 }],
    defaultThicknessMm: 16,
  }),
  ergonomics: () => ({
    worktopMinMm: 700,
    worktopMaxMm: 750,
    passageMinMm: 1300,
  }),
}

describe('staticFixtures StandardsProvider', () => {
  it('returns current normative values', () => {
    const provider = createStaticFixturesStandardsProvider()
    expect(provider).toBe(STATIC_STANDARDS_PROVIDER)
    expect(provider.structural()).toBe(STATIC_STRUCTURAL_NORMS)
    expect(provider.ergonomics()).toBe(STATIC_ERGONOMICS_NORMS)
    expect(provider.structural().shelfBaseLoadKgPerM).toBe(30)
    expect(provider.ergonomics().worktopMinMm).toBe(850)
    expect(provider.ergonomics().worktopMaxMm).toBe(910)
    expect(provider.ergonomics().passageMinMm).toBe(900)
  })
})

describe('standards injection into engine checks', () => {
  it('structuralIssuesForProject uses injected shelf span norms', () => {
    const mod = makeModule()
    expect(
      structuralIssuesForProject([mod]).some(i => i.code === 'shelf_span'),
    ).toBe(true)
    expect(
      structuralIssuesForProject([mod], WIDE_NORMS).some(i => i.code === 'shelf_span'),
    ).toBe(false)
  })

  it('shelfCheckForModule uses injected default thickness and load by type', () => {
    const check = shelfCheckForModule(
      makeModule({ parameters: { shelfCount: 1 } }),
      {
        shelfBaseLoadKgPerM: 20,
        shelfLoadByModuleType: { base_cabinet: 60 },
        shelfSpanPresets: [{ minThicknessMm: 20, maxSpanMm: 500 }, { minThicknessMm: 0, maxSpanMm: 800 }],
        defaultThicknessMm: 20,
      },
    )
    expect(check).not.toBeNull()
    expect(check!.thicknessMm).toBe(20)
    expect(check!.loadKgPerMeter).toBe(60)
    // Пролёт 1000-2*20=960; при нагрузке 60 кг/м предел缩放 < 800.
    expect(check!.limitMm).toBeLessThan(800)
  })

  it('checkErgonomics uses injected worktop and passage norms', () => {
    const mod = makeModule()
    expect(
      checkErgonomics([mod], {}, WIDE_NORMS).some(i => i.id.startsWith('worktop:')),
    ).toBe(false)
    // При дефолтных нормах высота 720 мм — предупреждение.
    expect(
      checkErgonomics([mod]).some(i => i.id.startsWith('worktop:')),
    ).toBe(true)

    const row = (id: string, z: number, rotY: number) =>
      makeModule({
        id,
        type: 'cabinet',
        name: `Ряд ${id}`,
        position: { x: 0, y: 0, z },
        rotation: { x: 0, y: rotY, z: 0 },
        dimensions: { width: 600, height: 2000, depth: 400 },
      })
    // Зазор 1200 мм: проходит дефолт (900), но не WIDE_NORMS (1300).
    const modules = [row('a', 0, 0), row('b', 1600, 180)]
    expect(
      checkErgonomics(modules).some(i => i.id.startsWith('passage:')),
    ).toBe(false)
    expect(
      checkErgonomics(modules, {}, WIDE_NORMS).some(i => i.id.startsWith('passage:')),
    ).toBe(true)
  })
})

describe('kbBackend StandardsProvider', () => {
  const dto = {
    shelf_base_load_kg_m: 25,
    shelf_load_by_module_type: { base_cabinet: 35 },
    shelf_span_presets: [
      { min_thickness_mm: 0, max_span_mm: 700 },
      { min_thickness_mm: 18, max_span_mm: 950 },
      { min_thickness_mm: 25, max_span_mm: 1050 },
    ],
    default_thickness_mm: 18,
    worktop_min_mm: 800,
    worktop_max_mm: 900,
    passage_min_mm: 1000,
  }

  it('maps DTO and sorts span presets from thick to thin', () => {
    const norms = standardsNormsFromKb(dto)
    expect(norms.structural).toEqual({
      shelfBaseLoadKgPerM: 25,
      shelfLoadByModuleType: { base_cabinet: 35 },
      shelfSpanPresets: [
        { minThicknessMm: 25, maxSpanMm: 1050 },
        { minThicknessMm: 18, maxSpanMm: 950 },
        { minThicknessMm: 0, maxSpanMm: 700 },
      ],
      defaultThicknessMm: 18,
    })
    expect(norms.ergonomics).toEqual({
      worktopMinMm: 800,
      worktopMaxMm: 900,
      passageMinMm: 1000,
    })
  })

  it('throws until a kb snapshot is loaded (no fallback)', () => {
    const provider = createKbStandardsProvider()
    expect(() => provider.structural()).toThrow('Нормы базы знаний не загружены')
    expect(() => provider.ergonomics()).toThrow('Нормы базы знаний не загружены')

    provider.setSnapshot(dto)
    expect(provider.structural().defaultThicknessMm).toBe(18)
    expect(provider.ergonomics().passageMinMm).toBe(1000)
  })
})
