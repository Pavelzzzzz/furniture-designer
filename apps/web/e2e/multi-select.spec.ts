import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { setRenderMode, startNewProject } from './helpers/kitchen'

/**
 * Множественное выделение: Ctrl/Cmd-клик в дереве переключает модули,
 * Shift-клик выделяет диапазон, Ctrl+A — всё, Delete удаляет выделенное,
 * стрелки сдвигают группу одним действием undo, резинка в «Плане»
 * выделяет попавшие в неё модули.
 */

const TREE_TYPES = ['base_cabinet', 'drawer_unit', 'cabinet'] as const

async function addThreeModules(page: import('@playwright/test').Page): Promise<void> {
  await page.getByTestId('sidebar-tab-modules').click()
  for (const t of TREE_TYPES)
    await page.getByTestId(`palette-add-${t}`).click()
  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(3)
  // После добавления из палитры выделен последний модуль — сбрасываем в ноль,
  // чтобы тесты начинали с известного состояния.
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tree-selection-count')).toHaveCount(0)
}

async function readModuleXZ(page: Page, index: number): Promise<{ x: number, z: number }> {
  await page.getByTestId('sidebar-tab-tree').click()
  await page.locator('.tree-item').nth(index).click()
  await page.getByTestId('sidebar-tab-properties').click()
  return {
    x: Number(await page.getByTestId('prop-x').inputValue()),
    z: Number(await page.getByTestId('prop-z').inputValue()),
  }
}

/** Ищет на 3D-канвасе точку над модулем (курсор-«grab»). */
async function findDraggablePoint(page: Page): Promise<{ x: number, y: number }> {
  const canvas = page.locator('.canvas-container canvas')
  const box = (await canvas.boundingBox())!
  for (let gy = 0.15; gy <= 0.85; gy += 0.05) {
    for (let gx = 0.1; gx <= 0.9; gx += 0.05) {
      const x = box.x + box.width * gx
      const y = box.y + box.height * gy
      await page.mouse.move(x, y)
      if (await canvas.evaluate(el => el.style.cursor) === 'grab')
        return { x, y }
    }
  }
  throw new Error('No draggable module found in 3D canvas')
}

test('tree: Ctrl-click toggles, Shift-click selects a range, Delete removes all selected', async ({ page }) => {
  await startNewProject(page)
  await addThreeModules(page)

  const items = page.locator('.tree-item')
  // Счётчик «выбрано: N» виден только при выделении более одного модуля.
  // Ctrl-клик переключает модули в выделение (в произвольном порядке).
  await items.nth(0).click({ modifiers: ['Control'] })
  await expect(page.getByTestId('tree-selection-count')).toHaveCount(0)
  await items.nth(2).click({ modifiers: ['Control'] })
  await expect(page.getByTestId('tree-selection-count')).toContainText('2')
  // Тот же Ctrl-клик снимает модуль с выделения — снова один, счётчик скрыт.
  await items.nth(0).click({ modifiers: ['Control'] })
  await expect(page.getByTestId('tree-selection-count')).toHaveCount(0)

  // Shift-клик выделяет диапазон от одиночного клика по первой строке.
  await items.nth(0).click()
  await expect(page.getByTestId('tree-selection-count')).toHaveCount(0)
  await items.nth(2).click({ modifiers: ['Shift'] })
  await expect(page.getByTestId('tree-selection-count')).toContainText('3')

  // Delete удаляет ВСЁ выделение одним действием.
  await page.keyboard.press('Delete')
  await expect(page.locator('.tree-item')).toHaveCount(0)
  await expect(page.locator('.empty')).toContainText('Нет модулей')

  // Отмена восстанавливает все три модуля одним шагом undo.
  await page.keyboard.press('Control+z')
  await expect(page.locator('.tree-item')).toHaveCount(3)
})

test('Ctrl+A selects all, Escape clears; arrow nudge moves the group in ONE undo step', async ({ page }) => {
  await startNewProject(page)
  await addThreeModules(page)

  // Ctrl+A выделяет все модули, Escape снимает выделение.
  await page.keyboard.press('Control+a')
  await expect(page.getByTestId('tree-selection-count')).toContainText('3')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tree-selection-count')).toHaveCount(0)

  // Групповой сдвиг стрелками: координата последнего модуля меняется,
  // а один Ctrl+Z откатывает сдвиг ВСЕЙ группы.
  await page.locator('.tree-item').nth(2).click() // выбрать модуль и снять фокус
  await page.getByTestId('sidebar-tab-properties').click()
  const propX = page.getByTestId('prop-x')
  const before = Number(await propX.inputValue())

  await page.keyboard.press('Control+a')
  await page.keyboard.press('ArrowRight')
  await expect(propX).toHaveValue(String(before + 50))
  await page.keyboard.press('Control+z')
  await expect(propX).toHaveValue(String(before))
})

test('3D: mouse drag moves the whole group when all modules are selected', async ({ page }) => {
  await startNewProject(page)
  await addThreeModules(page)
  await setRenderMode(page, 'solid')

  const firstBefore = await readModuleXZ(page, 0)
  const lastBefore = await readModuleXZ(page, 2)

  // Ctrl+A выбирает все модули — невыделенных соседей для магнитов нет.
  await page.keyboard.press('Control+a')
  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.getByTestId('tree-selection-count')).toContainText('3')

  const point = await findDraggablePoint(page)
  await page.mouse.move(point.x, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 60, point.y + 30, { steps: 8 })
  await page.mouse.up()

  const firstAfter = await readModuleXZ(page, 0)
  const lastAfter = await readModuleXZ(page, 2)
  const dx = firstAfter.x - firstBefore.x
  const dz = firstAfter.z - firstBefore.z
  expect(dx !== 0 || dz !== 0).toBe(true)
  // Вся группа сдвигается на одну и ту же дельту.
  expect(lastAfter.x - lastBefore.x).toBe(dx)
  expect(lastAfter.z - lastBefore.z).toBe(dz)
})

test('Plan2D: Ctrl-drag rubber-band selects the modules inside the band', async ({ page }) => {
  await startNewProject(page)
  await addThreeModules(page)

  await page.getByTestId('sidebar-tab-plan').click()
  const canvas = page.locator('.plan-wrap canvas').first()
  await expect(canvas).toBeVisible()
  const box = (await canvas.boundingBox())!
  // Fit-кнопка центрирует модули: углы канваса пусты.
  await page.locator('.plan-fit').click()

  // Резинка от дальнего угла через весь канвас пересекает все модули.
  await page.keyboard.down('Control')
  await page.mouse.move(box.x + 8, box.y + box.height - 8)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 8, box.y + 8, { steps: 10 })
  await page.mouse.up()
  await page.keyboard.up('Control')

  // Выделение видно в дереве; Delete удаляет все захваченные модули.
  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.getByTestId('tree-selection-count')).toContainText('3')
  await page.keyboard.press('Delete')
  await expect(page.locator('.tree-item')).toHaveCount(0)
})
