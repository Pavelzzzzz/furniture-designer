import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, type Page, test } from '@playwright/test'

/**
 * Витринная кухня: все ключевые типы модулей в одном проекте.
 *
 * Состав: скошенный угловой (45°), классический угловой, тумба с ящиками,
 * два карго, напольные и навесные шкафы, высокий шкаф и полка, мойка и
 * варочная панель из каталога техники.
 * Сборка идёт через UI, детали считаются движком, смета — живым бэкендом.
 * При SHOWCASE_SCREENSHOTS=1 сохраняет скриншоты в docs/showcase/.
 */

const SHOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../docs/showcase',
)
const SAVE_SHOTS = process.env.SHOWCASE_SCREENSHOTS === '1'

interface Placement {
  palette: string
  x: number
  /** Не задаём — тогда высота модуля остаётся как добавил палитра/каталог. */
  y?: number
  z: number
  rotY?: number
  width?: number
}

/** Техника из каталога: id модели и позиция (высота берётся из элевации). */
const APPLIANCES: Array<{ id: string, x: number, z: number, rotY?: number }> = [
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

async function setModule(page: Page, index: number, p: Placement) {
  await page.getByTestId('sidebar-tab-tree').click()
  await page.locator('.tree-item').nth(index).click()
  await page.getByTestId('sidebar-tab-properties').click()
  await page.getByTestId('prop-x').fill(String(p.x))
  await page.getByTestId('prop-z').fill(String(p.z))
  if (p.y !== undefined)
    await page.getByTestId('prop-y').fill(String(p.y))
  await page.getByTestId('prop-roty').fill(String(p.rotY ?? 0))
  if (p.width !== undefined)
    await page.getByTestId('prop-width').fill(String(p.width))
}

async function screenshot(page: Page, name: string) {
  if (!SAVE_SHOTS)
    return
  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, name) })
}

test('витринная кухня: разные модули, раскрой, смета и скриншоты', async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1440, height: 900 })

  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()
  await page.getByTestId('new-project').click()

  // --- Добавление всех модулей через палитру ---
  await page.getByTestId('sidebar-tab-modules').click()
  for (const mod of MODULES)
    await page.getByTestId(`palette-add-${mod.palette}`).click()

  // --- Техника: мойка и варочная панель из каталога ---
  await page.getByTestId('sidebar-tab-appliances').click()
  for (const a of APPLIANCES)
    await page.getByTestId(`appliance-add-${a.id}`).click()

  // --- Расстановка во вкладке «Свойства» ---
  const all = [
    ...MODULES.map(m => ({ x: m.x, y: m.y, z: m.z, rotY: m.rotY, width: m.width })),
    ...APPLIANCES.map(a => ({ x: a.x, y: undefined as number | undefined, z: a.z, rotY: a.rotY, width: undefined })),
  ]
  for (let i = 0; i < all.length; i++)
    await setModule(page, i, all[i]!)

  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(all.length)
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
  await page.locator('.editor-canvas').click({ position: { x: 30, y: 30 } })
  await page.waitForTimeout(1200)
  await screenshot(page, 'kitchen-3d.png')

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
