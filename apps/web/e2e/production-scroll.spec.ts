import { expect, test } from '@playwright/test'
import { addModulesFromPalette, startNewProject } from './helpers/kitchen'

/**
 * Регресс прокрутки производственных вкладок: корневой div вью без
 * `overflow` при `.app-main { overflow: hidden }` делал контент
 * «Присадки»/«Раскроя» недостижимым. Playwright скроллит программно,
 * поэтому ассертим метрики прокрутки и видимость последней карточки.
 */

async function addKitchen(page: import('@playwright/test').Page): Promise<void> {
  await startNewProject(page)
  await addModulesFromPalette(page, [
    { palette: 'base_cabinet', x: 0, z: 0 },
    { palette: 'base_cabinet', x: 600, z: 0 },
    { palette: 'wall_cabinet', x: 0, y: 1450, z: 0 },
  ])
  await page.getByRole('button', { name: 'Рассчитать детали' }).click()
  await page.locator('.main-nav a[href="/nesting"]').click()
}

async function expectViewScrollable(page: import('@playwright/test').Page): Promise<void> {
  const view = page.locator('.nesting-view')
  await expect(view).toBeVisible()
  const { sh, ch } = await view.evaluate(el => ({
    sh: el.scrollHeight,
    ch: el.clientHeight,
  }))
  expect(sh, 'контент вью должен быть прокручиваемым').toBeGreaterThan(ch)
}

test('вкладка «Присадка» прокручивается и последняя карточка достижима', async ({ page }) => {
  await addKitchen(page)
  await page.getByTestId('tab-boring').click()
  await expectViewScrollable(page)

  const parts = page.locator('[data-testid^="boring-part-"]')
  await expect(parts.first()).toBeVisible()
  await page.locator('.nesting-view').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect(parts.last()).toBeInViewport()
})

test('вкладка «Раскрой» прокручивается', async ({ page }) => {
  await addKitchen(page)
  await page.getByTestId('tab-nesting').click()
  await expectViewScrollable(page)
})
