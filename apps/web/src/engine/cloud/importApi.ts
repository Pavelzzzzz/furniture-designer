/**
 * Фаза 7: клиент импорта техники по ссылке.
 * POST /api/import/appliance { url } -> { url, html }
 *
 * Бэкенд проксирует страницу магазина (серверный whitelist хостов
 * 5element.by / 21vek.by защищает от SSRF), а разбор JSON-LD выполняется
 * на фронтенде (engine/appliances/import.ts).
 */
import { request } from './api'

export interface ImportPageResponse {
  /** Исходный URL страницы товара. */
  url: string
  /** HTML страницы (ограничен бэкендом: 15 с, до 5 редиректов, 4 МБ). */
  html: string
}

export const importApi = {
  fetchPage: (base: string, url: string) =>
    request<ImportPageResponse>(base, '/import/appliance', {
      method: 'POST',
      body: { url },
    }),
}
