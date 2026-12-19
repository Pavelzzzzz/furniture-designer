import { expect, type Page, test } from '@playwright/test'

/**
 * Фаза 3 — эталонный сценарий: П-образная кухня максимальной сложности.
 *
 * Собирается через UI с нового (пустого) проекта:
 *  - 16 модулей добавляются кнопками палитры;
 *  - позиция и поворот задаются во вкладке «Свойства» (X/Y/Z, Поворот Y);
 *  - «Рассчитать детали» строит раскрой и присадку;
 *  - /nesting показывает карты листов и присадки;
 *  - /export получает смету из живого Rust-бэкенда (Postgres) и выгружает файлы.
 *
 * Планировка (мм, план: X вправо, Z вниз; поворот Y: 0/90/270):
 *
 *   задняя стенка  z≈0..600:  угол | напольный ×3 | высокий шкаф
 *   левая стенка   x≈0..600:  напольный ×2 (поворот 90°)
 *   правая стенка  x≈3200..3800: напольный ×2 (поворот 270°) + угол
 *   навесные ×2 над столешницей, шуфляный модуль, полка, 2 дверных полотна.
 */

interface Placement {
  x: number
  y?: number
  z: number
  rotY?: number
}

/** Порядок вставки = порядок в дереве модулей. */
const MODULES: { palette: string, count: number }[] = [
  { palette: 'corner_cabinet', count: 1 }, // 1. угол задний левый
  { palette: 'base_cabinet', count: 7 }, // 2–8. напольные (3 задн., 2 лево, 2 право)
  { palette: 'cabinet', count: 1 }, // 9. высокий шкаф
  { palette: 'wall_cabinet', count: 2 }, // 10–11. навесные
  { palette: 'drawer', count: 1 }, // 12. шуфляный модуль
  { palette: 'shelf', count: 1 }, // 13. полка
  { palette: 'door_swing', count: 1 }, // 14. распашная дверь
  { palette: 'door_sliding', count: 1 }, // 15. раздвижная дверь
  { palette: 'corner_cabinet', count: 1 }, // 16. угол передний правый
]

/** Позиции 16 модулей в порядке вставки (центр модуля, мм). */
const PLACEMENTS: Placement[] = [
  // 1. Угол задний левый (800×800 в плане): x 0–800, z 0–800
  { x: 400, z: 400 },
  // 2–4. Напольные задней стенки (поворот 0), центр z=300 (глубина 600)
  { x: 1200, z: 300 },
  { x: 2000, z: 300 },
  { x: 2800, z: 300 },
  // 5–6. Напольные левой стенки (поворот 90°): ширина вдоль Z
  { x: 300, z: 1200, rotY: 90 },
  { x: 300, z: 2000, rotY: 90 },
  // 7–8. Напольные правой стенки (поворот 270°)
  { x: 3500, z: 1200, rotY: 270 },
  { x: 3500, z: 2000, rotY: 270 },
  // 9. Высокий шкаф задней стенки
  { x: 3400, z: 300 },
  // 10–11. Навесные над столешницей (элевация 1400, глубина 300)
  { x: 1600, y: 1400, z: 150 },
  { x: 2400, y: 1400, z: 150 },
  // 12. Шуфляный модуль на столешнице заднего ряда
  { x: 2800, y: 850, z: 300 },
  // 13. Полка на левой стенке
  { x: 300, y: 1300, z: 1600, rotY: 90 },
  // 14–15. Дверные полотна у открытого (переднего) края
  { x: 1200, z: 2900 },
  { x: 2200, z: 2900 },
  // 16. Угол передний правый
  { x: 3400, z: 2800 },
]

async function addAllModules(page: Page) {
  for (const group of MODULES) {
    const button = page.getByTestId(`palette-add-${group.palette}`)
    for (let i = 0; i < group.count; i++)
      await button.click()
  }
}

async function setModulePlacement(page: Page, index: number, p: Placement) {
  // Выбор модуля в дереве (порядок вставки = порядок в дереве).
  await page.getByTestId('sidebar-tab-tree').click()
  await page.locator('.tree-item').nth(index).click()
  await page.getByTestId('sidebar-tab-properties').click()
  await page.getByTestId('prop-x').fill(String(p.x))
  await page.getByTestId('prop-z').fill(String(p.z))
  await page.getByTestId('prop-y').fill(String(p.y ?? 0))
  await page.getByTestId('prop-roty').fill(String(p.rotY ?? 0))
}

