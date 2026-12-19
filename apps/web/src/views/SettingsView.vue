<script setup lang="ts">
import type { CurrencyCode } from '@/engine/pricing/currency'
import { onMounted, ref } from 'vue'
import { CURRENCIES } from '@/engine/pricing/currency'
import { useCloudStore } from '@/stores/cloud'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const uiStore = useUIStore()
const projectStore = useProjectStore()
const cloudStore = useCloudStore()

// BYN is the base currency; alternatives follow in the catalog order (RUB first).
const alternativeCurrencies = CURRENCIES.filter(c => c.code !== 'BYN')

const cloudEmail = ref('')
const cloudPassword = ref('')
const apiBaseInput = ref(cloudStore.apiBase)

function onCurrencyChange(e: Event) {
  projectStore.setProjectCurrency(
    (e.target as HTMLSelectElement).value as CurrencyCode,
  )
}

function onRateChange(code: CurrencyCode, e: Event) {
  const value = Number.parseFloat((e.target as HTMLInputElement).value)
  projectStore.setExchangeRate(code, value)
}

function onServiceRateChange(
  service: 'cutting' | 'edgeBanding' | 'boring',
  e: Event,
) {
  const value = Number.parseFloat((e.target as HTMLInputElement).value)
  projectStore.setServiceRate(service, value)
}

function applyApiBase() {
  cloudStore.setApiBase(apiBaseInput.value)
  apiBaseInput.value = cloudStore.apiBase
}

async function login() {
  if (await cloudStore.login(cloudEmail.value, cloudPassword.value))
    cloudPassword.value = ''
}

async function register() {
  if (await cloudStore.register(cloudEmail.value, cloudPassword.value))
    cloudPassword.value = ''
}

function deleteCloudProject(id: string, name: string) {
  // eslint-disable-next-line no-alert -- нативный confirm, как в AppHeader
  if (confirm(`Удалить «${name}» из облака?`))
    void cloudStore.deleteCloudProject(id)
}

function formatCloudDate(iso: string) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('ru-RU')
}

