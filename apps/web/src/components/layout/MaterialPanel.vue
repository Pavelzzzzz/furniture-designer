<script setup lang="ts">
import type { MaterialSection } from '@/engine/materials/catalog'
import type { SupplierOption } from '@/engine/materials/countertop'
import type { Material } from '@/engine/model/project'
import type { CurrencyCode } from '@/engine/pricing/currency'
import { computed, onMounted, ref } from 'vue'
import { MATERIAL_SECTIONS } from '@/engine/materials/catalog'
import {
  countertopSlabSizes,
  resolveCountertopMaterial,
  supplierOptionsForMaterial,
  supplierPriceFor,
} from '@/engine/materials/countertop'
import { formatPrice } from '@/engine/pricing/currency'
import { materialSelectionKey } from '@/engine/pricing/quote'
import { t } from '@/i18n'
import { useKbStore } from '@/stores/kb'
import { usePricingStore } from '@/stores/pricing'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog
const pricingStore = usePricingStore()
const uiStore = useUIStore()

const activeSection = ref<MaterialSection | 'project'>('project')

onMounted(() => {
  if (!pricingStore.priceBook && !pricingStore.loading)
    void pricingStore.loadPriceBook()
})

const sectionMaterials = computed(() =>
  activeSection.value === 'project'
    ? []
    : catalog.materialsBySection(activeSection.value),
)

const countertopMaterials = computed(() =>
  projectStore.materials.filter(m => m.type === 'countertop'),
)

const catalogCountertopMaterials = computed(() =>
  catalog.materialsBySection('countertop'),
)

const selectedCountertop = computed(() =>
  resolveCountertopMaterial(
    projectStore.materials,
    projectStore.project.settings.countertopMaterialId,
  ),
)

const slabSizes = computed(() =>
  countertopSlabSizes(
    [...catalogCountertopMaterials.value, ...projectStore.materials],
    selectedCountertop.value,
  ),
)

function sizeKey(width: number, height: number): string {
  return `${Math.round(width)}x${Math.round(height)}`
}

const currentSlabKey = computed(() => {
  const size = selectedCountertop.value?.sheetSize
  return size ? sizeKey(size.width, size.height) : ''
})

const slabPresetValue = computed(() =>
  slabSizes.value.some(s => sizeKey(s.width, s.height) === currentSlabKey.value)
    ? currentSlabKey.value
    : 'custom',
)

const supplierOptions = computed<SupplierOption[]>(() => {
  const material = selectedCountertop.value
  if (!material)
    return []
  return supplierOptionsForMaterial(
    material,
    pricingStore.priceBook,
    catalogCountertopMaterials.value,
  )
})

const selectedSupplierValue = computed(() => {
  const material = selectedCountertop.value
  if (!material)
    return ''
  const key = materialSelectionKey(material.decorCode, material.name)
  const chosen = projectStore.project.purchaseVariants.materials[key]
  if (chosen && supplierOptions.value.some(o => o.id === chosen))
    return chosen
  if (material.supplierId) {
    const byId = supplierOptions.value.find(o => o.id === material.supplierId)
    if (byId)
      return byId.id
  }
  return supplierOptions.value.find(o => o.name === material.vendor)?.id ?? ''
})

const selectedSupplierPrice = computed(() => {
  const material = selectedCountertop.value
  const supplierId = selectedSupplierValue.value
  if (!material || !supplierId)
    return undefined
  return supplierPriceFor(material, supplierId, pricingStore.priceBook)
})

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

function isSelectedMaterial(mat: Material): boolean {
  if (mat.type === 'countertop')
    return selectedCountertop.value?.id === mat.id
  return projectStore.project.settings.defaultMaterialId === mat.id
}

function selectMaterial(mat: Material) {
  if (mat.type === 'countertop')
    projectStore.setCountertopMaterial(mat.id)
  else if (mat.type !== 'edge')
    projectStore.setDefaultMaterial(mat.id)
}

function isInProject(id: string): boolean {
  return projectStore.materials.some(m => m.id === id)
}

function addFromCatalog(id: string) {
  const entry = sectionMaterials.value.find(m => m.id === id)
  if (!entry || isInProject(id))
    return
  projectStore.addMaterial(entry)
  uiStore.addToast('success', t('material.addedToProject', { name: entry.name }))
}

