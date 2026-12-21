import { ref } from 'vue'

/**
 * Срез выделения модулей. Пока хранит единственный активный модуль
 * (`currentModuleId`); множественное выделение расширяет этот же срез.
 */
export function createSelectionSlice() {
  const currentModuleId = ref<string | null>(null)

  function setCurrentModule(id: string | null) {
    currentModuleId.value = id
  }

  function clearSelection() {
    currentModuleId.value = null
  }

  return { currentModuleId, setCurrentModule, clearSelection }
}

export type SelectionSlice = ReturnType<typeof createSelectionSlice>
