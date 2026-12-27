import { expect, test } from '@playwright/test'

test('app shell mounts from the built bundle', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await page.goto('/')

  await expect(page).toHaveTitle('Онлайн-конструктор корпусной мебели 3D/2D — МебельКонструктор')
  // AppHeader renders client-side: its presence proves the SPA bundle executed
  await expect(page.locator('.app-header')).toBeVisible()
  // Root route (EditorView) mounted without runtime errors
  await expect(page.locator('.editor-layout')).toBeVisible()

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})

test('client-side routing works', async ({ page }) => {
  await page.goto('/')
  await page.locator('.main-nav a[href="/nesting"]').click()
  await expect(page).toHaveURL(/\/nesting$/)
  await expect(page.locator('.app-header')).toBeVisible()
})

test('dark theme keeps form controls readable', async ({ page }) => {
  await page.goto('/settings')
  await page.locator('button[title="Тёмная тема"]').click()
  await expect(page.locator('html')).toHaveClass(/dark/)

  const contrast = await page.locator('.form-input').first().evaluate((el) => {
    const lum = (rgb: number[]) => {
      const [r, g, b] = rgb
        .map(v => v / 255)
        .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const parse = (s: string) =>
      (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
    const cs = getComputedStyle(el)
    const l1 = lum(parse(cs.color))
    const l2 = lum(parse(cs.backgroundColor))
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  })
  expect(contrast).toBeGreaterThan(4.5)
})
