<script setup lang="ts">
import { computed } from 'vue'
import { formatPrice } from '@/engine/pricing/currency'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog

const categories = [
  { key: 'hinge', label: 'Петли' },
  { key: 'drawer_slide', label: 'Направляющие' },
  { key: 'lift_system', label: 'Подъёмники' },
  { key: 'sliding_door', label: 'Раздвижные системы' },
  { key: 'leg', label: 'Ножки' },
  { key: 'connector', label: 'Соединители' },
  { key: 'handle', label: 'Ручки' },
] as const

// Источник фурнитуры — база знаний (backend /api/kb/hardware), не проект.
const hardwareCatalog = computed(() => catalog.hardware())

function getByCategory(cat: string) {
  return hardwareCatalog.value.filter(h => h.category === cat)
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="toolbar-title">
        Фурнитура
        <span data-testid="hardware-count" class="text-xs text-muted">({{ hardwareCatalog.length }})</span>
      </div>

      <!-- Ошибка базы знаний (backend недоступен): без fallback, только ретрай -->
      <div v-if="kbStore.error" data-testid="kb-error" class="kb-error">
        Каталог не загружен: {{ kbStore.error }}
        <button
          data-testid="kb-retry"
          class="btn btn-secondary btn-sm"
          @click="() => void kbStore.load()"
        >
          Повторить
        </button>
      </div>

      <div
        v-else-if="hardwareCatalog.length === 0"
        data-testid="kb-empty"
        class="text-xs text-muted p-2"
      >
        Каталога фурнитуры пока нет — он заполняется в админке.
      </div>

      <template v-else>
        <div v-for="cat in categories" :key="cat.key" class="mb-4">
          <div
            class="text-xs font-semibold text-muted mb-2 uppercase"
            :data-testid="`hardware-section-${cat.key}`"
          >
            {{ cat.label }}
          </div>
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
</style>
