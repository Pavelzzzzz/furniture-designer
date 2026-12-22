import type { Module } from '@/engine/model/project'
import { ref, watch } from 'vue'

/**
 * Срез выделения модулей.
 *
 * Источник истины — `selectedModuleIds` (порядок выделения сохраняется);
 * `currentModuleId` остаётся совместимым полем «последний выбранный»
 * (его читают 3D-вид, свойства модуля и смета). `selectionAnchorId` —
 * якорь Shift-выделения диапазона.
 */
export function createSelectionSlice(getModules: () => Module[]) {
  const currentModuleId = ref<string | null>(null)
  /** id выделенных модулей в порядке выделения; источник истины для UI. */
  const selectedModuleIds = ref<string[]>([])
  /** Якорь для Shift-выделения диапазона (последняя «одиночная» точка). */
  const selectionAnchorId = ref<string | null>(null)

  /**
   * Держит выделение в согласии с набором модулей: после удаления,
   * undo/redo, импорта или загрузки из облака «мёртвые» id исчезают,
   * currentModuleId обнуляется, если его модуля больше нет.
   */
  function pruneSelection() {
    const alive = new Set(getModules().map(m => m.id))
    const next = selectedModuleIds.value.filter(id => alive.has(id))
    if (next.length !== selectedModuleIds.value.length)
      selectedModuleIds.value = next
    if (currentModuleId.value && !alive.has(currentModuleId.value)) {
      currentModuleId.value = null
      selectionAnchorId.value = null
    }
  }

  // Смена ссылки на массив модулей — добавление/удаление/undo/redo/загрузка.
  watch(() => getModules(), pruneSelection)

  /** Сбросить выделение полностью (загрузка/импорт/новый проект). */
  function resetSelection() {
    selectedModuleIds.value = []
    currentModuleId.value = null
    selectionAnchorId.value = null
  }

  /**
   * Задать выделение списком id (порядок сохраняется, дубликаты и
   * «мёртвые» id отбрасываются). currentModuleId — совместимое поле
   * «последний выбранный»: равный последнему в списке или null.
   */
  function setSelection(ids: string[]) {
    const alive = new Set(getModules().map(m => m.id))
    const next: string[] = []
    for (const id of ids) {
      if (alive.has(id) && !next.includes(id))
        next.push(id)
    }
    selectedModuleIds.value = next
    currentModuleId.value = next.length > 0 ? next[next.length - 1]! : null
    selectionAnchorId.value = currentModuleId.value
  }

  function setCurrentModule(id: string | null) {
    if (id === null)
      clearSelection()
    else
      setSelection([id])
  }

  /** Ctrl/Cmd-клик: добавить или убрать модуль в выделении. */
  function toggleModuleSelection(id: string) {
    const cur = selectedModuleIds.value
    const next = cur.includes(id)
      ? cur.filter(x => x !== id)
      : [...cur, id]
    selectedModuleIds.value = next
    currentModuleId.value = next.includes(id) ? id : null
    selectionAnchorId.value = id
  }

  /**
   * Shift-клик: выделить диапазон от якоря до кликнутого модуля
   * (порядок в дереве). Якорь при этом НЕ сдвигается — как в файловых
   * менеджерах: диапазон тянется от последней «одиночной» точки.
   */
  function selectRangeTo(id: string) {
    const mods = getModules()
    const to = mods.findIndex(m => m.id === id)
    if (to < 0)
      return
    const anchorBefore = selectionAnchorId.value
    let from = anchorBefore
      ? mods.findIndex(m => m.id === anchorBefore)
      : -1
    if (from < 0 && currentModuleId.value)
      from = mods.findIndex(m => m.id === currentModuleId.value)
    if (from < 0)
      from = to
    const [a, b] = from <= to ? [from, to] : [to, from]
    setSelection(mods.slice(a, b + 1).map(m => m.id))
    // setSelection ставит якорь на «последний выбранный» — возвращаем якорь
    // диапазона, чтобы следующее расширение тянуло от той же точки.
    if (anchorBefore && mods.some(m => m.id === anchorBefore))
      selectionAnchorId.value = anchorBefore
    else
      selectionAnchorId.value = currentModuleId.value
  }

  /** Ctrl+A: выделить все модули проекта. */
  function selectAllModules() {
    setSelection(getModules().map(m => m.id))
  }

  /** Снять выделение (пустой клик по фону, Escape). */
  function clearSelection() {
    setSelection([])
  }

  return {
    currentModuleId,
    selectedModuleIds,
    selectionAnchorId,
    setCurrentModule,
    setSelection,
    toggleModuleSelection,
    selectRangeTo,
    selectAllModules,
    clearSelection,
    resetSelection,
    pruneSelection,
  }
}

export type SelectionSlice = ReturnType<typeof createSelectionSlice>
