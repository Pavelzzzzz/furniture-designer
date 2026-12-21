import type { StandardsProvider } from '@/engine/standards/provider'
import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { STATIC_STANDARDS_PROVIDER } from '@/engine/standards/staticFixtures'

/**
 * Активный провайдер нормативов. Сейчас — статические фикстуры движка;
 * после `feature/standards-kb` стор переключается на адаптер БД через
 * `setProvider` без изменения панелей и расчётных функций.
 */
export const useStandardsStore = defineStore('standards', () => {
  const provider = shallowRef<StandardsProvider>(STATIC_STANDARDS_PROVIDER)

  const structural = computed(() => provider.value.structural())
  const ergonomics = computed(() => provider.value.ergonomics())

  function setProvider(next: StandardsProvider): void {
    provider.value = next
  }

  return {
    provider,
    structural,
    ergonomics,
    setProvider,
  }
})
