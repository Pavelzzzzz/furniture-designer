import type {
  PriceBookDto,
  QuoteResponseDto,
  QuoteTotals,
} from '@/engine/pricing/quote'
/**
 * Стор сметы производства.
 * - priceBook: прайс-бук поставщиков с бэкенда (GET /api/prices).
 * - quote: смета по проекту с бэкенда (POST /api/quote); при недоступности
 *   backend смета не подменяется локальным расчётом — остаётся error для UI.
 * Выбор поставщиков по строкам хранится в project.purchaseVariants (персистится).
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { pricingApi } from '@/engine/cloud/pricingApi'
import {
  buildQuoteRequest,
  quoteTotals,
} from '@/engine/pricing/quote'
import { t } from '@/i18n'
import { useCloudStore } from '@/stores/cloud'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'

export const usePricingStore = defineStore('pricing', () => {
  const cloudStore = useCloudStore()
  const projectStore = useProjectStore()
  const kbStore = useKbStore()
  const catalog = kbStore.catalog

  const priceBook = ref<PriceBookDto | null>(null)
  const quote = ref<QuoteResponseDto | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const totals = computed<QuoteTotals>(() =>
    quoteTotals(
      quote.value,
      projectStore.project.purchaseVariants,
    ),
  )

  async function loadPriceBook(): Promise<boolean> {
    loading.value = true
    error.value = null
    try {
      priceBook.value = await pricingApi.priceBook(cloudStore.apiBase)
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : t('stores.pricing.loadPricesFailed')
      priceBook.value = null
      return false
    } finally {
      loading.value = false
    }
  }

  /** Считает смету на backend; при ошибке quote остаётся пустым, error — для UI. */
  async function requestQuote(): Promise<QuoteResponseDto | null> {
    loading.value = true
    error.value = null
    try {
      // Каталог фурнитуры — из базы знаний, не из проекта.
      const req = buildQuoteRequest(projectStore.project, catalog.hardware())
      const res = await pricingApi.quote(cloudStore.apiBase, req)
      quote.value = res
      return res
    } catch (e) {
      quote.value = null
      error.value = e instanceof Error ? e.message : t('stores.pricing.calculateFailed')
      return null
    } finally {
      loading.value = false
    }
  }

  function clearQuote() {
    quote.value = null
    error.value = null
  }

  return {
    priceBook,
    quote,
    loading,
    error,
    totals,
    loadPriceBook,
    requestQuote,
    clearQuote,
  }
})