function removeMaterial(id: string) {
  const name = projectStore.materials.find(m => m.id === id)?.name ?? id
  if (!projectStore.removeMaterial(id))
    return
  uiStore.addToast('info', t('material.removed', { name }))
}

function onCountertopMaterialChange(e: Event) {
  projectStore.setCountertopMaterial((e.target as HTMLSelectElement).value)
}

function onSlabPresetChange(e: Event) {
  const value = (e.target as HTMLSelectElement).value
  const [width, height] = value.split('x').map(Number)
  if (
    width !== undefined
    && height !== undefined
    && Number.isFinite(width)
    && Number.isFinite(height)
  ) {
    projectStore.setCountertopSlabSize(width, height)
  }
}

function onSlabSizeInput(dimension: 'width' | 'height', e: Event) {
  const value = Number.parseFloat((e.target as HTMLInputElement).value)
  const current = selectedCountertop.value?.sheetSize ?? { width: 3000, height: 600 }
  if (dimension === 'width')
    projectStore.setCountertopSlabSize(value, current.height)
  else
    projectStore.setCountertopSlabSize(current.width, value)
}

function onSupplierChange(e: Event) {
  const option = supplierOptions.value.find(
    o => o.id === (e.target as HTMLSelectElement).value,
  )
  if (option)
    projectStore.setCountertopSupplier(option)
}

