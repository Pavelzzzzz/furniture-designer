import type {
  ErgonomicsNorms,
  StandardsNorms,
  StandardsProvider,
  StructuralNorms,
} from './provider'

/**
 * DTO нормативов из базы знаний (backend `/api/kb/standards`).
 * Контракт фиксируется заранее под `feature/standards-kb`; до появления
 * таблицы/эндпоинта рантайм использует адаптер `staticFixtures`.
 */
export interface KbStandardsDto {
  shelf_base_load_kg_m: number
  shelf_load_by_module_type: Record<string, number>
  shelf_span_presets: Array<{ min_thickness_mm: number, max_span_mm: number }>
  default_thickness_mm: number
  worktop_min_mm: number
  worktop_max_mm: number
  passage_min_mm: number
}

export function standardsNormsFromKb(dto: KbStandardsDto): StandardsNorms {
  const structural: StructuralNorms = {
    shelfBaseLoadKgPerM: dto.shelf_base_load_kg_m,
    shelfLoadByModuleType: { ...dto.shelf_load_by_module_type },
    shelfSpanPresets: [...dto.shelf_span_presets]
      .map(p => ({
        minThicknessMm: p.min_thickness_mm,
        maxSpanMm: p.max_span_mm,
      }))
      .sort((a, b) => b.minThicknessMm - a.minThicknessMm),
    defaultThicknessMm: dto.default_thickness_mm,
  }
  const ergonomics: ErgonomicsNorms = {
    worktopMinMm: dto.worktop_min_mm,
    worktopMaxMm: dto.worktop_max_mm,
    passageMinMm: dto.passage_min_mm,
  }
  return { structural, ergonomics }
}

/**
 * Адаптер нормативов из базы знаний. Без локального fallback: до загрузки
 * снимка обращение к нормам — ошибка (UI должен использовать загруженный БД
 * адаптер после `feature/standards-kb`).
 */
export class KbStandardsProvider implements StandardsProvider {
  private norms: StandardsNorms | null = null

  setSnapshot(dto: KbStandardsDto): void {
    this.norms = standardsNormsFromKb(dto)
  }

  structural(): StructuralNorms {
    if (!this.norms)
      throw new Error('Нормы базы знаний не загружены')
    return this.norms.structural
  }

  ergonomics(): ErgonomicsNorms {
    if (!this.norms)
      throw new Error('Нормы базы знаний не загружены')
    return this.norms.ergonomics
  }
}

export function createKbStandardsProvider(): KbStandardsProvider {
  return new KbStandardsProvider()
}
