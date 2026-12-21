/**
 * Порт нормативов предметной области (конструктив и эргономика).
 * Движок и UI читают нормы через `StandardsProvider`; значения приходят
 * из адаптера (сейчас `staticFixtures`, далее — база знаний).
 */
export interface StructuralNorms {
  /** Базовый норматив нагрузки полки, кг/м (посылочная нагрузка). */
  shelfBaseLoadKgPerM: number
  /** Нормативная нагрузка по типу корпусного модуля, кг/м. */
  shelfLoadByModuleType: Readonly<Record<string, number>>
  /**
   * Пороги допустимого пролёта полки по толщине ЛДСП при базовой нагрузке:
   * берётся первый порог с `minThicknessMm <= толщина`.
   */
  shelfSpanPresets: ReadonlyArray<{ minThicknessMm: number, maxSpanMm: number }>
  /** Толщина ЛДСП по умолчанию, мм. */
  defaultThicknessMm: number
}

export interface ErgonomicsNorms {
  /** Высота рабочей поверхности (верх напольного корпуса), мм. */
  worktopMinMm: number
  worktopMaxMm: number
  /** Минимальная ширина прохода между встречными фронтами, мм. */
  passageMinMm: number
}

export interface StandardsNorms {
  structural: StructuralNorms
  ergonomics: ErgonomicsNorms
}

export interface StandardsProvider {
  structural: () => StructuralNorms
  ergonomics: () => ErgonomicsNorms
}
