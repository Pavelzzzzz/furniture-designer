import type {
  ErgonomicsNorms,
  StandardsProvider,
  StructuralNorms,
} from './provider'

/** Статические нормативы (текущие значения до появления норм в БД). */
export const STATIC_STRUCTURAL_NORMS: StructuralNorms = {
  shelfBaseLoadKgPerM: 30,
  shelfLoadByModuleType: {
    cabinet: 30, // посуда
    base_cabinet: 30,
    wall_cabinet: 25,
    corner_cabinet: 30,
    corner_angled: 30,
    cargo: 15, // корзины лёгкие
  },
  shelfSpanPresets: [
    { minThicknessMm: 25, maxSpanMm: 1100 },
    { minThicknessMm: 18, maxSpanMm: 1000 },
    { minThicknessMm: 0, maxSpanMm: 900 },
  ],
  defaultThicknessMm: 16,
}

export const STATIC_ERGONOMICS_NORMS: ErgonomicsNorms = {
  worktopMinMm: 850,
  worktopMaxMm: 910,
  passageMinMm: 900,
}

/** Адаптер нормативов на статических фикстурах (runtime по умолчанию). */
export const STATIC_STANDARDS_PROVIDER: StandardsProvider = {
  structural: () => STATIC_STRUCTURAL_NORMS,
  ergonomics: () => STATIC_ERGONOMICS_NORMS,
}

export function createStaticFixturesStandardsProvider(): StandardsProvider {
  return STATIC_STANDARDS_PROVIDER
}
