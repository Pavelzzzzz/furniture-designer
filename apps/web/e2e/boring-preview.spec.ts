import { expect, test } from '@playwright/test'
import { addModulesFromPalette, startNewProject } from './helpers/kitchen'

/**
 * UX вкладки «Присадка»: компактная сетка превью всех типов деталей
 * (включая детали без присадки), детальный просмотр открывается по клику
 * и закрывается клавишей Escape.
 */

test.describe('вкладка «Присадка»: превью и детальный просмотр', () => {
  test.beforeEach(async ({ page }) => {
    await startNewProject(page)
    await addModulesFromPalette(page, [
      { palette: 'base_cabinet', x: 0, z: 0 },
      { palette: 'wall_cabinet', x: 600, z: 0 },
    ])
    await page.getByRole('button', { name: 'Рассчитать детали' }).click()
    await page.locator('.main-nav a[href="/nesting"]').click()
    await page.getByTestId('tab-boring').click()
  })

  test('сетка показывает все типы деталей, включая детали без присадки', async ({ page }) => {
    await expect(page.getByTestId('boring-grid')).toBeVisible()
    // Боковины и двери имеют присадку, полки/верх-низ/задние стенки — нет:
    // все типы деталей видны, а не только «дырявые».
    await expect(page.locator('[data-testid^="boring-part-Боковина"]').first()).toBeVisible()
    await expect(page.locator('[data-testid^="boring-part-Дверь"]').first()).toBeVisible()
    await expect(page.locator('[data-testid^="boring-part-Полка"]').first()).toBeVisible()

    // У карточки детали без присадки — бейдж «без присадки», без SVG-схемы.
    const shelfCard = page.locator('[data-testid^="boring-part-Полка"]').first()
    await expect(shelfCard).toContainText('без присадки')

    // У карточки с присадкой — счётчик отверстий в бейдже.
    const sideCard = page.locator('[data-testid^="boring-part-Боковина"]').first()
    await expect(sideCard.locator('.badge-holes')).toContainText(/\d+ отв\.\/шт/)
    // Превью-схема с отверстиями отрисована (кружки 32-й системы).
    await expect(sideCard.locator('[data-testid="boring-map"] svg circle').first()).toBeVisible()
  })

  test('клик по карточке открывает детальный просмотр, Escape закрывает', async ({ page }) => {
    await expect(page.getByTestId('boring-modal')).toHaveCount(0)

    await page.locator('[data-testid^="boring-part-Дверь"]').first().click()
    const modal = page.getByTestId('boring-modal')
    await expect(modal).toBeVisible()
    await expect(modal).toContainText('Дверь')
    // Детальная схема содержит подписи-легенду чашек петель.
    await expect(modal.locator('svg text', { hasText: 'чашки петель' }).first())
      .toBeVisible()

    // Escape закрывает модальный просмотр.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('boring-modal')).toHaveCount(0)

    // Клик по фону тоже закрывает.
    await page.locator('[data-testid^="boring-part-Дверь"]').first().click()
    await expect(page.getByTestId('boring-modal')).toBeVisible()
    await modal.click({ position: { x: 5, y: 5 } })
    await expect(page.getByTestId('boring-modal')).toHaveCount(0)
  })
})
