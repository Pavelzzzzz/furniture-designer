import type {
  PriceBookDto,
  QuoteResponseDto,
  QuoteTotals,
} from '@/engine/pricing/quote'
/**
 * Фаза 1: стор сметы производства.
 * - priceBook: прайс-бук поставщиков с бэкенда (GET /api/prices).
 * - quote: смета по проекту (POST /api/quote) с fallback на локальный расчёт,
 *   если бэкенд недоступен.
 * Выбор поставщиков по строкам хранится в project.purchaseVariants (персистится).
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { pricingApi } from '@/engine/cloud/pricingApi'
import {
  buildQuoteRequest,
  localQuote,
  quoteTotals,
} from '@/engine/pricing/quote'
import { useCloudStore } from '@/stores/cloud'
import { useProjectStore } from '@/stores/project'

export const usePricingStore = defineStore('pricing', () => {
  const cloudStore = useCloudStore()
  const projectStore = useProjectStore()

  const priceBook = ref<PriceBookDto | null>(null)
  const quote = ref<QuoteResponseDto | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  /** true, если текущая смета посчитана локально (бэкенд недоступен). */
  const usingLocalFallback = ref(false)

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
      error.value = e instanceof Error ? e.message : 'Ошибка загрузки цен'
      priceBook.value = null
      return false
    } finally {
      loading.value = false
    }
  }

  /**
   * Считает смету: сначала бэкенд (реальные цены поставщиков), при неудаче —
   * локальный расчёт по ценам проекта и ставкам услуг из настроек.
   */
  async function requestQuote(): Promise<QuoteResponseDto> {
    loading.value = true
    error.value = null
    const project = projectStore.project
    try {
      const req = buildQuoteRequest(project)
      const res = await pricingApi.quote(cloudStore.apiBase, req)
      quote.value = res
      usingLocalFallback.value = false
      return res
    } catch (e) {
      // Бэкенд недоступен — офлайн-расчёт, смета остаётся корректной по форме.
      const res = localQuote(project, project.settings.serviceRates)
      quote.value = res
      usingLocalFallback.value = true
      error.value = e instanceof Error ? e.message : 'Ошибка расчёта'
      return res
    } finally {
      loading.value = false
    }
  }

  function clearQuote() {
    quote.value = null
    error.value = null
    usingLocalFallback.value = false
  }

  return {
    priceBook,
    quote,
    loading,
    error,
    usingLocalFallback,
    totals,
    loadPriceBook,
    requestQuote,
    clearQuote,
  }
})
