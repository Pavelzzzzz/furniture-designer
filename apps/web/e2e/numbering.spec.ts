import { expect, test } from '@playwright/test'
import { addModulesFromPalette, startNewProject } from './helpers/kitchen'

/**
 * Нумерация модулей и деталей: бейджи «М{n}» в дереве конструктора,
 * перенумерация после удаления, номера деталей «№{n}» в расрое и присадке.
 */

test('конструктор: модули получают номера М1..МN и перенумеровываются после удаления', async ({ page }) => {
  test.setTimeout(60_000)
  await startNewProject(page)
  await addModulesFromPalette(page, [
    { palette: 'base_cabinet', x: 0, z: 0 },
    { palette: 'wall_cabinet', x: 600, z: 0 },
  ])

  await page.getByTestId('sidebar-tab-tree').click()
  const items = page.locator('.tree-item')
  await expect(items).toHaveCount(2)

  // Каждый модуль получает собственный номер в порядке добавления.
  const badges = page.locator('.tree-number')
  await expect(badges.nth(0)).toHaveText('М1')
  await expect(badges.nth(1)).toHaveText('М2')

  // Удаление первого модуля: оставшийся перенумеровывается в М1.
  await items.nth(0).hover()
  await items.nth(0).locator('.tree-del').click()
  await expect(items).toHaveCount(1)
  await expect(page.locator('.tree-number')).toHaveText('М1')
})

test('раскрой и присадка показывают номера деталей №{n}', async ({ page }) => {
  test.setTimeout(120_000)
  await startNewProject(page)
  await addModulesFromPalette(page, [
    { palette: 'base_cabinet', x: 0, z: 0 },
    { palette: 'wall_cabinet', x: 600, z: 0 },
  ])
  await page.getByRole('button', { name: 'Рассчитать детали' }).click()
  await page.locator('.main-nav a[href="/nesting"]').click()

  // Раскрой: карта листа содержит подписи деталей с номерами «№1...».
  const sheetMap = page.getByTestId('sheet-map').first()
  await expect(sheetMap.locator('svg text', { hasText: '№1' }).first()).toBeVisible()

  // Присадка: заголовок карточки детали начинается с номеров проекта.
  await page.getByTestId('tab-boring').click()
  const sideCard = page.locator('[data-testid="boring-part-Боковина"]').first()
  await expect(sideCard.locator('.boring-card-head span').first()).toContainText(/№[\d, ]+/)
  // Детали с одинаковым именем объединены: номер одна карта, список номеров.
  const head = await sideCard.locator('.boring-card-head span').first().textContent()
  expect(head).toMatch(/^№\d+(, \d+)* Боковина$/)
})
