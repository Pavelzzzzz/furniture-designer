import { expect, test } from '@playwright/test'

/**
 * Новые возможности: лендинг, мастера-сценарии, комната/декор, настройки
 * рендера, чертежи, ЧПУ (G-code) и КП/презентация в PDF.
 */

test('лендинг и SEO-страницы ведут в приложение', async ({ page }) => {
  await page.goto('/welcome')
  await expect(page.getByTestId('landing-view')).toBeVisible()
  await expect(page.getByTestId('landing-start')).toBeVisible()
  await page.getByTestId('landing-link-kitchen').click()
  await expect(page).toHaveURL(/\/welcome\/kitchen$/)
  await expect(page.getByTestId('landing-page')).toContainText('Онлайн-конструктор кухни')
  await page.getByRole('link', { name: 'Собрать кухню' }).click()
  await expect(page.locator('.editor-layout')).toBeVisible()
})

test('мастера-сценарии, комната и настройки рендера', async ({ page }) => {
  test.setTimeout(120_000)
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()

  // --- Мастер-сценарий «Кухня по стене»: 5 напольных + 5 навесных ---
  await page.getByTestId('sidebar-tab-modules').click()
  await page.getByTestId('scenario-wall').selectOption('back')
  await page.getByTestId('scenario-kitchen-wall').click()
  await expect(page.locator('.toolbar')).toContainText('Модулей: 10')
  // Один шаг undo убирает весь сценарий.
  await page.locator('button[title="Отменить (Ctrl+Z)"]').click()
  await expect(page.locator('.toolbar')).toContainText('Модулей: 0')

  // Сценарий «Гардероб в нишу».
  await page.getByTestId('scenario-wardrobe-niche').click()
  await expect(page.locator('.toolbar')).toContainText('Модулей: 5')
  await page.locator('.main-nav').getByText('Конструктор').click()

  // --- Комната: проём, светильник, декор и привязка модуля к стене ---
  await page.getByTestId('sidebar-tab-tree').click()
  await page.locator('.tree-item').first().click()
  await page.getByTestId('sidebar-tab-properties').click()
  await page.getByTestId('prop-wall-left').click()
  await expect(page.getByTestId('prop-roty')).toHaveValue('90')

  await page.getByTestId('sidebar-tab-room').click()
  await page.getByTestId('room-add-window').click()
  await page.getByTestId('room-add-spot').click()
  await page.getByTestId('decor-add-plant').first().click()
  await page.getByTestId('room-lighting').selectOption('evening')
  await page.getByTestId('room-floor-style').selectOption('tile')

  // --- Настройки рендера и слои ---
  await page.getByTestId('render-settings-toggle').click()
  await expect(page.getByTestId('render-settings')).toBeVisible()
  await page.getByTestId('render-tone-mapping').selectOption('reinhard')
  await page.getByTestId('render-bloom').check()
  await page.getByTestId('render-wireframe').check()
  await page.getByTestId('layer-decor').uncheck()
  await expect(page.getByTestId('render-bloom')).toBeChecked()
  await page.reload()
  await page.getByTestId('render-settings-toggle').click()
  await expect(page.getByTestId('render-tone-mapping')).toHaveValue('reinhard')
  await expect(page.getByTestId('render-bloom')).toBeChecked()

  // --- Режим «Полёт» и линейка ---
  await page.getByTestId('render-walk').click()
  await expect(page.getByTestId('walk-pad')).toBeVisible()
  await page.getByTestId('render-walk').click()
  await expect(page.getByTestId('walk-pad')).toHaveCount(0)
  await page.getByTestId('render-ruler').click()
  await expect(page.getByTestId('ruler-label')).toContainText('Линейка')
  await page.getByTestId('render-ruler').click()

  // --- Расчёт, чертежи и G-code ---
  await page.getByRole('button', { name: 'Рассчитать детали' }).click()
  await page.locator('.main-nav a[href="/nesting"]').click()
  await page.getByTestId('tab-drawings').click()
  await expect(page.getByTestId('drawings-grid')).toBeVisible()
  await expect(page.locator('[data-testid^="drawing-part-"] svg').first()).toBeVisible()

  const drawingsPdf = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-drawings-pdf').click()
  expect((await drawingsPdf).suggestedFilename()).toMatch(/^drawings-.*\.pdf$/)

  await page.getByTestId('tab-cnc').click()
  await expect(page.getByTestId('gcode-preview')).toContainText('G21')
  await page.getByTestId('gcode-post').selectOption('linuxcnc')
  await expect(page.getByTestId('gcode-contours')).toBeVisible()
  const ncDownload = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-gcode').click()
  expect((await ncDownload).suggestedFilename()).toMatch(/\.nc$/)

  // --- КП клиенту на странице экспорта ---
  await page.locator('.main-nav a[href="/export"]').click()
  await expect(page).toHaveURL(/\/export$/)
  const kpDownload = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-proposal-pdf').click()
  expect((await kpDownload).suggestedFilename()).toMatch(/^kp-.*\.pdf$/)

  // --- Презентация проекта из редактора (использует снимок WebGL) ---
  await page.locator('.main-nav a[href="/"]').click()
  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.editor-layout')).toBeVisible()
  const presDownload = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('render-presentation').click()
  expect((await presDownload).suggestedFilename()).toMatch(/^presentation-.*\.pdf$/)

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
