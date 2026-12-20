import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import { APPLIANCE_CATALOG, APPLIANCE_CATEGORIES } from '../src/engine/appliances/catalog'

/**
 * Фаза 6 — встроенный каталог бытовой техники.
 *
 * Сценарий 1: каталог с фильтрами по категориям (холодильники, духовые шкафы,
 * варочные панели, микроволновки), две цены магазинов на модель, добавление
 * техники в проект как модулей `appliance` с типовой элевацией и карточкой
 * модели в свойствах; кнопка «Техника» в палитре добавляет духовой шкаф.
 *
 * Сценарий 2: смета с техникой приходит из живого бэкенда (Postgres):
 * строки `appliance:<id>` с предложениями 5element.by и 21vek.by, лучший
 * вариант помечен «лучшая»; CSV-смета выгружается с группой «техника».
 */

const BUILTIN_COUNT = APPLIANCE_CATALOG.length

async function newProject(page: Page) {
  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()
  await page.getByTestId('new-project').click()
}

test('каталог техники: фильтры, добавление в проект и свойства модуля', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await newProject(page)
  await page.getByTestId('sidebar-tab-appliances').click()

  // --- Каталог: все встроенные модели, фильтры по всем категориям ---
  await expect(page.getByTestId('appliance-count'))
    .toContainText(`${BUILTIN_COUNT} из ${BUILTIN_COUNT}`)
  await expect(page.locator('.appliance-card')).toHaveCount(BUILTIN_COUNT)

  for (const category of APPLIANCE_CATEGORIES) {
    await page.getByTestId(`appliance-filter-${category.id}`).click()
    const inCategory = APPLIANCE_CATALOG.filter(m => m.category === category.id).length
    await expect(page.locator('.appliance-card')).toHaveCount(inCategory)
    await expect(page.getByTestId('appliance-count'))
      .toContainText(`${inCategory} из ${BUILTIN_COUNT}`)
  }

  // Фильтр реально скрывает чужие категории.
  await page.getByTestId('appliance-filter-fridge').click()
  await expect(page.getByTestId('appliance-card-samsung-rb34t602eww')).toBeVisible()
  await expect(page.getByTestId('appliance-card-bosch-hbf014br0m')).toHaveCount(0)
  await page.getByTestId('appliance-filter-all').click()
  await expect(page.locator('.appliance-card')).toHaveCount(BUILTIN_COUNT)

  // --- В карточке два предложения магазинов, лучшее помечено ---
  const card = page.getByTestId('appliance-card-bosch-hbf014br0m')
  await expect(card).toContainText('5element.by')
  await expect(card).toContainText('21vek.by')
  await expect(card.locator('.offer-row')).toHaveCount(2)
  const best = card.locator('.offer-row.best')
  await expect(best).toHaveCount(1)
  await expect(best).toContainText('5element.by')
  await expect(best).toContainText('лучшая')
  await expect(best).toContainText('1 399')

  // --- Добавление в проект: 4 прибора разных категорий ---
  await page.getByTestId('appliance-add-samsung-rb34t602eww').click()
  await page.getByTestId('appliance-add-bosch-hbf014br0m').click()
  await page.getByTestId('appliance-add-bosch-pue611bb1e').click()
  await page.getByTestId('appliance-add-samsung-ms23k3513ak').click()

  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(4)

  // --- Свойства: карточка техники и типовая элевация по категории ---
  await page.locator('.tree-item').nth(0).click()
  await page.getByTestId('sidebar-tab-properties').click()
  await expect(page.getByTestId('prop-appliance-info'))
    .toContainText('Холодильник · Samsung RB34T602EWW')
  await expect(page.getByTestId('prop-y')).toHaveValue('0')
  // У техники нет корпусных параметров ЛДСП.
  await expect(page.getByTestId('prop-thickness')).toHaveCount(0)
  await expect(page.getByTestId('prop-doors')).toHaveCount(0)

  const elevations = [
    { index: 1, y: '750', info: 'Духовой шкаф · Bosch HBF014BR0M' },
    { index: 2, y: '850', info: 'Варочная панель · Bosch PUE611BB1E' },
    { index: 3, y: '1350', info: 'Микроволновка · Samsung MS23K3513AK' },
  ]
  for (const e of elevations) {
    await page.getByTestId('sidebar-tab-tree').click()
    await page.locator('.tree-item').nth(e.index).click()
    await page.getByTestId('sidebar-tab-properties').click()
    await expect(page.getByTestId('prop-appliance-info')).toContainText(e.info)
    await expect(page.getByTestId('prop-y')).toHaveValue(e.y)
  }

  // --- Палитра: кнопка «Техника» добавляет духовой шкаф по умолчанию ---
  await page.getByTestId('sidebar-tab-modules').click()
  await page.getByTestId('palette-add-appliance').click()
  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(5)

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})

