import { expect, test } from '@playwright/test'
import { startNewProject } from './helpers/kitchen'

/**
 * Валидация габаритов модуля: допустимы только целые миллиметры 10–6000.
 * Некорректный черновик не попадает в модель (инлайн-ошибка), а на blur/change
 * значение округляется и ограничивается диапазоном.
 */
test('валидация размеров модуля: ошибки ввода и приведение к 10–6000 мм', async ({ page }) => {
  test.setTimeout(60_000)
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await startNewProject(page)
  await page.getByTestId('sidebar-tab-modules').click()
  await page.getByTestId('palette-add-base_cabinet').click()
  await page.getByTestId('sidebar-tab-tree').click()
  await page.locator('.tree-item').first().click()
  await page.getByTestId('sidebar-tab-properties').click()

  const width = page.getByTestId('prop-width')
  const error = page.getByTestId('prop-width-error')
  await expect(width).toHaveValue('800')
  await expect(error).toHaveCount(0)

  // 5 мм — меньше минимума: инлайн-ошибка, aria-invalid.
  await width.fill('5')
  await expect(error).toBeVisible()
  await expect(error).toContainText('10')
  await expect(width).toHaveAttribute('aria-invalid', 'true')

  // 99999 мм — больше максимума: та же ошибка.
  await width.fill('99999')
  await expect(error).toBeVisible()

  // 12.5 — не целое число.
  await width.fill('12.5')
  await expect(error).toBeVisible()

  // Blur приводит значение к допустимому: 12.5 → 13 мм, ошибка снята.
  await width.blur()
  await expect(error).toHaveCount(0)
  await expect(width).toHaveValue('13')
  await expect(width).not.toHaveAttribute('aria-invalid', 'true')

  // Нижняя граница: 0 → 10.
  await width.fill('0')
  await expect(error).toBeVisible()
  await width.blur()
  await expect(error).toHaveCount(0)
  await expect(width).toHaveValue('10')

  // Верхняя граница: 99999 → 6000.
  await width.fill('99999')
  await width.blur()
  await expect(error).toHaveCount(0)
  await expect(width).toHaveValue('6000')

  // После корректного размера расчёт деталей доступен и даёт результат.
  await width.fill('1200')
  await width.blur()
  await expect(error).toHaveCount(0)
  await expect(page.getByTestId('generate-parts-toolbar')).toBeEnabled()
  await page.getByTestId('sidebar-tab-tree').click()
  const treeDims = page.locator('.tree-dims').first()
  await expect(treeDims).toContainText('1200×')
  await expect(page.getByTestId('generate-parts')).toBeEnabled()
  await page.getByTestId('generate-parts').click()
  await expect(page.locator('.toolbar')).toContainText(/Деталей: [1-9]\d*/)

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
