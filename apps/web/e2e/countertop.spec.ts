import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { placeModule, setRenderMode, startNewProject } from './helpers/kitchen'

/**
 * Столешницы: выбор материала, размера плиты и поставщика через UI,
 * попадание плит в раскрой/CSV и строка столешницы с вариантами поставщиков
 * в смете живого бэкенда.
 *
 * Каталог и прайс-лист загружаются из Postgres; количество поставщиков и
 * ассортимент не хардкодим — проверяем инварианты и выбранный в UI вариант.
 */
test('столешница: размер плиты, поставщик, раскрой и смета бэкенда', async ({ page }) => {
  test.setTimeout(180_000)

  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await startNewProject(page)
  await setRenderMode(page, 'solid')

  // Два примыкающих напольных шкафа 800×850×600 → единый ряд 1600×600.
  await page.getByTestId('sidebar-tab-modules').click()
  await page.getByTestId('palette-add-base_cabinet').click()
  await page.getByTestId('palette-add-base_cabinet').click()
  await placeModule(page, 0, { palette: 'base_cabinet', x: 400, z: 0 })
  await placeModule(page, 1, { palette: 'base_cabinet', x: 1200, z: 0 })

  // --- Панель материалов: столешница проекта и прайс поставщиков ---
  await page.getByTestId('sidebar-tab-materials').click()
  const config = page.getByTestId('countertop-config')
  await expect(config).toBeVisible()

  const materialSelect = page.getByTestId('countertop-material-select')
  await expect(materialSelect.locator('option:checked')).toContainText('постформинг')

  // Прайс-бук с бэкенда загружен: у выбранного по умолчанию постформинга
  // есть цена поставщика из БД.
  const supplierSelect = page.getByTestId('countertop-supplier-select')
  const supplierPrice = page.getByTestId('countertop-supplier-price')
  await expect(supplierPrice).toBeVisible()
  await expect(supplierPrice).toContainText('Цена прайса')

  // --- Добавление кварцевой столешницы из каталога (из БЗ) ---
  await page.getByTestId('material-tab-countertop').click()
  const addQuartz = page.getByTestId('material-add-cat-top-quartz-grey-20')
  await expect(addQuartz).toBeVisible()
  await addQuartz.click()
  await page.getByTestId('material-tab-project').click()

  await expect(materialSelect).toHaveValue('cat-top-quartz-grey-20')
  const slabWidth = page.getByTestId('countertop-slab-width')
  const slabHeight = page.getByTestId('countertop-slab-height')
  await expect(slabWidth).toHaveValue('3200')
  await expect(slabHeight).toHaveValue('600')

  // --- Выбор поставщика из прайса (не совпадающего с текущим) ---
  await expect(supplierPrice).toBeVisible()
  const currentSupplier = await supplierSelect.inputValue()
  const pricedOptions = await supplierSelect.locator('option').evaluateAll(
    options => options.map(o => ({
      value: (o as HTMLOptionElement).value,
      label: (o.textContent ?? '').trim(),
    })),
  )
  const alternative = pricedOptions.find(
    o => o.value && o.value !== currentSupplier && o.label.includes('прайс'),
  )
  expect(alternative, 'в прайсе должен быть альтернативный поставщик').toBeTruthy()
  const chosenSupplierName = alternative!.label.replace(/\s*·\s*прайс\s*$/, '').trim()
  await supplierSelect.selectOption(alternative!.value)
  await expect(supplierSelect).toHaveValue(alternative!.value)
  await expect(supplierPrice).toBeVisible()

  // --- Размер плиты: пресет, затем свой размер (1000×300) ---
  const presetSelect = page.getByTestId('countertop-slab-preset')
  await presetSelect.selectOption('3000x600')
  await expect(slabWidth).toHaveValue('3000')
  await expect(slabHeight).toHaveValue('600')

  await slabWidth.fill('1000')
  await slabWidth.press('Tab')
  await expect(slabWidth).toHaveValue('1000')
  await slabHeight.fill('300')
  await slabHeight.press('Tab')
  await expect(slabHeight).toHaveValue('300')
  await expect(presetSelect).toHaveValue('1000x300')

  // --- Генерация деталей: ряд 1600×600 режется плитой 1000×300 на 4 части ---
  await page.getByTestId('sidebar-tab-tree').click()
  await page.getByTestId('generate-parts').click()

  // --- Раскрой: отдельная группа столешницы с выбранным листом ---
  await page.locator('.main-nav a[href="/nesting"]').click()
  await expect(page).toHaveURL(/\/nesting$/)
  const topGroup = page.getByTestId('material-group-cat-top-quartz-grey-20')
  await expect(topGroup).toBeVisible()
  await expect(topGroup).toContainText('Столешница кварц')
  await expect(topGroup).toContainText('лист 1000×300')
  await expect(topGroup.getByTestId('sheet-map')).toBeVisible()

  // --- Экспорт: CSV раскроя содержит плиты столешницы ---
  await page.locator('.main-nav a[href="/export"]').click()
  await expect(page).toHaveURL(/\/export$/)

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    page.locator('.export-card').first().getByRole('button', { name: 'Скачать CSV' }).click(),
  ])
  const csv = readFileSync(await download.path()!, 'utf8')
  const topRows = csv.split(/\r?\n/).filter(line => line.includes('Столешница'))
  expect(topRows.length, '4 плиты столешницы в CSV').toBe(4)
  expect(topRows[0]).toContain('Столешница кварц 20мм серая;800;300;20;1;')

  // --- Смета живого бэкенда: строка кварца и выбранный поставщик ---
  const quoteTable = page.getByTestId('quote-table')
  await expect(quoteTable).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.source-badge')).toBeVisible()

  const topQuoteRow = quoteTable.locator('.quote-row', { hasText: 'Столешница кварц' })
  await expect(topQuoteRow).toBeVisible()
  const variants = topQuoteRow.locator('.variant-option')
  expect(await variants.count(), 'у кварца должно быть несколько предложений').toBeGreaterThanOrEqual(2)
  await expect(topQuoteRow.locator('.best-badge')).toBeVisible()

  const chosenVariant = variants.filter({ hasText: chosenSupplierName }).first()
  await expect(chosenVariant).toBeVisible()
  await expect(chosenVariant.locator('input[type="radio"]')).toBeChecked()

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
