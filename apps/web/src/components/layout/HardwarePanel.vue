<script setup lang="ts">
import { formatPrice } from '@/engine/pricing/currency'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()

const categories = [
  { key: 'hinge', label: 'Петли' },
  { key: 'drawer_slide', label: 'Направляющие' },
  { key: 'lift_system', label: 'Подъёмники' },
  { key: 'sliding_door', label: 'Раздвижные системы' },
  { key: 'leg', label: 'Ножки' },
  { key: 'connector', label: 'Соединители' },
  { key: 'handle', label: 'Ручки' },
] as const

function getByCategory(cat: string) {
  return projectStore.hardware.filter(h => h.category === cat)
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="toolbar-title">
        Фурнитура
      </div>

      <div v-for="cat in categories" :key="cat.key" class="mb-4">
        <div class="text-xs font-semibold text-muted mb-2 uppercase">
          {{ cat.label }}
        </div>
        <div class="flex flex-col gap-2">
          <div
            v-for="hw in getByCategory(cat.key)"
            :key="hw.id"
            class="panel p-2 flex items-center justify-between"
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
    </div>
  </div>
</template>
