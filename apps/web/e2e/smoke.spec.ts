import { expect, test } from '@playwright/test'

test('app shell mounts from the built bundle', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await page.goto('/')

  await expect(page).toHaveTitle('Furniture Designer')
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
