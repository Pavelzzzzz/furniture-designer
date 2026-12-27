import { afterEach, beforeEach, describe, expect, it } from 'vitest'
// @vitest-environment happy-dom
import { h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { setLocale, t } from '@/i18n'
import {
  applySeoMeta,
  buildSeoMeta,
  installSeoMeta,
  isLandingPageSlug,
  LANDING_PAGE_SLUGS,
} from './meta'

const APP_ROUTE_PATHS: Record<string, { path: string, noindex?: boolean }> = {
  editor: { path: '/' },
  nesting: { path: '/nesting' },
  hardware: { path: '/hardware' },
  export: { path: '/export' },
  community: { path: '/community' },
  settings: { path: '/settings', noindex: true },
  admin: { path: '/admin', noindex: true },
  landing: { path: '/welcome' },
}

function metaContent(selector: string): string | null {
  return document.head.querySelector(selector)?.getAttribute('content') ?? null
}

function clearSeoHead(): void {
  for (const selector of [
    'meta[name="description"]',
    'meta[name="robots"]',
    'meta[name="twitter:card"]',
    'meta[name="twitter:title"]',
    'meta[name="twitter:description"]',
    'meta[property^="og:"]',
    'link[rel="canonical"]',
  ]) {
    document.head.querySelectorAll(selector).forEach(el => el.remove())
  }
  document.title = ''
}

beforeEach(() => {
  setLocale('ru')
  clearSeoHead()
})

afterEach(() => {
  setLocale('ru')
  clearSeoHead()
})

describe('buildSeoMeta', () => {
  it('строит title, description, canonical и robots для страниц приложения', () => {
    for (const [name, expected] of Object.entries(APP_ROUTE_PATHS)) {
      const meta = buildSeoMeta({ name })
      expect(meta.title).toContain(' — МебельКонструктор')
      expect(meta.description.length).toBeGreaterThan(30)
      expect(meta.description).not.toContain('seo.pages.')
      expect(meta.canonicalPath).toBe(expected.path)
      expect(meta.robots).toBe(expected.noindex ? 'noindex, nofollow' : 'index, follow')
      expect(meta.ogType).toBe('website')
      expect(meta.ogLocale).toBe('ru_RU')
    }
  })

  it('берёт тексты SEO-страниц решений из словаря лендинга', () => {
    for (const slug of LANDING_PAGE_SLUGS) {
      const meta = buildSeoMeta({ name: 'landing-page', params: { slug } })
      expect(meta.title).toBe(`${t(`landing.pages.${slug}.title`)} — МебельКонструктор`)
      expect(meta.description).toBe(t(`landing.pages.${slug}.lead`))
      expect(meta.canonicalPath).toBe(`/welcome/${slug}`)
      expect(meta.robots).toBe('index, follow')
    }
    expect(isLandingPageSlug('kitchen')).toBe(true)
    expect(isLandingPageSlug('unknown')).toBe(false)
  })

  it('неизвестный slug лендинга: noindex и без canonical', () => {
    const meta = buildSeoMeta({ name: 'landing-page', params: { slug: 'unknown' } })
    expect(meta.title).toBe('Страница не найдена — МебельКонструктор')
    expect(meta.description).toBe(t('landing.notFoundText'))
    expect(meta.robots).toBe('noindex, follow')
    expect(meta.canonicalPath).toBeNull()
  })

  it('неизвестный или пустой маршрут откатывается к главной', () => {
    const meta = buildSeoMeta({ name: undefined })
    expect(meta.title).toBe('Онлайн-конструктор корпусной мебели 3D/2D — МебельКонструктор')
    expect(meta.canonicalPath).toBe('/')
    expect(meta.robots).toBe('index, follow')
  })

  it('на английской локали отдаёт en-тексты и og:locale en_US', () => {
    setLocale('en')
    const meta = buildSeoMeta({ name: 'nesting' })
    expect(meta.title).toBe('Panel cutting and drilling — MebelKonstruktor')
    expect(meta.description).toBe(t('seo.pages.nesting.description'))
    expect(meta.ogLocale).toBe('en_US')
  })
})

describe('applySeoMeta', () => {
  it('обновляет title/meta/canonical и не плодит дубли', () => {
    const origin = 'https://example.test'
    applySeoMeta(buildSeoMeta({ name: 'editor' }), origin)
    expect(document.title).toBe('Онлайн-конструктор корпусной мебели 3D/2D — МебельКонструктор')

    applySeoMeta(buildSeoMeta({ name: 'community' }), origin)
    expect(document.title).toBe('Проекты сообщества — МебельКонструктор')
    expect(metaContent('meta[name="description"]')).toBe(t('seo.pages.community.description'))
    expect(metaContent('meta[name="robots"]')).toBe('index, follow')
    expect(metaContent('meta[property="og:title"]')).toBe(document.title)
    expect(metaContent('meta[property="og:description"]')).toBe(t('seo.pages.community.description'))
    expect(metaContent('meta[property="og:type"]')).toBe('website')
    expect(metaContent('meta[property="og:site_name"]')).toBe('МебельКонструктор')
    expect(metaContent('meta[property="og:locale"]')).toBe('ru_RU')
    expect(metaContent('meta[property="og:url"]')).toBe('https://example.test/community')
    expect(metaContent('meta[name="twitter:card"]')).toBe('summary')
    expect(metaContent('meta[name="twitter:title"]')).toBe(document.title)
    expect(metaContent('meta[name="twitter:description"]')).toBe(t('seo.pages.community.description'))
    expect(
      document.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    ).toBe('https://example.test/community')

    const titles = document.head.querySelectorAll('meta[property="og:title"]')
    expect(titles).toHaveLength(1)
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
  })

  it('удаляет canonical и og:url для страницы без canonical', () => {
    applySeoMeta(buildSeoMeta({ name: 'landing' }), 'https://example.test')
    expect(document.head.querySelector('link[rel="canonical"]')).not.toBeNull()
    expect(metaContent('meta[property="og:url"]')).toBe('https://example.test/welcome')

    applySeoMeta(
      buildSeoMeta({ name: 'landing-page', params: { slug: 'missing' } }),
      'https://example.test',
    )
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
    expect(metaContent('meta[property="og:url"]')).toBeNull()
    expect(metaContent('meta[name="robots"]')).toBe('noindex, follow')
  })
})

describe('installSeoMeta', () => {
  const Page = { render: () => h('div') }

  function createTestRouter() {
    return createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'editor', component: Page },
        { path: '/settings', name: 'settings', component: Page },
        { path: '/welcome', name: 'landing', component: Page },
        { path: '/welcome/:slug', name: 'landing-page', component: Page },
      ],
    })
  }

  it('обновляет мету при навигации и смене языка', async () => {
    const router = createTestRouter()
    installSeoMeta(router)

    await router.push('/welcome/kitchen')
    expect(document.title).toBe('Онлайн-конструктор кухни — МебельКонструктор')
    expect(
      document.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
    ).toBe(`${location.origin}/welcome/kitchen`)

    setLocale('en')
    await nextTick()
    expect(document.title).toBe('Online kitchen designer — MebelKonstruktor')
    expect(metaContent('meta[property="og:locale"]')).toBe('en_US')
    expect(metaContent('meta[name="description"]')).toBe(t('landing.pages.kitchen.lead'))
    setLocale('ru')

    await router.push('/settings')
    expect(document.title).toBe('Настройки — МебельКонструктор')
    expect(metaContent('meta[name="robots"]')).toBe('noindex, nofollow')

    await router.push('/welcome/unknown')
    expect(metaContent('meta[name="robots"]')).toBe('noindex, follow')
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
  })
})
