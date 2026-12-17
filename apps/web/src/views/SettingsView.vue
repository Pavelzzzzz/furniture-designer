<script setup lang="ts">
import type { CurrencyCode } from '@/engine/pricing/currency'
import { CURRENCIES } from '@/engine/pricing/currency'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const uiStore = useUIStore()
const projectStore = useProjectStore()

// BYN is the base currency; alternatives follow in the catalog order (RUB first).
const alternativeCurrencies = CURRENCIES.filter(c => c.code !== 'BYN')

function onCurrencyChange(e: Event) {
  projectStore.setProjectCurrency(
    (e.target as HTMLSelectElement).value as CurrencyCode,
  )
}

function onRateChange(code: CurrencyCode, e: Event) {
  const value = Number.parseFloat((e.target as HTMLInputElement).value)
  projectStore.setExchangeRate(code, value)
}
</script>

<template>
  <div class="p-6">
    <h2 class="text-xl font-bold mb-4">
      Настройки
    </h2>
    <div class="panel">
      <div class="form-group">
        <label class="form-label">Тема</label>
        <select
          class="form-input"
          :value="uiStore.theme"
          @change="
            (e) =>
              uiStore.setTheme(
                (e.target as HTMLSelectElement).value as 'light' | 'dark',
              )
          "
        >
          <option value="light">
            Светлая
          </option>
          <option value="dark">
            Тёмная
          </option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Язык</label>
        <select
          class="form-input"
          :value="uiStore.language"
          @change="
            (e) =>
              (uiStore.language = (e.target as HTMLSelectElement).value as
                'ru' | 'en')
          "
        >
          <option value="ru">
            Русский
          </option>
          <option value="en">
            English
          </option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Валюта проекта</label>
        <select
          class="form-input"
          :value="projectStore.project.currency"
          @change="onCurrencyChange"
        >
          <option v-for="cur in CURRENCIES" :key="cur.code" :value="cur.code">
            {{ cur.code }} — {{ cur.name }}
          </option>
        </select>
        <p class="text-xs text-muted">
          Все цены в проекте пересчитываются в выбранную валюту. Курсы хранятся
          в проекте и настраиваются вручную.
        </p>
      </div>
      <div class="form-group">
        <label class="form-label">Курсы (за 1 BYN)</label>
        <div class="rates-grid">
          <div
            v-for="cur in alternativeCurrencies"
            :key="cur.code"
            class="rate-row"
          >
            <label class="text-sm">1 BYN = {{ cur.code }}</label>
            <input
              class="form-input rate-input"
              type="number"
              min="0.0001"
              step="any"
              :value="projectStore.project.exchangeRates[cur.code]"
              @change="(e) => onRateChange(cur.code, e)"
            >
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rates-grid {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 320px;
}
.rate-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.rate-input {
  width: 120px;
}
</style>
