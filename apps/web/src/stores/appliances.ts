/**
 * Фаза 7: стор импорта техники по ссылке.
 *
 * Реактивное зеркало module-level реестра (engine/appliances/imported.ts):
 * UI читает `imported` из стора, реестр хранит и персистит модели в
 * localStorage. Импорт: POST /api/import/appliance (бэкенд-прокси) ->
 * парсинг JSON-LD (engine/appliances/import.ts) -> реестр.
 */
import type { ApplianceModel } from '@/engine/appliances/catalog'
import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  parseImportedAppliance,
} from '@/engine/appliances/import'
import {
  clearImportedModels,
  getImportedModels,
  registerImportedModel,
  removeImportedModel,
} from '@/engine/appliances/imported'
import { CloudApiError } from '@/engine/cloud/api'
import { importApi } from '@/engine/cloud/importApi'
import { t } from '@/i18n'
import { useCloudStore } from './cloud'

function describeError(e: unknown): string {
  if (e instanceof CloudApiError)
    return e.message
  if (e instanceof Error)
    return e.message
  return t('stores.unknownError')
}

export const useApplianceStore = defineStore('appliances', () => {
  const imported = ref<ApplianceModel[]>(getImportedModels())
  const importing = ref(false)
  const error = ref<string | null>(null)

  function sync() {
    imported.value = getImportedModels()
  }

  /**
   * Импортирует модель по ссылке на страницу магазина. Возвращает модель
   * или undefined (ошибка записана в `error`).
   */
  async function importFromUrl(rawUrl: string): Promise<ApplianceModel | undefined> {
    const url = rawUrl.trim()
    if (!url) {
      error.value = t('stores.appliances.invalidUrl')
      return undefined
    }
    importing.value = true
    error.value = null
    try {
      const base = useCloudStore().apiBase
      const { html } = await importApi.fetchPage(base, url)
      const model = parseImportedAppliance(html, url)
      registerImportedModel(model)
      sync()
      return model
    } catch (e) {
      error.value = describeError(e)
      return undefined
    } finally {
      importing.value = false
    }
  }

  function removeImported(id: string) {
    removeImportedModel(id)
    sync()
  }

  function clearImported() {
    clearImportedModels()
    sync()
  }

  function clearError() {
    error.value = null
  }

  return {
    imported,
    importing,
    error,
    importFromUrl,
    removeImported,
    clearImported,
    clearError,
  }
})
