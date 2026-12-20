import { expect, test } from '@playwright/test'
import { addAppliances, addModulesFromPalette, placeAll, type Placement, SAVE_SHOTS, screenshot, setRenderMode, startNewProject } from './helpers/kitchen'

/**
 * Витринная кухня: все ключевые типы модулей в одном проекте.
 *
 * Состав: скошенный угловой (45°), классический угловой, тумба с ящиками,
 * два карго, напольные и навесные шкафы, высокий шкаф и полка, мойка и
 * варочная панель из каталога техники.
 * Сборка идёт через UI, детали считаются движком, смета — живым бэкендом.
 * При SHOWCASE_SCREENSHOTS=1 сохраняет скриншоты в docs/showcase/.
 */

/** Техника из каталога: id модели и позиция (высота берётся из элевации). */
const APPLIANCES = [
  // Мойка над напольным шкафом (x=300), борт под столешницей.
  { id: 'franke-amf-7845-1b', x: 300, z: -1250 },
  // Варочная панель над левым рядом (фронты в +X).
  { id: 'bosch-pue611bb1e', x: -1300, z: -100, rotY: 90 },
]

/**
 * План (мм): X вправо, Z вниз, фронты смотрят в +Z (поворот 90° — в +X).
 * Задний ряд вдоль z≈-1400, левый ряд вдоль x≈-1600, угол — слева сзади.
 */
const MODULES: Placement[] = [
  // Скошенный угловой модуль в левом дальнем углу (диагональный фасад в комнату)
  { palette: 'corner_angled', x: -1150, z: -950 },
  // Тумба с тремя ящиками
  { palette: 'drawer_unit', x: -400, z: -1100 },
  // Напольный шкаф под столешницей
  { palette: 'base_cabinet', x: 300, z: -1100 },
  // Карго — узкий выдвижной пенал
  { palette: 'cargo', x: 825, z: -1125 },
  // Высокий шкаф
  { palette: 'cabinet', x: 1350, z: -1100 },
  // Классический угловой модуль в правом конце ряда
  { palette: 'corner_cabinet', x: 2150, z: -1000 },
  // Навесные шкафы над ящиками (600) и напольным (800)
  { palette: 'wall_cabinet', x: -400, y: 1400, z: -1250, width: 600 },
  { palette: 'wall_cabinet', x: 300, y: 1400, z: -1250 },
  // Левый ряд вдоль стены (фронты в +X)
  { palette: 'base_cabinet', x: -1300, z: -100, rotY: 90 },
  { palette: 'base_cabinet', x: -1300, z: 700, rotY: 90 },
  // Второй карго на левом ряду
  { palette: 'cargo', x: -1325, z: 1225, rotY: 90 },
  // Открытая полка над левым рядом
  { palette: 'shelf', x: -1450, y: 1450, z: 300, rotY: 90 },
]

test('витринная кухня: разные модули, раскрой, смета и скриншоты', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1440, height: 900 })

  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await startNewProject(page)
  // Расстановка в лёгком схематичном режиме; фотореализм — только для кадра.
  await setRenderMode(page, 'solid')

  // --- Добавление всех модулей через палитру и техники из каталога ---
  await addModulesFromPalette(page, MODULES)
  await addAppliances(page, APPLIANCES)

  // --- Расстановка во вкладке «Свойства» ---
  const total = MODULES.length + APPLIANCES.length
  await placeAll(page, MODULES, APPLIANCES)

  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(total)
  const treeText = (await page.locator('.tree').textContent()) ?? ''
  for (const label of ['Угловой скошенный', 'Тумба с ящиками', 'Карго', 'Угловой'])
    expect(treeText).toContain(label)

  // --- Материал: дуб для корпуса/фасадов (выразительнее в фотореализме) ---
  // Убираем белый МДФ-фасад из проекта, чтобы фасады взяли выбранный ЛДСП-дуб.
  await page.getByTestId('sidebar-tab-materials').click()
  const mdfRow = page.locator('.panel', { hasText: 'МДФ 16мм под покраску' })
  if (await mdfRow.isVisible()) {
    await mdfRow.getByTitle('Удалить из проекта').click()
  }
  await page.locator('.panel', { hasText: 'ЛДСП 18мм Дуб натуральный' }).click()
  await page.getByTestId('sidebar-tab-tree').click()

  // --- Расчёт деталей ---
  await page.getByTestId('generate-parts').click()

  // --- Скриншот 3D (фотореализм): снимаем выделение кликом по пустому месту ---
  if (SAVE_SHOTS) {
    await setRenderMode(page, 'photoreal')
    await page.locator('.editor-canvas').click({ position: { x: 30, y: 30 } })
    await page.waitForTimeout(1200)
    await screenshot(page, 'kitchen-3d.png')
    await setRenderMode(page, 'solid')
  }

  // --- План 2D в сайдбаре ---
  await page.getByTestId('sidebar-tab-plan').click()
  await expect(page.locator('.plan-wrap')).toBeVisible()
  await page.waitForTimeout(300)
  await screenshot(page, 'kitchen-plan.png')

  // --- Анимация: выдвигаем ящики/карго и распахиваем двери ---
  await page.getByTestId('sidebar-tab-animation').click()
  await expect(page.locator('input[data-testid^="opening-slider-"]').first()).toBeVisible()
  await page.getByTestId('openings-open-all').click()
  const lives = page.locator('span[data-testid^="opening-live-"]')
  const count = await lives.count()
  for (let i = 0; i < count; i++)
    await expect(lives.nth(i)).toContainText('100%', { timeout: 30_000 })
  await page.waitForTimeout(300)
  await screenshot(page, 'kitchen-openings.png')
  await page.getByTestId('openings-close-all').click()
  for (let i = 0; i < count; i++)
    await expect(lives.nth(i)).toContainText('0%', { timeout: 30_000 })

  // --- Раскрой ---
  await page.locator('.main-nav a[href="/nesting"]').click()
  await expect(page).toHaveURL(/\/nesting$/)
  await expect(page.getByTestId('sheet-map').first()).toBeVisible()
  await page.waitForTimeout(400)
  await screenshot(page, 'kitchen-nesting.png')

  // --- Смета из живого бэкенда ---
  await page.locator('.main-nav a[href="/export"]').click()
  await expect(page).toHaveURL(/\/export$/)
  const quote = page.getByTestId('quote-table')
  await expect(quote).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.source-badge')).toBeVisible()
  await expect(page.locator('.fallback-badge')).toHaveCount(0)
  expect(await quote.locator('tbody tr').count()).toBeGreaterThan(0)
  await page.waitForTimeout(400)
  await screenshot(page, 'kitchen-export.png')

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
