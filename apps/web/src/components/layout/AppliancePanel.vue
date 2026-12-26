<script setup lang="ts">
import type { ApplianceCategory, ApplianceModel } from '@/engine/appliances/catalog'
import { computed, ref } from 'vue'
import { APPLIANCE_CATEGORIES } from '@/engine/appliances/catalog'
import { applianceToModule } from '@/engine/appliances/module'
import { formatPrice } from '@/engine/pricing/currency'
import { t } from '@/i18n'
import { useApplianceStore } from '@/stores/appliances'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog
const uiStore = useUIStore()
const applianceStore = useApplianceStore()

const activeCategory = ref<ApplianceCategory | 'all'>('all')
const importUrl = ref('')

// Явное слияние каталога из базы знаний и пользовательского импорта:
// appliancesByCategory читает реестр, но его массив не реактивен —
// для шаблона берём список из сторов.
const catalogModels = computed(() => catalog.appliances())

const models = computed(() => {
  const all = [...catalogModels.value, ...applianceStore.imported]
  if (activeCategory.value === 'all')
    return all
  return all.filter(m => m.category === activeCategory.value)
})

const totalCount = computed(
  () => catalogModels.value.length + applianceStore.imported.length,
)

function isImported(m: ApplianceModel): boolean {
  return m.id.startsWith('import:')
}

/** Лучшее предложение по цене, приведённой к валюте проекта. */
function bestOfferId(m: ApplianceModel): string | undefined {
  let bestId: string | undefined
  let bestPrice = Number.POSITIVE_INFINITY
  for (const o of m.offers) {
    const converted = projectStore.convertPrice(o.price, o.currency)
    if (converted < bestPrice) {
      bestPrice = converted
      bestId = o.storeId
    }
  }
  return bestId
}

async function doImport() {
  const model = await applianceStore.importFromUrl(importUrl.value)
  if (model) {
    uiStore.addToast('success', t('appliancePanel.imported', { name: model.name }))
    importUrl.value = ''
  }
}

function addAppliance(model: ApplianceModel) {
  const id = projectStore.addModule(
    applianceToModule(model, projectStore.modules),
  )
  projectStore.setCurrentModule(id)
  uiStore.addToast('success', t('appliancePanel.added', { name: model.name }))
}

function removeImported(m: ApplianceModel) {
  applianceStore.removeImported(m.id)
  uiStore.addToast('info', t('appliancePanel.importedRemoved', { name: m.name }))
}
</script>

<template>
  <div class="appliance-panel">
    <div class="toolbar-title">
      {{ t('appliancePanel.title') }}
    </div>
    <p class="text-xs text-muted catalog-note">
      {{ t('appliancePanel.note') }}
    </p>

    <div class="import-box">
      <label class="text-xs text-muted" for="import-url">{{ t('appliancePanel.importByLink') }}</label>
      <div class="import-row">
        <input
          id="import-url"
          v-model="importUrl"
          class="import-input"
          type="url"
          :placeholder="t('appliancePanel.importPlaceholder')"
          data-testid="import-url-input"
          :disabled="applianceStore.importing"
          @input="applianceStore.clearError()"
          @keyup.enter="doImport"
        >
        <button
          class="btn btn-secondary btn-sm"
          data-testid="import-url-btn"
          :disabled="applianceStore.importing || !importUrl.trim()"
          @click="doImport"
        >
          {{ applianceStore.importing ? t('appliancePanel.importing') : t('appliancePanel.import') }}
        </button>
      </div>
      <p v-if="applianceStore.error" class="text-xs import-error" data-testid="import-error">
        {{ applianceStore.error }}
      </p>
      <p class="text-xs text-muted import-hint">
        {{ t('appliancePanel.importHint') }}
      </p>
    </div>

    <div class="category-filters">
      <button
        class="filter-btn"
        :class="{ active: activeCategory === 'all' }"
        data-testid="appliance-filter-all"
        @click="activeCategory = 'all'"
      >
        {{ t('appliancePanel.all') }}
      </button>
      <button
        v-for="c in APPLIANCE_CATEGORIES"
        :key="c.id"
        class="filter-btn"
        :class="{ active: activeCategory === c.id }"
        :data-testid="`appliance-filter-${c.id}`"
        @click="activeCategory = c.id"
      >
        {{ c.icon }} {{ t(`appliancePanel.categories.${c.id}`) }}
      </button>
    </div>

    <div class="catalog-count text-xs text-muted" data-testid="appliance-count">
      {{ t('appliancePanel.count', { shown: models.length, total: totalCount }) }}
    </div>

    <div v-if="models.length" class="catalog-list">
      <article
        v-for="m in models"
        :key="m.id"
        class="appliance-card"
        :data-testid="`appliance-card-${m.id}`"
      >
        <div class="card-head">
          <span class="card-icon">{{ APPLIANCE_CATEGORIES.find(c => c.id === m.category)?.icon }}</span>
          <div class="card-title-wrap">
            <div class="card-name">
              {{ m.name }}
              <span
                v-if="isImported(m)"
                class="imported-badge"
                :data-testid="`appliance-imported-badge-${m.id}`"
              >{{ t('appliancePanel.importedBadge') }}</span>
            </div>
            <div class="text-xs text-muted">
              {{ m.brand }} · {{ m.model }}
            </div>
          </div>
        </div>

        <div class="card-specs text-xs">
          <span>{{ t('appliancePanel.dims', { w: m.dimensions.width, h: m.dimensions.height, d: m.dimensions.depth }) }}</span>
          <span v-if="m.energyClass">{{ t('appliancePanel.energyClass', { cls: m.energyClass }) }}</span>
          <span v-if="m.powerW">{{ t('appliancePanel.power', { w: m.powerW }) }}</span>
        </div>

        <div class="card-features text-xs text-muted">
          {{ m.features.join(' · ') }}
        </div>

        <div class="offers">
          <div
            v-for="o in m.offers"
            :key="o.storeId"
            class="offer-row"
            :class="{ best: o.storeId === bestOfferId(m) }"
          >
            <span class="offer-store">{{ o.storeName }}</span>
            <span class="offer-price">{{ formatPrice(projectStore.convertPrice(o.price, o.currency), projectStore.project.currency) }}</span>
            <span
              v-if="o.storeId === bestOfferId(m)"
              class="best-badge"
            >{{ t('appliancePanel.best') }}</span>
          </div>
          <p v-if="!m.offers.length" class="text-xs text-muted">
            {{ t('appliancePanel.noStorePrice') }}
          </p>
        </div>

        <div class="card-actions">
          <button
            class="btn btn-primary btn-sm add-btn"
            :data-testid="`appliance-add-${m.id}`"
            @click="addAppliance(m)"
          >
            {{ t('appliancePanel.addToProject') }}
          </button>
          <button
            v-if="isImported(m)"
            class="btn btn-danger btn-sm remove-btn"
            :data-testid="`appliance-remove-${m.id}`"
            :title="t('appliancePanel.removeTitle')"
            @click="removeImported(m)"
          >
            {{ t('appliancePanel.removeImport') }}
          </button>
        </div>
      </article>
    </div>
    <p v-else class="text-sm text-muted">
      {{ t('appliancePanel.empty') }}
    </p>
  </div>