async function numericStat(page: Page, testId: string): Promise<number> {
  const text = (await page.getByTestId(testId).textContent()) ?? ''
  const value = Number(text.replace(/[^\d.-]/g, ''))
  expect(Number.isFinite(value), `${testId}: "${text}"`).toBe(true)
  return value
}

test('П-образная кухня: сборка через UI, расчёт и экспорт производства', async ({ page }) => {
  test.setTimeout(180_000)

  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  // --- Старт с нового проекта ---
  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()
  await page.getByTestId('new-project').click()

  // --- Добавление 16 модулей через палитру ---
  await page.getByTestId('sidebar-tab-modules').click()
  await addAllModules(page)
  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(MODULES.reduce((n, g) => n + g.count, 0))

  // --- П-образная раскладка через вкладку «Свойства» ---
  for (let i = 0; i < PLACEMENTS.length; i++)
    await setModulePlacement(page, i, PLACEMENTS[i])

  // --- Расчёт деталей ---
  await page.getByTestId('sidebar-tab-tree').click()
  await page.getByTestId('generate-parts').click()
  await expect(page.locator('.tree-item')).toHaveCount(16)

  // --- Карты производства: раскрой ---
  await page.locator('.main-nav a[href="/nesting"]').click()
  await expect(page).toHaveURL(/\/nesting$/)

  const sheets = await numericStat(page, 'stat-sheets')
  expect(sheets, 'листов должно быть ≥ 1').toBeGreaterThanOrEqual(1)
  await expect(page.getByTestId('sheet-map').first()).toBeVisible()

  const waste = await numericStat(page, 'stat-waste')
  expect(waste, 'отход должен считаться').toBeGreaterThanOrEqual(0)

  // --- Карты производства: присадка ---
  await page.getByTestId('tab-boring').click()
  const holes = await numericStat(page, 'stat-holes')
  expect(holes, 'отверстия присадки должны считаться').toBeGreaterThan(0)
  await expect(page.getByTestId('boring-map').first()).toBeVisible()
  await expect(page.getByTestId('stat-boring-cost')).toContainText(/\d/)

  // --- Экспорт: смета из живого бэкенда ---
  await page.locator('.main-nav a[href="/export"]').click()
  await expect(page).toHaveURL(/\/export$/)

  const quoteTable = page.getByTestId('quote-table')
  await expect(quoteTable).toBeVisible({ timeout: 15_000 })
  // Цены должны приходить из Postgres, а не из локального fallback.
  await expect(page.locator('.source-badge')).toBeVisible()
  await expect(page.locator('.fallback-badge')).toHaveCount(0)
  expect(await quoteTable.locator('tbody tr').count()).toBeGreaterThan(0)

  // --- Загрузка файлов производства ---
  const downloads: string[] = []
  async function grabDownload(buttonText: string, cardIndex: number) {
    const card = page.locator('.export-card').nth(cardIndex)
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20_000 }),
      card.getByRole('button', { name: buttonText }).click(),
    ])
    downloads.push(download.suggestedFilename())
  }

  await grabDownload('Скачать CSV', 0) // раскрой
  await grabDownload('Скачать DXF', 1) // чертёж
  await grabDownload('Скачать GLB', 3) // 3D-модель

  // Смета CSV (кнопка в шапке панели сметы)
  const [quoteDownload] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    page.getByRole('button', { name: 'Смета CSV' }).click(),
  ])
  downloads.push(quoteDownload.suggestedFilename())

  expect(downloads).toEqual(['parts.csv', 'parts.dxf', 'furniture.glb', 'quote.csv'])

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})

test('смета П-образной кухни считается бэкендом с реальными поставщиками', async ({ page }) => {
  test.setTimeout(180_000)

  // Быстрая сборка упрощённой П-образной конфигурации (6 модулей).
  await page.goto('/')
  await page.getByTestId('new-project').click()
  await page.getByTestId('sidebar-tab-modules').click()
  for (const type of ['base_cabinet', 'base_cabinet', 'corner_cabinet', 'base_cabinet', 'base_cabinet', 'cabinet'])
    await page.getByTestId(`palette-add-${type}`).click()

  await page.getByTestId('sidebar-tab-tree').click()
  await page.getByTestId('generate-parts').click()

  await page.locator('.main-nav a[href="/export"]').click()
  const quoteTable = page.getByTestId('quote-table')
  await expect(quoteTable).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.source-badge')).toBeVisible()

  // В смете есть позиции материалов и услуг (распил/кромка/присадка).
  const text = (await quoteTable.textContent()) ?? ''
  expect(text).toMatch(/материал/i)
  expect(text).toMatch(/распил|услуга/i)
})
