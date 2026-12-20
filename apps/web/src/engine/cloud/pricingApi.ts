/**
 * Клиент цен (Postgres-бэкенд).
 * GET  /api/prices — прайс-бук поставщиков (материалы, фурнитура, услуги).
 * POST /api/quote   — смета производства по позициям проекта.
 *
 * Backend обязателен: при недоступности вызывающий код показывает ошибку
 * и не подменяет смету локальным расчётом (localQuote — только юнит-тесты).
 */
import type {
  PriceBookDto,
  QuoteRequestDto,
  QuoteResponseDto,
} from '@/engine/pricing/quote'
import { request } from '@/engine/cloud/api'

export const pricingApi = {
  priceBook: (base: string) =>
    request<PriceBookDto>(base, '/prices', { method: 'GET' }),
  quote: (base: string, req: QuoteRequestDto) =>
    request<QuoteResponseDto>(base, '/quote', {
      method: 'POST',
      body: req,
    }),
}
