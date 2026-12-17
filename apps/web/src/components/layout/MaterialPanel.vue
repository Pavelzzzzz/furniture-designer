<script setup lang="ts">
import { formatPrice } from '@/engine/pricing/currency'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

function addCustomMaterial() {
  /* eslint-disable no-alert -- нативные prompt до появления собственной формы материала */
  const name = prompt('Название материала:')
  if (!name)
    return
  const thickness = Number.parseFloat(prompt('Толщина (мм):') || '16')
  const price = Number.parseFloat(
    prompt('Цена за лист (в валюте проекта):') || '0',
  )
  /* eslint-enable no-alert */
  projectStore.project.materials.push({
    id: crypto.randomUUID(),
    name,
    type: 'ldsp',
    thickness,
    pricePerSheet: price,
    sheetSize: { width: 2800, height: 2070 },
  })
  uiStore.addToast('success', `Материал добавлен: ${name}`)
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="flex items-center justify-between mb-2">
        <div class="toolbar-title mb-0">
          Материалы
        </div>
        <button class="btn btn-ghost btn-sm" @click="addCustomMaterial">
          + Добавить
        </button>
      </div>

      <div class="flex flex-col gap-2">
        <div
          v-for="mat in projectStore.materials"
          :key="mat.id"
          class="panel p-3 flex items-center justify-between cursor-pointer hover:shadow-md transition-shadow"
          :class="{
            'border-l-4 border-l-blue-500':
              projectStore.project.settings.defaultMaterialId === mat.id,
          }"
          @click="projectStore.project.settings.defaultMaterialId = mat.id"
        >
          <div class="flex items-center gap-3">
            <div
              class="w-8 h-8 rounded border border-gray-300"
              :style="{ backgroundColor: mat.color || '#ddd' }"
            />
            <div>
              <div class="text-sm font-medium">
                {{ mat.name }}
              </div>
              <div class="text-xs text-muted">
                {{ mat.thickness }}мм · {{ mat.vendor || "—" }} ·
                {{
                  mat.pricePerSheet
                    ? formatPrice(
                      projectStore.convertPrice(
                        mat.pricePerSheet,
                        mat.priceCurrency,
                      ),
                      projectStore.project.currency,
                    )
                    : "—"
                }}
              </div>
            </div>
          </div>
          <div
            v-if="projectStore.project.settings.defaultMaterialId === mat.id"
            class="text-blue-500"
          >
            ✓
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
