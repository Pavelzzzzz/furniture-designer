import { expect, type Page, test } from '@playwright/test'

/**
 * Фаза 5 — анимация открытия, коллизии и эргономика.
 *
 * Сценарий 1: подвижные элементы (петлевые двери шкафа, ящики тумбы,
 * раздвижные двери шкафа) появляются в панели «Анимация»; «Открыть всё»/
 * «Закрыть всё» гоняют живые доли открытия через пружинную физику до 100%
 * и обратно.
 *
 * Сценарий 2: два встречных напольных ряда с зазором 600 мм даёт предупреждение
 * эргономики о проходе (норма ≥ 900 мм).
 */

async function newProject(page: Page) {
  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()
  await page.getByTestId('new-project').click()
}

test('анимация: открытие и закрытие подвижных элементов', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await newProject(page)

  // Подвижные элементы: 2 петлевые двери напольного шкафа, 3 ящика тумбы
  // и раздвижная дверь высокого шкафа (параметр prop-doortype).
  await page.getByTestId('sidebar-tab-modules').click()
  await page.getByTestId('palette-add-base_cabinet').click()
  await page.getByTestId('palette-add-drawer_unit').click()
  await page.getByTestId('palette-add-cabinet').click()

  await page.getByTestId('sidebar-tab-tree').click()
  await page.locator('.tree-item').nth(2).click()
  await page.getByTestId('sidebar-tab-properties').click()
  await page.getByTestId('prop-doortype').selectOption('sliding')

  await page.getByTestId('sidebar-tab-animation').click()

  // Слайдеры появились: 2 двери + 3 ящика + 1 раздвижная дверь = 6 элементов.
  const sliders = page.locator('input[data-testid^="opening-slider-"]')
  await expect(sliders).toHaveCount(6)
  await expect(page.getByTestId('openings-empty')).toHaveCount(0)

  // Открыть всё: пружина доводит живые доли до 100%.
  await page.getByTestId('openings-open-all').click()
  const lives = page.locator('span[data-testid^="opening-live-"]')
  await expect(lives).toHaveCount(6)
  // Под нагрузкой rAF может падать до 1–2 FPS, а dt в пружинной симуляции
  // зажата clamp'ом 0.1 с/кадр — анимация идёт медленнее реального времени.
  for (let i = 0; i < 6; i++)
    await expect(lives.nth(i)).toContainText('100%', { timeout: 30_000 })

  // Закрыть всё: доли возвращаются к 0%.
  await page.getByTestId('openings-close-all').click()
  for (let i = 0; i < 6; i++)
    await expect(lives.nth(i)).toContainText('0%', { timeout: 30_000 })

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})

test('эргономика: узкий проход между встречными рядами', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await newProject(page)

  await page.getByTestId('sidebar-tab-modules').click()
  await page.getByTestId('palette-add-base_cabinet').click()
  await page.getByTestId('palette-add-base_cabinet').click()

  // Встречные фронты вдоль Z: ряды поворотами 0°/180°, зазор 600 мм.
  async function place(index: number, x: number, z: number, rotY: number) {
    await page.getByTestId('sidebar-tab-tree').click()
    await page.locator('.tree-item').nth(index).click()
    await page.getByTestId('sidebar-tab-properties').click()
    await page.getByTestId('prop-x').fill(String(x))
    await page.getByTestId('prop-z').fill(String(z))
    await page.getByTestId('prop-roty').fill(String(rotY))
  }
  await place(0, 900, 300, 0)
  await place(1, 900, 1500, 180)

  await page.getByTestId('sidebar-tab-ergonomics').click()
  await expect(page.getByTestId('ergonomics-norms')).toContainText('900')
  const issues = page.getByTestId('ergonomics-issue')
  await expect(issues).toHaveCount(1)
  await expect(issues.first()).toContainText('Проход 600 мм')

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