onMounted(() => {
  if (cloudStore.isAuthenticated)
    void cloudStore.refreshSession()
})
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
      <div class="form-group">
        <label class="form-label">Ставки услуг (локальный расчёт, BYN)</label>
        <div class="rates-grid">
          <div class="rate-row">
            <label class="text-sm">Распил ЛДСП, BYN/м²</label>
            <input
              class="form-input rate-input"
              type="number"
              min="0"
              step="0.01"
              data-testid="rate-cutting"
              :value="projectStore.project.settings.serviceRates.cutting"
              @change="(e) => onServiceRateChange('cutting', e)"
            >
          </div>
          <div class="rate-row">
            <label class="text-sm">Кромка ПВХ, BYN/п.м</label>
            <input
              class="form-input rate-input"
              type="number"
              min="0"
              step="0.01"
              data-testid="rate-edge"
              :value="projectStore.project.settings.serviceRates.edgeBanding"
              @change="(e) => onServiceRateChange('edgeBanding', e)"
            >
          </div>
          <div class="rate-row">
            <label class="text-sm">Присадка, BYN/отверстие</label>
            <input
              class="form-input rate-input"
              type="number"
              min="0"
              step="0.01"
              data-testid="rate-boring"
              :value="projectStore.project.settings.serviceRates.boring"
              @change="(e) => onServiceRateChange('boring', e)"
            >
          </div>
        </div>
        <p class="text-xs text-muted">
          Используются офлайн-расчётом сметы, когда сервер цен недоступен.
          Реальные цены поставщиков РБ подтягиваются с бэкенда (/api/prices).
        </p>
      </div>
    </div>

    <div class="panel cloud-panel">
      <h3 class="text-base font-semibold mb-2">
        Облако (ручная синхронизация)
      </h3>
      <div class="form-group">
        <label class="form-label">Адрес API</label>
        <div class="cloud-row">
          <input
            v-model="apiBaseInput"
            class="form-input"
            placeholder="/api"
            :disabled="cloudStore.busy"
          >
          <button
            class="btn btn-secondary btn-sm"
            :disabled="cloudStore.busy"
            @click="applyApiBase"
          >
            Применить
          </button>
        </div>
        <p class="text-xs text-muted">
          По умолчанию /api — тот же сервер. Для локальной разработки:
          http://localhost:3000/api
        </p>
      </div>

      <template v-if="!cloudStore.isAuthenticated">
        <div class="form-group">
          <label class="form-label">Email</label>
          <input
            v-model="cloudEmail"
            class="form-input"
            type="email"
            autocomplete="username"
            placeholder="you@example.com"
          >
        </div>
        <div class="form-group">
          <label class="form-label">Пароль</label>
          <input
            v-model="cloudPassword"
            class="form-input"
            type="password"
            autocomplete="current-password"
            placeholder="Минимум 8 символов"
          >
        </div>
        <div class="cloud-actions">
          <button
            class="btn btn-primary btn-sm"
            :disabled="cloudStore.busy || !cloudEmail || !cloudPassword"
            @click="login"
          >
            Войти
          </button>
          <button
            class="btn btn-secondary btn-sm"
            :disabled="cloudStore.busy || !cloudEmail || !cloudPassword"
            @click="register"
          >
            Зарегистрироваться
          </button>
        </div>
      </template>

      <template v-else>
        <div class="cloud-account">
          <span class="text-sm">
            Вы вошли как <strong>{{ cloudStore.user?.email }}</strong>
          </span>
          <button
            class="btn btn-ghost btn-sm"
            :disabled="cloudStore.busy"
            @click="cloudStore.logout()"
          >
            Выйти
          </button>
        </div>
        <div class="cloud-actions">
          <button
            class="btn btn-primary btn-sm"
            :disabled="cloudStore.busy"
            @click="cloudStore.saveCurrentProject()"
          >
            Сохранить проект в облако
          </button>
          <button
            class="btn btn-secondary btn-sm"
            :disabled="cloudStore.busy"
            @click="cloudStore.fetchProjects()"
          >
            Обновить список
          </button>
        </div>
        <div v-if="cloudStore.projects.length" class="cloud-projects">
          <div
            v-for="p in cloudStore.projects"
            :key="p.id"
            class="cloud-project"
          >
            <div class="cloud-project-info">
              <span class="text-sm">{{ p.name }}</span>
              <span class="text-xs text-muted">{{
                formatCloudDate(p.updated_at)
              }}</span>
            </div>
            <div class="cloud-project-actions">
              <button
                class="btn btn-secondary btn-sm"
                :disabled="cloudStore.busy"
                @click="cloudStore.loadCloudProject(p.id)"
              >
                Загрузить
              </button>
              <button
                class="btn btn-danger btn-sm"
                :disabled="cloudStore.busy"
                @click="deleteCloudProject(p.id, p.name)"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
        <p v-else class="text-xs text-muted">
          В облаке пока нет проектов.
        </p>
      </template>

      <p v-if="cloudStore.error" class="cloud-error text-sm">
        {{ cloudStore.error }}
      </p>
      <p v-if="cloudStore.status" class="cloud-status text-sm">
        {{ cloudStore.status }}
      </p>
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
.cloud-panel {
  margin-top: 16px;
  max-width: 560px;
}
.cloud-row {
  display: flex;
  gap: 8px;
}
.cloud-row .form-input {
  flex: 1;
}
.cloud-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.cloud-account {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.cloud-projects {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cloud-project {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
}
.cloud-project-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.cloud-project-actions {
  display: flex;
  flex-shrink: 0;
  gap: 6px;
}
.cloud-error {
  margin-top: 8px;
  color: var(--color-danger-text);
}
.cloud-status {
  margin-top: 8px;
  color: var(--color-success-text);
}
</style>
