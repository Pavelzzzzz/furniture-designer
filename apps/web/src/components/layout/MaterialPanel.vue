<script setup lang="ts">
import type { MaterialSection } from '@/engine/materials/catalog'
import type { CurrencyCode } from '@/engine/pricing/currency'
import { computed, ref } from 'vue'
import { MATERIAL_SECTIONS } from '@/engine/materials/catalog'
import { formatPrice } from '@/engine/pricing/currency'
import { useCloudStore } from '@/stores/cloud'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog
const cloudStore = useCloudStore()
const uiStore = useUIStore()

const activeSection = ref<MaterialSection | 'project'>('project')

const sectionMaterials = computed(() =>
  activeSection.value === 'project'
    ? []
    : catalog.materialsBySection(activeSection.value),
)

function priceOf(
  price: number | undefined,
  currency: CurrencyCode | undefined,
): string {
  if (!price)
    return '—'
  return formatPrice(
    projectStore.convertPrice(price, currency),
    projectStore.project.currency,
  )
}

function isInProject(id: string): boolean {
  return projectStore.materials.some(m => m.id === id)
}

function addFromCatalog(id: string) {
  const entry = sectionMaterials.value.find(m => m.id === id)
  if (!entry || isInProject(id))
    return
  projectStore.project.materials.push({ ...entry })
  cloudStore.scheduleAutosave()
  uiStore.addToast('success', `Добавлено в проект: ${entry.name}`)
}

function removeMaterial(id: string) {
  const idx = projectStore.project.materials.findIndex(m => m.id === id)
  if (idx < 0)
    return
  const [removed] = projectStore.project.materials.splice(idx, 1)
  if (projectStore.project.settings.defaultMaterialId === id) {
    projectStore.project.settings.defaultMaterialId
      = projectStore.project.materials[0]?.id || ''
  }
  cloudStore.scheduleAutosave()
  uiStore.addToast('info', `Материал удалён: ${removed?.name ?? id}`)
}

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
    priceCurrency: projectStore.project.currency,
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
          + Свой
        </button>
      </div>

      <div class="mat-tabs">
        <button
          class="mat-tab"
          :class="{ active: activeSection === 'project' }"
          @click="activeSection = 'project'"
        >
          В проекте
        </button>
        <button
          v-for="s in MATERIAL_SECTIONS"
          :key="s.id"
          class="mat-tab"
          :class="{ active: activeSection === s.id }"
          @click="activeSection = s.id"
        >
          {{ s.label }}
        </button>
      </div>

      <!-- Materials already in the project -->
      <div v-if="activeSection === 'project'" class="flex flex-col gap-2">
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
          <div class="flex items-center gap-3 min-w-0">
            <div
              class="w-8 h-8 rounded border border-gray-300 shrink-0"
              :style="{ backgroundColor: mat.color || '#ddd' }"
            />
            <div class="min-w-0">
              <div class="text-sm font-medium truncate">
                {{ mat.name }}
              </div>
              <div class="text-xs text-muted truncate">
                {{ mat.thickness }}мм · {{ mat.vendor || "—" }} ·
                {{ priceOf(mat.pricePerSheet, mat.priceCurrency) }}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <span
              v-if="projectStore.project.settings.defaultMaterialId === mat.id"
              class="text-blue-500"
            >✓</span>
            <button
              class="btn btn-ghost btn-sm"
              title="Удалить из проекта"
              @click.stop="removeMaterial(mat.id)"
            >
              ✕
            </button>
          </div>
        </div>
        <div
          v-if="projectStore.materials.length === 0"
          class="text-xs text-muted p-2"
        >
          Материалов нет — добавьте из каталога ниже.
        </div>
      </div>

      <!-- Ошибка базы знаний (backend недоступен): без fallback, только ретрай -->
      <div v-if="activeSection !== 'project' && kbStore.error" class="kb-error">
        Каталог не загружен: {{ kbStore.error }}
        <button class="btn btn-secondary btn-sm" @click="() => void kbStore.load()">
          Повторить
        </button>
      </div>

      <!-- Catalog sections (SPEC 3.5) -->
      <div v-else class="flex flex-col gap-2">
        <div
          v-for="mat in sectionMaterials"
          :key="mat.id"
          class="panel p-3 flex items-center justify-between"
        >
          <div class="flex items-center gap-3 min-w-0">
            <div
              class="w-8 h-8 rounded border border-gray-300 shrink-0"
              :style="{ backgroundColor: mat.color || '#ddd' }"
            />
            <div class="min-w-0">
              <div class="text-sm font-medium truncate">
                {{ mat.name }}
              </div>
              <div class="text-xs text-muted truncate">
                {{ mat.thickness }}мм · {{ mat.vendor || "—" }} ·
                {{ priceOf(mat.pricePerSheet, mat.priceCurrency) }}
              </div>
            </div>
          </div>
          <button
            v-if="!isInProject(mat.id)"
            class="btn btn-secondary btn-sm shrink-0"
            @click="addFromCatalog(mat.id)"
          >
            + В проект
          </button>
          <span v-else class="text-xs text-muted shrink-0">✓</span>
        </div>
      </div>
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
.mat-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  margin-bottom: 10px;
}
.mat-tab {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-family: inherit;
  font-size: 10px;
  padding: 3px 7px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: all var(--transition-fast);
}
.mat-tab:hover {
  color: var(--color-text);
}
.mat-tab.active {
  background: var(--color-primary-light);
  border-color: var(--color-primary);
  color: var(--color-primary-text);
  font-weight: 600;
}
</style>
