import { createI18n } from 'vue-i18n'
import en from './locales/en'
import ru from './locales/ru'

export const SUPPORTED_LOCALES = [
  { code: 'ru', label: 'Русский' },
  { code: 'en', label: 'English' },
] as const

export type AppLocale = typeof SUPPORTED_LOCALES[number]['code']

const STORAGE_KEY = 'furniture-locale'

function readLocale(): AppLocale {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (saved === 'ru' || saved === 'en')
      return saved
  } catch {
    // storage unavailable
  }
  return 'ru'
}

export const i18n = createI18n({
  legacy: false,
  locale: readLocale(),
  fallbackLocale: 'ru',
  messages: { ru, en },
  missingWarn: false,
  fallbackWarn: false,
})

export function getLocale(): AppLocale {
  return i18n.global.locale.value as AppLocale
}

export function setLocale(locale: AppLocale): void {
  i18n.global.locale.value = locale
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, locale)
  } catch {
    // storage unavailable
  }
  if (typeof document !== 'undefined')
    document.documentElement.lang = locale
}

export function t(key: string, params?: Record<string, unknown>): string {
  const translate = i18n.global.t as (key: string, named?: Record<string, unknown>) => string
  return translate(key, params ?? {})
}
