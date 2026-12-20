import { expect, test } from '@playwright/test'
import { addAppliances, addModulesFromPalette, placeAll, screenshot, startNewProject, type AppliancePlacement, type Placement } from './helpers/kitchen'

/**
 * Галерея сценариев-кухонь: компактная линейная, кухня с островом,
 * колонна со встроенной техникой и свой модуль из конструктора.
 * Каждый сценарий собирается через UI; при SHOWCASE_SCREENSHOTS=1
 * сохраняет скриншоты 3D в docs/showcase/.
 */

const SCENARIOS: Array<{ name: string, shot: string, modules: Placement[], appliances: AppliancePlacement[] }> = [
  {
    name: 'Компактная линейная кухня',
    shot: 'gallery-linear.png',
    // Один ряд вдоль задней стены, фронты в +Z.
    modules: [
      { palette: 'drawer_unit', x: -600, z: -1100 },
      { palette: 'base_cabinet', x: 0, z: -1100 },
      { palette: 'base_cabinet', x: 600, z: -1100 },
      { palette: 'wall_cabinet', x: -450, y: 1400, z: -1250, width: 600 },
      { palette: 'wall_cabinet', x: 450, y: 1400, z: -1250, width: 600 },
    ],
    appliances: [
      // Мойка над центральным напольным шкафом.
      { id: 'franke-amf-7845-1b', x: 0, z: -1250 },
      // Варочная панель над правым шкафом.
      { id: 'bosch-pue611bb1e', x: 600, z: -1250 },
    ],
  },
  {
    name: 'Кухня с островом',
    shot: 'gallery-island.png',
    // Задний ряд + высокий шкаф справа; остров по центру, фронты в +Z.
    modules: [
      { palette: 'base_cabinet', x: -600, z: -1400 },
      { palette: 'base_cabinet', x: 0, z: -1400 },
      { palette: 'drawer_unit', x: 600, z: -1400 },
      { palette: 'cabinet', x: 1250, z: -1400 },
      { palette: 'wall_cabinet', x: -300, y: 1400, z: -1550, width: 600 },
      { palette: 'wall_cabinet', x: 300, y: 1400, z: -1550, width: 600 },
      // Остров: ящики слева, мойка-тумба справа.
      { palette: 'drawer_unit', x: -300, z: 300 },
      { palette: 'base_cabinet', x: 300, z: 300 },
    ],
    appliances: [
      { id: 'elba-verona-74', x: 300, z: 150 },
      { id: 'bosch-pue611bb1e', x: -300, z: -1550 },
    ],
  },
  {
    name: 'Колонна со встроенной техникой',
    shot: 'gallery-column.png',
    // Высокая колонна с духовым шкафом и микроволновкой + карго и низ с мойкой.
    modules: [
      { palette: 'cabinet', x: 0, z: -1100 },
      { palette: 'cargo', x: 425, z: -1125 },
      { palette: 'base_cabinet', x: -700, z: -1100 },
      { palette: 'wall_cabinet', x: -700, y: 1400, z: -1250 },
    ],
    appliances: [
      // Духовой шкаф (элевация 750) и микроволновка (1350) в колонне.
      { id: 'bosch-hbf014br0m', x: 0, z: -1250 },
      { id: 'samsung-ms23k3513ak', x: 0, z: -1250 },
      { id: 'franke-amf-7845-1b', x: -700, z: -1250 },
    ],
  },
]

for (const scenario of SCENARIOS) {
  test(`галерея: ${scenario.name}`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 1440, height: 900 })

    const pageErrors: string[] = []
    page.on('pageerror', err => pageErrors.push(String(err)))

    await startNewProject(page)
    await addModulesFromPalette(page, scenario.modules)
    await addAppliances(page, scenario.appliances)
    await placeAll(page, scenario.modules, scenario.appliances)

    const total = scenario.modules.length + scenario.appliances.length
    await page.getByTestId('sidebar-tab-tree').click()
    await expect(page.locator('.tree-item')).toHaveCount(total)

    // Детали считаются движком; скриншот 3D в фоторежиме без выделения.
    await page.getByTestId('generate-parts').click()
    await page.locator('.editor-canvas').click({ position: { x: 30, y: 30 } })
    await page.waitForTimeout(1200)
    await screenshot(page, scenario.shot)

    expect(pageErrors, pageErrors.join('\n')).toEqual([])
  })
}

test('галерея: свой модуль из конструктора со схемой сборки', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })

  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await startNewProject(page)
  await addModulesFromPalette(page, [
    { palette: 'base_cabinet', x: -600, z: -1100 },
    // Свой модуль-конструктор рядом с напольным шкафом.
    { palette: 'custom', x: 300, z: -1100 },
  ])

  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(2)
  const treeText = (await page.locator('.tree').textContent()) ?? ''
  expect(treeText).toContain('Свой модуль')

  // Вкладка «Конструктор»: у пресета свой модуль без полок — замечаний нет.
  await page.getByTestId('sidebar-tab-constructor').click()
  await expect(page.getByTestId('constructor-ok')).toBeVisible()

  // Модалка схемы сборки: у пресета есть панели (боковины + полка) — SVG не пустой.
  await page.getByTestId('sidebar-tab-tree').click()
  const modId = (await page.locator('.tree-item').nth(1).getAttribute('data-testid'))!
    .replace('tree-module-', '')
  await page.getByTestId(`assembly-open-${modId}`).click({ force: true })
  const modal = page.getByTestId('assembly-modal')
  await expect(modal).toBeVisible()
  await expect(modal.locator('svg polygon').first()).toBeVisible()
  await screenshot(page, 'gallery-custom-assembly.png')
  await page.getByTestId('assembly-close').click()

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})