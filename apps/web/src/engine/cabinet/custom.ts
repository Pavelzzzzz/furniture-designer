import type { Module, PanelDef, Part } from '@/engine/model/project'
import { autoEdgeBanding } from './edgeBanding'

/**
 * Конструктор модулей: произвольные панели (плиты) внутри габаритного короба.
 * Пользователь вручную добавляет/удаёт панели и правит их размеры; движок
 * раскрывает их в детали для раскроя, сметы и 3D-визуализации.
 */

function nextPanelId(): string {
  return crypto.randomUUID()
}

/**
 * Стандартный корпус из пяти панелей (две боковины, дно, крышка, задняя
 * стенка) — стартовый набор для нового модуля типа 'custom'. Пользователь
 * может удалить любую панель и добавить свои.
 */
export function defaultCustomPanels(
  w: number,
  h: number,
  d: number,
  t = 16,
  backT = 3,
): PanelDef[] {
  const panels: PanelDef[] = [
    // Боковины: от задней стенки до переда.
    { id: nextPanelId(), name: 'Боковина левая', x: 0, y: 0, z: backT, sx: t, sy: h, sz: Math.max(d - backT, 1) },
    { id: nextPanelId(), name: 'Боковина правая', x: Math.max(w - t, 0), y: 0, z: backT, sx: t, sy: h, sz: Math.max(d - backT, 1) },
    // Дно и крышка между боковинами.
    { id: nextPanelId(), name: 'Дно', x: t, y: 0, z: backT, sx: Math.max(w - 2 * t, 1), sy: t, sz: Math.max(d - backT, 1) },
    { id: nextPanelId(), name: 'Крышка', x: t, y: Math.max(h - t, 0), z: backT, sx: Math.max(w - 2 * t, 1), sy: t, sz: Math.max(d - backT, 1) },
    // Задняя стенка на всю ширину/высоту в задней части.
    { id: nextPanelId(), name: 'Задняя стенка', x: 0, y: 0, z: 0, sx: w, sy: h, sz: backT },
  ]
  return panels
}

/** Ось толщины панели — наименьший из габаритов. */
function thicknessAxis(p: PanelDef): 'x' | 'y' | 'z' {
  if (p.sx <= p.sy && p.sx <= p.sz)
    return 'x'
  if (p.sy <= p.sz)
    return 'y'
  return 'z'
}

/**
 * Панель → деталь раскроя: толщина — наименьший габарит, два остальных —
 * размеры плоскости (соглашение генератора: у боковины width=глубина,
 * height=высота; у полки width=X, height=Z). Направление волокна: у
 * горизонтальных панелей (толщина по Y) — вдоль ширины, у вертикальных — вверх.
 * Номер и moduleId проставляет generateCustomParts.
 */
export function panelToPart(
  p: PanelDef,
  materialId: string,
): Omit<Part, 'number' | 'moduleId'> {
  const axis = thicknessAxis(p)
  // Толщина — габарит панели вдоль оси толщины.
  const thickness = axis === 'x' ? p.sx : axis === 'y' ? p.sy : p.sz
  // Плоскость раскроя по двум осям без толщины.
  let width: number
  let height: number
  if (axis === 'x') { // боковина: плоскость ZY
    width = p.sz
    height = p.sy
  } else if (axis === 'y') { // полка/дно/крышка: плоскость XZ
    width = p.sx
    height = p.sz
  } else { // задняя стенка/фасад: плоскость XY
    width = p.sx
    height = p.sy
  }
  return {
    id: crypto.randomUUID(),
    name: p.name || 'Панель',
    width,
    height,
    depth: Math.max(thickness, 1),
    materialId,
    quantity: 1,
    edgeBanding: autoEdgeBanding(p.name || 'Панель'),
    grainDirection: axis === 'y' ? 'horizontal' : 'vertical',
  }
}

/** Все панели модуля 'custom' как детали раскроя (номера 1..n, владелец — модуль). */
export function generateCustomParts(mod: Module, materialId: string): Part[] {
  return (mod.panels ?? []).map((p, i) => ({
    ...panelToPart(p, materialId),
    number: i + 1,
    moduleId: mod.id,
  }))
}
