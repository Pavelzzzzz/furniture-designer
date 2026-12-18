<script setup lang="ts">
import type { ApplianceCategory, ApplianceModel } from '@/engine/appliances/catalog'
import { computed, ref } from 'vue'
import {
  APPLIANCE_CATALOG,
  APPLIANCE_CATEGORIES,
  applianceBestOffer,
  appliancesByCategory,
} from '@/engine/appliances/catalog'
import { applianceToModule } from '@/engine/appliances/module'
import { formatPrice } from '@/engine/pricing/currency'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

const activeCategory = ref<ApplianceCategory | 'all'>('all')

const models = computed(() => appliancesByCategory(activeCategory.value))

function addAppliance(model: ApplianceModel) {
  const id = projectStore.addModule(
    applianceToModule(model, projectStore.modules),
  )
  projectStore.setCurrentModule(id)
  uiStore.addToast('success', `Добавлена техника: ${model.name}`)
}
</script>

<template>
  <div class="appliance-panel">
    <div class="toolbar-title">
      Каталог техники
    </div>
    <p class="text-xs text-muted catalog-note">
      Встроенные модели: цены в BYN стартовые, сравнение 5element.by и
      21vek.by. Прибор добавляется в проект как модуль техники.
    </p>

    <div class="category-filters">
      <button
        class="filter-btn"
        :class="{ active: activeCategory === 'all' }"
        data-testid="appliance-filter-all"
        @click="activeCategory = 'all'"
      >
        Все
      </button>
      <button
        v-for="c in APPLIANCE_CATEGORIES"
        :key="c.id"
        class="filter-btn"
        :class="{ active: activeCategory === c.id }"
        :data-testid="`appliance-filter-${c.id}`"
        @click="activeCategory = c.id"
      >
        {{ c.icon }} {{ c.label }}
      </button>
    </div>

    <div class="catalog-count text-xs text-muted" data-testid="appliance-count">
      {{ models.length }} из {{ APPLIANCE_CATALOG.length }} моделей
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
            </div>
            <div class="text-xs text-muted">
              {{ m.brand }} · {{ m.model }}
            </div>
          </div>
        </div>

        <div class="card-specs text-xs">
          <span>{{ m.dimensions.width }}×{{ m.dimensions.height }}×{{ m.dimensions.depth }} мм</span>
          <span v-if="m.energyClass">кл. {{ m.energyClass }}</span>
          <span v-if="m.powerW">{{ m.powerW }} Вт</span>
        </div>

        <div class="card-features text-xs text-muted">
          {{ m.features.join(' · ') }}
        </div>

        <div class="offers">
          <div
            v-for="o in m.offers"
            :key="o.storeId"
            class="offer-row"
            :class="{ best: o.storeId === applianceBestOffer(m).storeId }"
          >
            <span class="offer-store">{{ o.storeName }}</span>
            <span class="offer-price">{{ formatPrice(o.price, 'BYN') }}</span>
            <span
              v-if="o.storeId === applianceBestOffer(m).storeId"
              class="best-badge"
            >лучшая</span>
          </div>
        </div>

        <button
          class="btn btn-primary btn-sm add-btn"
          :data-testid="`appliance-add-${m.id}`"
          @click="addAppliance(m)"
        >
          Добавить в проект
        </button>
      </article>
    </div>
    <p v-else class="text-sm text-muted">
      Нет моделей в выбранной категории.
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
  color: var(--color-primary);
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
</style>