</template>

<style scoped>
.appliance-panel {
  padding: 12px;
}
.catalog-note {
  margin: 6px 0 10px;
  line-height: 1.4;
}
.category-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 8px;
}
.filter-btn {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-family: inherit;
  font-size: 11px;
  padding: 3px 7px;
  border-radius: 10px;
  cursor: pointer;
}
.filter-btn:hover {
  border-color: var(--color-primary);
  color: var(--color-text);
}
.filter-btn.active {
  background: var(--color-primary-light);
  border-color: var(--color-primary);
  color: var(--color-primary-text);
  font-weight: 600;
}
.catalog-count {
  margin-bottom: 8px;
}
.catalog-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.appliance-card {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 8px;
  background: var(--color-bg);
}
.card-head {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}
.card-icon {
  font-size: 18px;
  line-height: 1;
}
.card-title-wrap {
  min-width: 0;
}
.card-name {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
}
.card-specs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
  color: var(--color-text);
}
.card-features {
  margin-top: 4px;
  line-height: 1.3;
}
.offers {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.offer-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--color-text-muted);
}
.offer-row.best {
  color: var(--color-text);
  font-weight: 600;
}
.offer-store {
  flex: 1;
  min-width: 0;
}
.offer-price {
  font-variant-numeric: tabular-nums;
}
.best-badge {
  font-size: 9px;
  padding: 1px 5px;
  border-radius: 8px;
  background: #2e7d32;
  color: #fff;
  font-weight: 500;
}
.add-btn {
  width: 100%;
  margin-top: 8px;
}
.card-actions {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.card-actions .add-btn {
  margin-top: 0;
  flex: 1;
}
.remove-btn {
  flex-shrink: 0;
}
.imported-badge {
  font-size: 9px;
  padding: 1px 5px;
  border-radius: 8px;
  background: #6d28d9;
  color: #fff;
  font-weight: 500;
  margin-left: 4px;
  vertical-align: middle;
}
.import-box {
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
  padding: 8px;
  margin-bottom: 10px;
}
.import-row {
  display: flex;
  gap: 6px;
  margin-top: 4px;
}
.import-input {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm, 4px);
  background: var(--color-bg);
  color: var(--color-text);
  font-family: inherit;
  font-size: 11px;
  padding: 4px 8px;
}
.import-input:focus {
  outline: none;
  border-color: var(--color-primary);
}
.import-error {
  color: var(--color-danger-text);
  margin-top: 4px;
  line-height: 1.3;
}
.import-hint {
  margin-top: 4px;
  line-height: 1.3;
}
</style>
