import { expect, test } from '@playwright/test'

/**
 * SEO-мета страниц проекта: title, description, Open Graph, Twitter, canonical
 * и robots обновляются при клиентской навигации, для 404-лендинга и при смене
 * языка интерфейса.
 */

test('SEO-мета обновляется на страницах проекта', async ({ page }) => {
  await page.goto('/welcome')
  await expect(page).toHaveTitle('Онлайн-конструктор корпусной мебели — МебельКонструктор')
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /3D-комната/)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow')
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Онлайн-конструктор корпусной мебели — МебельКонструктор')
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'website')
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary')
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', /\/welcome$/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/welcome$/)

  // Клиентская навигация на SEO-страницу решения.
  await page.getByTestId('landing-link-kitchen').click()
  await expect(page).toHaveURL(/\/welcome\/kitchen$/)
  await expect(page).toHaveTitle('Онлайн-конструктор кухни — МебельКонструктор')
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /кухню/)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Онлайн-конструктор кухни — МебельКонструктор')
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', /\/welcome\/kitchen$/)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/welcome\/kitchen$/)

  // Неизвестный slug: noindex и без canonical.
  await page.goto('/welcome/unknown')
  await expect(page).toHaveTitle('Страница не найдена — МебельКонструктор')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow')
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0)

  // Служебная страница настроек закрыта от индексации.
  await page.goto('/settings')
  await expect(page).toHaveTitle('Настройки — МебельКонструктор')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/settings$/)

  // Обычная страница приложения индексируется.
  await page.goto('/community')
  await expect(page).toHaveTitle('Проекты сообщества — МебельКонструктор')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/community$/)
})

test('SEO-мета следует за сменой языка интерфейса', async ({ page }) => {
  await page.goto('/welcome/kitchen')
  await expect(page).toHaveTitle('Онлайн-конструктор кухни — МебельКонструктор')
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'ru_RU')

  await page.getByTestId('locale-select').selectOption('en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle('Online kitchen designer — MebelKonstruktor')
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Design a kitchen/)
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'en_US')
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute('content', 'MebelKonstruktor')
  await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute('content', /Design a kitchen/)
})
