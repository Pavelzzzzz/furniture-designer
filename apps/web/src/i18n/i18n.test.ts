// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { getLocale, i18n, setLocale, SUPPORTED_LOCALES, t } from '.'
import en from './locales/en'
import ru from './locales/ru'

/** Мок localStorage: в тестовой среде happy-dom его нет (см. конвенцию AppliancePanel.test.ts). */
function createStorageMock(): Storage {
  const map = new Map<string, string>()
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value))
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size
    },
  }
}

let storage: Storage

beforeAll(() => {
  storage = createStorageMock()
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  })
})

/** Плоское множество путей к листьям словаря (для проверки паритета ключей). */
function keyPaths(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null
      ? keyPaths(v as Record<string, unknown>, `${prefix}${k}.`)
      : [`${prefix}${k}`],
  )
}

afterEach(() => {
  // Тесты работают с синглтоном i18n — возвращаем дефолтную локаль,
  // чтобы состояние не протекало между тестами.
  setLocale('ru')
  globalThis.localStorage?.removeItem('furniture-locale')
})

describe('словари ru/en', () => {
  it('поддерживаются ровно ru и en', () => {
    expect(SUPPORTED_LOCALES.map(l => l.code)).toEqual(['ru', 'en'])
  })

  it('ключи ru и en совпадают до последнего вложенного', () => {
    const ruKeys = keyPaths(ru).sort()
    const enKeys = keyPaths(en).sort()
    expect(enKeys).toEqual(ruKeys)
  })

  it('все значения — непустые строки', () => {
    for (const dict of [ru, en]) {
      for (const path of keyPaths(dict)) {
        let node = dict as Record<string, unknown>
        for (const part of path.split('.'))
          node = node[part] as Record<string, unknown>
        expect(typeof node).toBe('string')
        expect((node as unknown as string).length).toBeGreaterThan(0)
      }
    }
  })
})

describe('переключение локали', () => {
  it('по умолчанию русская локаль и дословные русские тексты', () => {
    expect(getLocale()).toBe('ru')
    expect(t('common.appName')).toBe('МебельКонструктор')
    expect(t('community.openInEditor')).toBe('Открыть в редакторе')
    expect(t('nesting.toastNoResult')).toBe('Нет результата раскроя для экспорта')
    expect(t('nesting.downloadDrawings')).toBe('Скачать чертежи (PDF)')
  })

  it('setLocale переключает вывод t() и обновляет <html lang>', () => {
    setLocale('en')
    expect(getLocale()).toBe('en')
    expect(t('common.appName')).toBe('MebelKonstruktor')
    expect(t('community.openInEditor')).toBe('Open in designer')
    expect(document.documentElement.lang).toBe('en')
    setLocale('ru')
    expect(t('common.appName')).toBe('МебельКонструктор')
    expect(document.documentElement.lang).toBe('ru')
  })

  it('сохраняет выбранную локаль в localStorage и восстанавливает её при новом импорте', async () => {
    setLocale('en')
    expect(storage.getItem('furniture-locale')).toBe('en')
    // readLocale() вызывается при импорте модуля: свежий импорт должен
    // подхватить сохранённую локаль.
    storage.setItem('furniture-locale', 'en')
    vi.resetModules()
    const fresh = await import('./index')
    expect(fresh.getLocale()).toBe('en')
    storage.setItem('furniture-locale', 'ru')
    vi.resetModules()
    const freshRu = await import('./index')
    expect(freshRu.getLocale()).toBe('ru')
    vi.resetModules()
  })

  it('реактивно обновляет компоненты через i18n.global.locale', () => {
    // Компонентные тесты монтируются без плагина, но обёртка t() читает
    // реактивный locale, поэтому смена локали видна сразу.
    expect(i18n.global.locale.value).toBe('ru')
    setLocale('en')
    expect(i18n.global.locale.value).toBe('en')
  })
})

describe('подстановка параметров', () => {
  it('интерполирует {n} в обеих локалях', () => {
    setLocale('ru')
    expect(t('toolbar.modulesCount', { n: 10 })).toBe('Модулей: 10')
    setLocale('en')
    expect(t('toolbar.modulesCount', { n: 10 })).toBe('Modules: 10')
  })

  it('подставляет именованные параметры', () => {
    setLocale('ru')
    expect(t('community.updatedAt', { date: '01.01.2026' })).toBe('Обновлён 01.01.2026')
    setLocale('en')
    expect(t('community.updatedAt', { date: '01.01.2026' })).toBe('Updated 01.01.2026')
  })
})
