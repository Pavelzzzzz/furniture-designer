import { mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { expect, type Page } from '@playwright/test'

/**
 * Общие хелперы витринных сценариев: старт проекта, добавление модулей из
 * палитры и техники из каталога, расстановка через «Свойства», скриншоты.
 */

// Из каталога e2e/helpers до корня репозитория — четыре уровня вверх.
export const SHOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../docs/showcase',
)
export const SAVE_SHOTS = process.env.SHOWCASE_SCREENSHOTS === '1'

export interface Placement {
  palette: string
  x: number
  /** Не задаём — тогда высота модуля остаётся как добавил палитра/каталог. */
  y?: number
  z: number
  rotY?: number
  width?: number
  /** Тип фасадов корпусного шкафа: распашные (по умолчанию) или раздвижные. */
  doorType?: 'hinged' | 'sliding'
}

/** Техника из каталога: id модели и позиция (высота берётся из элевации). */
export interface AppliancePlacement {
  id: string
  x: number
  y?: number
  z: number
  rotY?: number
}

export async function startNewProject(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()
  await page.getByTestId('new-project').click()
}

/**
 * Переключение режима 3D-визуализации. Тяжёлый фотореализм (GTAO + MSAA на
 * SwiftShader в CI) не нужен на этапе расстановки модулей: в схематичном
 * режиме те же операции идут в разы быстрее, а фоторежим включается только
 * перед снимком (SHOWCASE_SCREENSHOTS=1).
 */
export async function setRenderMode(page: Page, mode: 'solid' | 'photoreal'): Promise<void> {
  const toggle = page.getByTestId('render-mode-toggle')
  const label = (await toggle.textContent()) ?? ''
  const current = label.includes('Фотореализм') ? 'photoreal' : 'solid'
  if (current !== mode)
    await toggle.click()
  await expect(toggle).toContainText(mode === 'photoreal' ? 'Фотореализм' : 'Схема')
}

export async function addModulesFromPalette(page: Page, placements: Placement[]): Promise<void> {
  await page.getByTestId('sidebar-tab-modules').click()
  for (const mod of placements)
    await page.getByTestId(`palette-add-${mod.palette}`).click()
}

export async function addAppliances(page: Page, appliances: AppliancePlacement[]): Promise<void> {
  if (!appliances.length)
    return
  await page.getByTestId('sidebar-tab-appliances').click()
  for (const a of appliances)
    await page.getByTestId(`appliance-add-${a.id}`).click()
}

/** Расстановка модуля №index в дереве через вкладку «Свойства». */
export async function placeModule(page: Page, index: number, p: Placement): Promise<void> {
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
  if (p.doorType !== undefined)
    await page.getByTestId('prop-doortype').selectOption(p.doorType)
}

/** Расстановка всех модулей палитры, затем техники (порядок в дереве). */
export async function placeAll(
  page: Page,
  placements: Placement[],
  appliances: AppliancePlacement[] = [],
): Promise<void> {
  const all = [
    ...placements.map(m => ({ x: m.x, y: m.y, z: m.z, rotY: m.rotY, width: m.width, doorType: m.doorType })),
    ...appliances.map(a => ({ x: a.x, y: a.y, z: a.z, rotY: a.rotY, width: undefined })),
  ]
  for (let i = 0; i < all.length; i++)
    await placeModule(page, i, all[i]!)
}

export async function screenshot(page: Page, name: string): Promise<void> {
  if (!SAVE_SHOTS)
    return
  mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(SHOT_DIR, name) })
}