test('смета техники: цены поставщиков из живого бэкенда, лучший вариант и CSV', async ({ page }) => {
  test.setTimeout(180_000)

  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await newProject(page)
  await page.getByTestId('sidebar-tab-appliances').click()

  // Духовой шкаф Bosch — 2 шт (одинаковые модели суммируются), микроволновка Samsung — 1 шт.
  await page.getByTestId('appliance-add-bosch-hbf014br0m').click()
  await page.getByTestId('appliance-add-bosch-hbf014br0m').click()
  await page.getByTestId('appliance-add-samsung-ms23k3513ak').click()

  await page.locator('.main-nav a[href="/export"]').click()
  await expect(page).toHaveURL(/\/export$/)

  const quoteTable = page.getByTestId('quote-table')
  await expect(quoteTable).toBeVisible({ timeout: 15_000 })
  // Смета должна прийти из Postgres, а не из локального fallback.
  await expect(page.locator('.source-badge')).toBeVisible()
  await expect(page.locator('.fallback-badge')).toHaveCount(0)

  // Две строки техники (2 модели).
  const rows = quoteTable.locator('tr.quote-row')
  await expect(rows).toHaveCount(2)

  // --- Духовой шкаф Bosch: 2 шт, две цены магазинов, лучшее — 5element.by ---
  const ovenRow = rows.filter({ hasText: 'Духовой шкаф Bosch Serie 4 HBF014BR0M (техника)' })
  await expect(ovenRow).toHaveCount(1)
  await expect(ovenRow).toContainText('2 шт')
  await expect(ovenRow.locator('.variant-option')).toHaveCount(2)
  const ovenBest = ovenRow.locator('.variant-option', { hasText: 'лучшая' })
  await expect(ovenBest).toHaveCount(1)
  await expect(ovenBest).toContainText('5element.by')
  await expect(ovenBest).toContainText('1 399')
  await expect(ovenRow.locator('.quote-total')).toContainText('2 798')
  const ovenAlt = ovenRow.locator('.variant-option', { hasText: '21vek.by' })
  await expect(ovenAlt).toContainText('1 449')
  await expect(ovenAlt).not.toContainText('лучшая')

  // --- Микроволновка Samsung: 1 шт, лучшее — 21vek.by (329 против 349) ---
  const microRow = rows.filter({ hasText: 'Микроволновка Samsung MS23K3513AK (техника)' })
  await expect(microRow).toHaveCount(1)
  await expect(microRow).toContainText('1 шт')
  const microBest = microRow.locator('.variant-option', { hasText: 'лучшая' })
  await expect(microBest).toHaveCount(1)
  await expect(microBest).toContainText('21vek.by')
  await expect(microBest).toContainText('329')
  await expect(microRow.locator('.quote-total')).toContainText('329')

  // Итого по лучшим вариантам: 2×1399 + 329 = 3127 BYN.
  await expect(quoteTable.locator('tfoot')).toContainText('3 127')

  // --- CSV-смета: техника отдельной группой ---
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    page.getByRole('button', { name: 'Смета CSV' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('quote.csv')
  const csvPath = await download.path()
  const csv = await readFile(csvPath!, 'utf8')
  expect(csv).toContain(
    'техника;Духовой шкаф Bosch Serie 4 HBF014BR0M;2;;5element.by;1399;2798;да',
  )
  expect(csv).toContain(
    'техника;Духовой шкаф Bosch Serie 4 HBF014BR0M;2;;21vek.by;1449;2898;',
  )
  expect(csv).toContain(
    'техника;Микроволновка Samsung MS23K3513AK;1;;21vek.by;329;329;да',
  )

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
