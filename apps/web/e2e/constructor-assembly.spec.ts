import { expect, test } from '@playwright/test'

/**
 * Конструктор и схемы сборки: структурные замечания вкладки «Конструктор»,
 * правка нагрузки полки, модалка разнесённой схемы модуля (SVG/PNG-экспорт)
 * и PDF-инструкция проекта со страницы экспорта.
 */

test('конструктор: замечания, нагрузка полок, схема сборки и PDF-инструкция', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })

  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()
  await page.getByTestId('new-project').click()

  // --- Широкий напольный шкаф (пролёт полки > нормы) + свой модуль ---
  await page.getByTestId('sidebar-tab-modules').click()
  await page.getByTestId('palette-add-base_cabinet').click()
  await page.getByTestId('palette-add-custom').click()

  // Ширина 1200 мм → пролёт 1168 мм превышает допустимый при 30 кг/м.
  await page.getByTestId('sidebar-tab-tree').click()
  await page.locator('.tree-item').first().click()
  await page.getByTestId('sidebar-tab-properties').click()
  await page.getByTestId('prop-width').fill('1200')

  // --- Вкладка «Конструктор»: замечание и правка нагрузки ---
  await page.getByTestId('sidebar-tab-constructor').click()
  const issue = page.getByTestId('constructor-issue').first()
  await expect(issue).toContainText('пролёт полки', { timeout: 10_000 })

  const loadInput = page.getByTestId('constructor-shelf-load').first()
  await expect(loadInput).toBeVisible()
  // Поле обновляется по change-событию: fill + blur.
  await loadInput.fill('45')
  await loadInput.blur()
  // Замечание пересчитано под новую нагрузку (текст содержит «45 кг/м»).
  await expect(issue).toContainText('45 кг/м')

  // --- Модалка схемы сборки модуля ---
  await page.getByTestId('sidebar-tab-tree').click()
  const firstItem = page.locator('.tree-item').first()
  const modId = (await firstItem.getAttribute('data-testid'))!.replace('tree-module-', '')
  await page.getByTestId(`assembly-open-${modId}`).click({ force: true })

  const modal = page.getByTestId('assembly-modal')
  await expect(modal).toBeVisible()
  // Разнесённая схема: панели-короба и подписи с выносными линиями.
  await expect(modal.locator('svg polygon').first()).toBeVisible()
  await expect(modal).toContainText('Схема сборки:')

  // Экспорт SVG.
  const svgDownload = page.waitForEvent('download')
  await page.getByTestId('assembly-export-svg').click()
  expect((await svgDownload).suggestedFilename()).toMatch(/\.svg$/)

  // Экспорт PNG (растеризация через canvas).
  const pngDownload = page.waitForEvent('download')
  await page.getByTestId('assembly-export-png').click()
  expect((await pngDownload).suggestedFilename()).toMatch(/\.png$/)

  await page.getByTestId('assembly-close').click()
  await expect(modal).toHaveCount(0)

  // --- PDF-инструкция проекта со страницы экспорта ---
  await page.locator('.main-nav a[href="/export"]').click()
  await expect(page).toHaveURL(/\/export$/)
  const pdfDownload = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-instruction-pdf').click()
  expect((await pdfDownload).suggestedFilename()).toMatch(/^instruction-.*\.pdf$/)

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
