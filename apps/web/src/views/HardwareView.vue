<script setup lang="ts">
import { computed } from 'vue'
import { selectAllHardware } from '@/engine/hardware/selector'
import { formatPrice } from '@/engine/pricing/currency'
import { t } from '@/i18n'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog

// Каталог фурнитуры — из базы знаний (backend), не из проекта.
const grouped = computed(() =>
  selectAllHardware(
    projectStore.modules,
    catalog.hardware(),
    projectStore.project.hardwareSelection,
  ),
)

const byBrand = computed(() => {
  const map = new Map<string, typeof grouped.value>()
  grouped.value.forEach((h) => {
    const key = h.item.brand
    if (!map.has(key))
      map.set(key, [])
    map.get(key)!.push(h)
  })
  return Array.from(map.entries())
})

const total = computed(() =>
  grouped.value.reduce(
    (s, h) =>
      s
      + projectStore.convertPrice(h.item.price, h.item.priceCurrency)
      * h.quantity,
    0,
  ),
)
</script>

<template>
  <div class="hw-view">
    <h2 class="view-title">
      {{ t('hardwareView.title') }}
    </h2>

    <div v-if="grouped.length === 0" class="panel">
      <p class="text-muted">
        {{ t('hardwareView.empty') }}
      </p>
    </div>

    <template v-else>
      <div class="panel summary mb-4">
        <div class="prop-grid">
          <div>
            <div class="prop-label">
              {{ t('hardwareView.positions') }}
            </div>
            <div class="prop-value">
              {{ grouped.length }}
            </div>
          </div>
          <div>
            <div class="prop-label">
              {{ t('hardwareView.totalCost') }}
            </div>
            <div class="prop-value">
              {{ formatPrice(total, projectStore.project.currency) }}
            </div>
          </div>
        </div>
      </div>

      <div v-for="[brand, items] in byBrand" :key="brand" class="brand-block">
        <h3 class="brand-title">
          {{ brand }}
        </h3>
        <div class="panel">
          <div v-for="row in items" :key="row.item.id" class="hw-row">
            <div class="hw-main">
              <div class="hw-name">
                {{ row.item.name }}
              </div>
              <div class="text-xs text-muted">
                {{ t('hardwareView.article', { article: row.item.article, module: row.moduleName }) }}
              </div>
            </div>
            <div class="hw-qty">
              ×{{ row.quantity }}
            </div>
            <div class="hw-price">
              {{
                formatPrice(
                  projectStore.convertPrice(
                    row.item.price,
                    row.item.priceCurrency,
                  ) * row.quantity,
                  projectStore.project.currency,
                )
              }}
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.hw-view {
  padding: 24px;
  height: 100%;
  overflow-y: auto;
}
.view-title {
  font-size: 20px;
  font-weight: 700;
  margin-bottom: 20px;
}
.summary {
  max-width: 640px;
}
.brand-block {
  margin-bottom: 16px;
  max-width: 760px;
}
.brand-title {
  font-size: 13px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--color-text-muted);
  margin-bottom: 8px;
}
.hw-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--color-border);
}
.hw-row:last-child {
  border-bottom: none;
}
.hw-main {
  flex: 1;
  min-width: 0;
}
.hw-name {
  font-size: 13px;
  font-weight: 500;
}
.hw-qty {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-primary-text);
}
.hw-price {
  font-size: 13px;
  font-weight: 600;
  min-width: 70px;
  text-align: right;
}
</style>
