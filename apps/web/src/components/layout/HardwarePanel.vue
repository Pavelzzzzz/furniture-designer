<script setup lang="ts">
import type { HardwareCategory } from '@/engine/model/project'
import { computed } from 'vue'
import { formatPrice } from '@/engine/pricing/currency'
import { t } from '@/i18n'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog

const categories = computed(() => [
  { key: 'hinge', label: t('hardwarePanel.categories.hinge') },
  { key: 'drawer_slide', label: t('hardwarePanel.categories.drawer_slide') },
  { key: 'lift_system', label: t('hardwarePanel.categories.lift_system') },
  { key: 'sliding_door', label: t('hardwarePanel.categories.sliding_door') },
  { key: 'leg', label: t('hardwarePanel.categories.leg') },
  { key: 'connector', label: t('hardwarePanel.categories.connector') },
  { key: 'handle', label: t('hardwarePanel.categories.handle') },
] as const)

// Источник фурнитуры — база знаний (backend /api/kb/hardware), не проект.
const hardwareCatalog = computed(() => catalog.hardware())

function getByCategory(cat: string) {
  return hardwareCatalog.value.filter(h => h.category === cat)
}

function selectedModel(category: HardwareCategory): string {
  return projectStore.project.hardwareSelection[category] ?? ''
}

function pickModel(category: HardwareCategory, event: Event) {
  projectStore.setHardwareSelection(
    category,
    (event.target as HTMLSelectElement).value,
  )
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('hardwarePanel.title') }}
        <span data-testid="hardware-count" class="text-xs text-muted">({{ hardwareCatalog.length }})</span>
      </div>

      <!-- Ошибка базы знаний (backend недоступен): без fallback, только ретрай -->
      <div v-if="kbStore.error" data-testid="kb-error" class="kb-error">
        {{ t('hardwarePanel.catalogNotLoaded', { error: kbStore.error }) }}
        <button
          data-testid="kb-retry"
          class="btn btn-secondary btn-sm"
          @click="() => void kbStore.load()"
        >
          {{ t('hardwarePanel.retry') }}
        </button>
      </div>

      <div
        v-else-if="hardwareCatalog.length === 0"
        data-testid="kb-empty"
        class="text-xs text-muted p-2"
      >
        {{ t('hardwarePanel.empty') }}
      </div>

      <template v-else>
        <div v-for="cat in categories" :key="cat.key" class="mb-4">
          <div
            class="text-xs font-semibold text-muted mb-2 uppercase"
            :data-testid="`hardware-section-${cat.key}`"
          >
            {{ cat.label }}
          </div>
          <label class="hardware-pick">
            <span class="text-xs text-muted">{{ t('hardwarePanel.pickModel') }}</span>
            <select
              class="form-input hardware-select"
              :data-testid="`hardware-select-${cat.key}`"
              :value="selectedModel(cat.key)"
              @change="pickModel(cat.key, $event)"
            >
              <option value="">
                {{ t('hardwarePanel.auto') }}
              </option>
              <option v-for="hw in getByCategory(cat.key)" :key="hw.id" :value="hw.id">
                {{ hw.name }} — {{ hw.brand }}
              </option>
            </select>
          </label>
          <div class="flex flex-col gap-2">
            <div
              v-for="hw in getByCategory(cat.key)"
              :key="hw.id"
              class="panel p-2 flex items-center justify-between"
              :data-testid="`hardware-item-${hw.id}`"
            >
              <div>
                <div class="text-sm font-medium">
                  {{ hw.name }}
                </div>
                <div class="text-xs text-muted">
                  {{ hw.brand }} · {{ hw.article }} ·
                  {{
                    hw.price
                      ? formatPrice(
                        projectStore.convertPrice(hw.price, hw.priceCurrency),
                        projectStore.project.currency,
                      )
                      : "—"
                  }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.kb-error {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  padding: 6px 8px;
  border: 1px solid var(--color-danger, #dc2626);
  border-radius: var(--radius-sm);
  color: var(--color-text-muted);
  font-size: 11px;
}
.hardware-pick {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
}
.hardware-select {
  width: 100%;
  font-size: 12px;
  padding: 5px 8px;
}
</style>
