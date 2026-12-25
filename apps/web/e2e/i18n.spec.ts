import { expect, test } from '@playwright/test'

/**
 * i18n: дефолтная локаль ru (русские строки дословны), переключение на en,
 * персистентность выбора языка после перезагрузки и возврат на ru.
 */

test('смена языка интерфейса: ru → en → ru', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()

  // Дефолт — русский: строки дословно совпадают с текущими русскими текстами.
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  await expect(page.getByTestId('locale-select')).toHaveValue('ru')
  await expect(page.locator('.toolbar')).toContainText('Модулей: 0')
  await expect(page.locator('.main-nav').getByText('Конструктор')).toBeVisible()

  // Переключение на английский меняет строки интерфейса.
  await page.getByTestId('locale-select').selectOption('en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByTestId('locale-select')).toHaveValue('en')
  await expect(page.locator('.toolbar')).toContainText('Modules: 0')
  await expect(page.locator('.main-nav').getByText('Designer')).toBeVisible()

  // Выбор языка сохраняется (localStorage) и выживает после перезагрузки.
  await page.reload()
  await expect(page.locator('.app-header')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByTestId('locale-select')).toHaveValue('en')
  await expect(page.locator('.toolbar')).toContainText('Modules: 0')

  // Возврат на русский восстанавливает дословные русские строки.
  await page.getByTestId('locale-select').selectOption('ru')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  await expect(page.locator('.toolbar')).toContainText('Модулей: 0')
  await expect(page.locator('.main-nav').getByText('Конструктор')).toBeVisible()
})
