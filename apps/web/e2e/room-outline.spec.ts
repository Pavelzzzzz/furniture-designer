import { expect, test } from '@playwright/test'
import { setRenderMode, startNewProject } from './helpers/kitchen'

/** Произвольный контур помещения: шаблоны, вершины, проёмы по рёбрам и импорт. */
test('своя планировка комнаты: контур, проёмы на рёбрах и импорт', async ({ page }) => {
  test.setTimeout(120_000)
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await startNewProject(page)
  await setRenderMode(page, 'solid')
  await page.getByTestId('sidebar-tab-room').click()

  // Г-образный шаблон: 6 вершин, габариты совпадают с исходной комнатой.
  await page.getByTestId('room-outline-lShape').click()
  await expect(page.getByTestId('room-outline-x-0')).toBeVisible()
  await expect(page.locator('[data-testid^="room-outline-x-"]')).toHaveCount(6)
  await expect(page.getByTestId('room-width')).toHaveValue('5000')
  await expect(page.getByTestId('room-depth')).toHaveValue('4000')

  // Проёмы привязываются к рёбрам контура, а не к сторонам прямоугольника.
  await page.getByTestId('room-add-window').click()
  await page.getByTestId('room-add-door').click()
  await expect(page.getByTestId('window-edge').last()).toBeVisible()
  await expect(page.getByTestId('door-edge')).toBeVisible()
  await page.getByTestId('window-edge').last().selectOption('2')
  await page.getByTestId('door-edge').selectOption('1')

  // Изменение габарита масштабирует контур, сохраняя число вершин.
  await page.getByTestId('room-width').fill('6000')
  await page.getByTestId('room-width').press('Enter')
  await expect(page.getByTestId('room-width')).toHaveValue('6000')
  await expect(page.locator('[data-testid^="room-outline-x-"]')).toHaveCount(6)

  // Импорт планировки из CSV (координаты X,Z в мм).
  await page.getByTestId('room-outline-import').fill('0,0\n7000,0\n7000,3000\n0,3000')
  await page.getByTestId('room-outline-import-apply').click()
  await expect(page.locator('[data-testid^="room-outline-x-"]')).toHaveCount(4)
  await expect(page.getByTestId('room-width')).toHaveValue('7000')
  await expect(page.getByTestId('room-depth')).toHaveValue('3000')

  // Контур и привязка проёмов сохраняются после перезагрузки.
  await page.reload()
  await page.getByTestId('sidebar-tab-room').click()
  await expect(page.locator('[data-testid^="room-outline-x-"]')).toHaveCount(4)
  await expect(page.getByTestId('window-edge').first()).toBeVisible()

  // Возврат к прямоугольной комнате восстанавливает выбор стен.
  await page.getByTestId('room-outline-reset').click()
  await expect(page.locator('[data-testid^="room-outline-x-"]')).toHaveCount(0)
  await expect(page.getByTestId('window-wall').first()).toBeVisible()

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
