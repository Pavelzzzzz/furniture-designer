import type { Module, Project } from '@/engine/model/project'

/** Глубокая копия массива модулей для снимков истории. */
export function cloneModules(list: Module[]): Module[] {
  return list.map(m => ({
    ...m,
    position: { ...m.position },
    rotation: { ...m.rotation },
    dimensions: { ...m.dimensions },
    parameters: { ...m.parameters },
    children: [...m.children],
  }))
}

/**
 * Перенумеровать модули проекта: 1..N в порядке массива.
 * Номер модуля — пользовательская идентичность; источник истины — порядок
 * в `project.modules`, поэтому после любой вставки/удаления массив
 * перенумеровывается этим хелпером.
 */
export function renumberModules(project: Project): void {
  project.modules = project.modules.map((m, i) => ({ ...m, number: i + 1 }))
}

/** Добавить модуль, заменив ссылку массива (для watchers/computed). */
export function appendModule(project: Project, module: Module): void {
  project.modules = [...project.modules, module]
}

/** Обновить модуль с заменой ссылки массива; false — если id не найден. */
export function updateModuleIn(
  project: Project,
  id: string,
  updates: Partial<Module>,
): boolean {
  const idx = project.modules.findIndex(m => m.id === id)
  if (idx < 0)
    return false
  const next = project.modules.slice()
  next[idx] = { ...project.modules[idx]!, ...updates }
  project.modules = next
  return true
}

/** Удалить модуль вместе с дочерними (рекурсивно по parentId). */
export function deleteModuleRecursiveFrom(project: Project, id: string): void {
  if (!project.modules.some(m => m.id === id))
    return
  const childrenToDelete = project.modules
    .filter(m => m.parentId === id)
    .map(m => m.id)
  project.modules = project.modules.filter(m => m.id !== id)
  childrenToDelete.forEach(childId => deleteModuleRecursiveFrom(project, childId))
}
