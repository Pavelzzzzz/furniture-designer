import type { Router } from 'vue-router'
import { watch } from 'vue'
import { getLocale, i18n, t } from '@/i18n'

/** Slug публичных SEO-страниц решений (`/welcome/:slug`). */
export const LANDING_PAGE_SLUGS = ['kitchen', 'wardrobe', 'nesting', 'quote'] as const

export type LandingPageSlug = (typeof LANDING_PAGE_SLUGS)[number]

export function isLandingPageSlug(slug: string): slug is LandingPageSlug {
  return (LANDING_PAGE_SLUGS as readonly string[]).includes(slug)
}

export type RobotsDirective = 'index, follow' | 'noindex, nofollow' | 'noindex, follow'

/** Мета-описание страницы для `<head>` (title, description, OG/Twitter, canonical). */
export interface SeoMeta {
  title: string
  description: string
  robots: RobotsDirective
  /** Путь для canonical без origin; `null` — canonical не выводится (404-лендинг). */
  canonicalPath: string | null
  ogType: 'website'
  ogLocale: 'ru_RU' | 'en_US'
}

/** Минимальная форма маршрута, необходимая для построения меты (удобно для тестов). */
export interface SeoRouteLike {
  name?: string | symbol | null
  params?: Record<string, string | string[]>
  path?: string
}

interface RouteSeoDefinition {
  titleKey: string
  descriptionKey: string
  path: string
  robots?: RobotsDirective
}

const EDITOR_SEO: RouteSeoDefinition = {
  titleKey: 'seo.pages.editor.title',
  descriptionKey: 'seo.pages.editor.description',
  path: '/',
}

const APP_ROUTES: Record<string, RouteSeoDefinition> = {
  editor: EDITOR_SEO,
  nesting: {
    titleKey: 'seo.pages.nesting.title',
    descriptionKey: 'seo.pages.nesting.description',
    path: '/nesting',
  },
  hardware: {
    titleKey: 'seo.pages.hardware.title',
    descriptionKey: 'seo.pages.hardware.description',
    path: '/hardware',
  },
  export: {
    titleKey: 'seo.pages.export.title',
    descriptionKey: 'seo.pages.export.description',
    path: '/export',
  },
  community: {
    titleKey: 'seo.pages.community.title',
    descriptionKey: 'seo.pages.community.description',
    path: '/community',
  },
  settings: {
    titleKey: 'seo.pages.settings.title',
    descriptionKey: 'seo.pages.settings.description',
    path: '/settings',
    robots: 'noindex, nofollow',
  },
  admin: {
    titleKey: 'seo.pages.admin.title',
    descriptionKey: 'seo.pages.admin.description',
    path: '/admin',
    robots: 'noindex, nofollow',
  },
  landing: {
    titleKey: 'seo.pages.landing.title',
    descriptionKey: 'seo.pages.landing.description',
    path: '/welcome',
  },
}

function brandTitle(title: string): string {
  return `${title} — ${t('common.appName')}`
}

/** Собрать мета-описание для маршрута по его имени/параметрам и текущей локали. */
export function buildSeoMeta(route: SeoRouteLike): SeoMeta {
  const ogLocale = getLocale() === 'en' ? 'en_US' : 'ru_RU'
  const name = typeof route.name === 'string' ? route.name : ''

  if (name === 'landing-page') {
    const rawSlug = route.params?.slug
    const slug = Array.isArray(rawSlug) ? rawSlug[0] : rawSlug
    if (typeof slug === 'string' && isLandingPageSlug(slug)) {
      return {
        title: brandTitle(t(`landing.pages.${slug}.title`)),
        description: t(`landing.pages.${slug}.lead`),
        robots: 'index, follow',
        canonicalPath: `/welcome/${slug}`,
        ogType: 'website',
        ogLocale,
      }
    }
    return {
      title: brandTitle(t('landing.notFoundTitle')),
      description: t('landing.notFoundText'),
      robots: 'noindex, follow',
      canonicalPath: null,
      ogType: 'website',
      ogLocale,
    }
  }

  const definition = APP_ROUTES[name] ?? EDITOR_SEO
  return {
    title: brandTitle(t(definition.titleKey)),
    description: t(definition.descriptionKey),
    robots: definition.robots ?? 'index, follow',
    canonicalPath: definition.path,
    ogType: 'website',
    ogLocale,
  }
}

function setMetaTag(
  attr: 'name' | 'property',
  key: string,
  content: string | null,
): void {
  const existing = document.head.querySelector<HTMLMetaElement>(
    `meta[${attr}="${key}"]`,
  )
  if (content === null) {
    existing?.remove()
    return
  }
  if (existing) {
    existing.setAttribute('content', content)
    return
  }
  const el = document.createElement('meta')
  el.setAttribute(attr, key)
  el.setAttribute('content', content)
  document.head.appendChild(el)
}

function setCanonical(href: string | null): void {
  const existing = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"]',
  )
  if (href === null) {
    existing?.remove()
    return
  }
  if (existing) {
    existing.setAttribute('href', href)
    return
  }
  const link = document.createElement('link')
  link.setAttribute('rel', 'canonical')
  link.setAttribute('href', href)
  document.head.appendChild(link)
}

/** Применить мету к `<head>` документа, обновляя существующие теги без дублей. */
export function applySeoMeta(meta: SeoMeta, origin?: string): void {
  if (typeof document === 'undefined')
    return
  const base = origin ?? globalThis.location?.origin ?? ''
  const url = meta.canonicalPath === null ? null : `${base}${meta.canonicalPath}`

  document.title = meta.title
  setMetaTag('name', 'description', meta.description)
  setMetaTag('name', 'robots', meta.robots)
  setMetaTag('property', 'og:title', meta.title)
  setMetaTag('property', 'og:description', meta.description)
  setMetaTag('property', 'og:type', meta.ogType)
  setMetaTag('property', 'og:site_name', t('common.appName'))
  setMetaTag('property', 'og:locale', meta.ogLocale)
  setMetaTag('property', 'og:url', url)
  setMetaTag('name', 'twitter:card', 'summary')
  setMetaTag('name', 'twitter:title', meta.title)
  setMetaTag('name', 'twitter:description', meta.description)
  setCanonical(url)
}

/**
 * Регистрирует обновление SEO-меты на каждую навигацию роутера и при смене
 * языка интерфейса. Вызывать до `app.use(router)`, чтобы не пропустить
 * начальный переход.
 */
export function installSeoMeta(router: Router): void {
  router.afterEach((to) => {
    applySeoMeta(buildSeoMeta(to))
  })
  watch(i18n.global.locale, () => {
    const current = router.currentRoute.value
    if (current.name)
      applySeoMeta(buildSeoMeta(current))
  })
}