function addCustomMaterial() {
  /* eslint-disable no-alert -- нативные prompt до появления собственной формы материала */
  const name = prompt(t('material.promptName'))
  if (!name)
    return
  const thickness = Number.parseFloat(prompt(t('material.promptThickness')) || '16')
  const price = Number.parseFloat(
    prompt(t('material.promptPrice')) || '0',
  )
  /* eslint-enable no-alert */
  projectStore.addMaterial({
    id: crypto.randomUUID(),
    name,
    type: 'ldsp',
    thickness,
    pricePerSheet: price,
    priceCurrency: projectStore.project.currency,
    sheetSize: { width: 2800, height: 2070 },
  })
  uiStore.addToast('success', t('material.addedCustom', { name }))
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="flex items-center justify-between mb-2">
        <div class="toolbar-title mb-0">
          {{ t('material.title') }}
        </div>
        <button class="btn btn-ghost btn-sm" @click="addCustomMaterial">
          {{ t('material.custom') }}
        </button>
      </div>

      <div class="mat-tabs">
        <button
          class="mat-tab"
          :class="{ active: activeSection === 'project' }"
          data-testid="material-tab-project"
          @click="activeSection = 'project'"
        >
          {{ t('material.inProject') }}
        </button>
        <button
          v-for="s in MATERIAL_SECTIONS"
          :key="s.id"
          class="mat-tab"
          :class="{ active: activeSection === s.id }"
          :data-testid="`material-tab-${s.id}`"
          @click="activeSection = s.id"
        >
          {{ t(`material.sections.${s.id}`) }}
        </button>
      </div>

      <!-- Материалы уже в проекте -->
      <div v-if="activeSection === 'project'" class="flex flex-col gap-2">
        <section
          class="panel countertop-config"
          data-testid="countertop-config"
        >
          <div class="countertop-head">
            <span class="countertop-title">{{ t('material.countertop') }}</span>
            <span class="text-xs text-muted">
              {{ t('material.countertopHint') }}
            </span>
          </div>

          <p v-if="countertopMaterials.length === 0" class="text-xs text-muted">
            {{ t('material.countertopEmpty') }}
          </p>

          <template v-else-if="selectedCountertop">
            <label class="countertop-field">
              <span>{{ t('material.materialLabel') }}</span>
              <select
                class="input input-sm"
                data-testid="countertop-material-select"
                :value="selectedCountertop.id"
                @change="onCountertopMaterialChange"
              >
                <option
                  v-for="mat in countertopMaterials"
                  :key="mat.id"
                  :value="mat.id"
                >
                  {{ mat.name }}
                </option>
              </select>
            </label>

            <label class="countertop-field">
              <span>{{ t('material.slabSize') }}</span>
              <select
                class="input input-sm"
                data-testid="countertop-slab-preset"
                :value="slabPresetValue"
                @change="onSlabPresetChange"
              >
                <option
                  v-for="size in slabSizes"
                  :key="sizeKey(size.width, size.height)"
                  :value="sizeKey(size.width, size.height)"
                >
                  {{ size.width }} × {{ size.height }}
                </option>
                <option v-if="slabPresetValue === 'custom'" value="custom">
                  {{ t('material.customSize') }}
                </option>
              </select>
            </label>

            <div class="countertop-size-row">
              <label class="countertop-field">
                <span>{{ t('material.length') }}</span>
                <input
                  class="input input-sm"
                  type="number"
                  min="1"
                  step="10"
                  data-testid="countertop-slab-width"
                  :value="selectedCountertop.sheetSize?.width ?? ''"
                  @change="onSlabSizeInput('width', $event)"
                >
              </label>
              <label class="countertop-field">
                <span>{{ t('material.depth') }}</span>
                <input
                  class="input input-sm"
                  type="number"
                  min="1"
                  step="10"
                  data-testid="countertop-slab-height"
                  :value="selectedCountertop.sheetSize?.height ?? ''"
                  @change="onSlabSizeInput('height', $event)"
                >
              </label>
            </div>

            <label class="countertop-field">
              <span>{{ t('material.supplier') }}</span>
              <select
                class="input input-sm"
                data-testid="countertop-supplier-select"
                :value="selectedSupplierValue"
                @change="onSupplierChange"
              >
                <option
                  v-if="!selectedSupplierValue"
                  value=""
                  disabled
                >
                  {{ supplierOptions.length ? t('material.chooseSupplier') : t('material.noOffers') }}
                </option>
                <option
                  v-for="option in supplierOptions"
                  :key="option.id"
                  :value="option.id"
                >
                  {{ option.name }}{{ option.fromPriceBook ? t('material.priceBookSuffix') : '' }}
                </option>
              </select>
              <span
                v-if="selectedSupplierPrice"
                class="text-xs text-muted"
                data-testid="countertop-supplier-price"
              >
                {{ t('material.priceBookPrice', { price: priceOf(selectedSupplierPrice.price, selectedSupplierPrice.currency) }) }}
              </span>
            </label>
          </template>
        </section>

        <div
          v-for="mat in projectStore.materials"
          :key="mat.id"
          class="panel p-3 flex items-center justify-between cursor-pointer hover:shadow-md transition-shadow"
          :class="{
            'border-l-4 border-l-blue-500': isSelectedMaterial(mat),
          }"
          :data-testid="`material-row-${mat.id}`"
          @click="selectMaterial(mat)"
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
                {{ t('material.thicknessUnit', { n: mat.thickness }) }} ·
                <template v-if="mat.sheetSize">
                  {{ mat.sheetSize.width }}×{{ mat.sheetSize.height }} ·
                </template>
                {{ mat.vendor || "—" }} ·
                {{ priceOf(mat.pricePerSheet, mat.priceCurrency) }}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <span
              v-if="isSelectedMaterial(mat)"
              class="text-blue-500"
            >✓</span>
            <button
              class="btn btn-ghost btn-sm"
              :title="t('material.removeFromProjectTitle')"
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
          {{ t('material.empty') }}
        </div>
      </div>

      <!-- Ошибка базы знаний (backend недоступен): без fallback, только ретрай -->
      <div v-if="activeSection !== 'project' && kbStore.error" class="kb-error">
        {{ t('material.catalogNotLoaded', { error: kbStore.error }) }}
        <button class="btn btn-secondary btn-sm" @click="() => void kbStore.load()">
          {{ t('material.retry') }}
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
                {{ t('material.thicknessUnit', { n: mat.thickness }) }} ·
                <template v-if="mat.sheetSize">
                  {{ mat.sheetSize.width }}×{{ mat.sheetSize.height }} ·
                </template>
                {{ mat.vendor || "—" }} ·
                {{ priceOf(mat.pricePerSheet, mat.priceCurrency) }}
              </div>
            </div>
          </div>
          <button
            v-if="!isInProject(mat.id)"
            class="btn btn-secondary btn-sm shrink-0"
            :data-testid="`material-add-${mat.id}`"
            @click="addFromCatalog(mat.id)"
          >
            {{ t('material.addToProject') }}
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
.countertop-config {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  margin-bottom: 4px;
}
.countertop-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.countertop-title {
  font-size: 12px;
  font-weight: 600;
}
.countertop-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 10px;
  color: var(--color-text-muted);
}
.countertop-size-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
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
