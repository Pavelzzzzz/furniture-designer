<script setup lang="ts">
import type { WallSide } from '@/engine/room/room'
import { computed, ref, watch } from 'vue'
import { applianceCategoryMeta } from '@/engine/appliances/catalog'
import {
  DOOR_TYPE_CABINET_TYPES,
  doorTypeOf,
} from '@/engine/cabinet/presets'
import {
  isValidModuleDimension,
  MODULE_DIMENSION_LIMITS,
  sanitizeModuleDimension,
} from '@/engine/model/project'
import { formatPrice, isCurrencyCode } from '@/engine/pricing/currency'
import { WALL_SIDES } from '@/engine/room/room'
import { t } from '@/i18n'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()

const currentModule = computed(() =>
  projectStore.modules.find(m => m.id === projectStore.currentModuleId),
)

const isAppliance = computed(() => currentModule.value?.type === 'appliance')

const canChooseDoorType = computed(() =>
  !!currentModule.value
  && DOOR_TYPE_CABINET_TYPES.has(currentModule.value.type),
)

const currentDoorType = computed(() =>
  currentModule.value ? doorTypeOf(currentModule.value.parameters) : 'hinged',
)

const applianceInfo = computed(() => {
  const mod = currentModule.value
  if (!mod || mod.type !== 'appliance')
    return null
  const p = mod.parameters
  const category = typeof p.category === 'string' ? p.category : ''
  const brand = typeof p.brand === 'string' ? p.brand : ''
  const modelCode = typeof p.modelCode === 'string' ? p.modelCode : ''
  const price = typeof p.price === 'number' ? p.price : 0
  const priceCurrency = typeof p.currency === 'string' && isCurrencyCode(p.currency)
    ? p.currency
    : 'BYN'
  return {
    category: category ? t(`appliancePanel.categorySingular.${category}`) : applianceCategoryMeta(category).singular,
    brand,
    modelCode,
    price: projectStore.convertPrice(price, priceCurrency),
  }
})

type DimField = 'width' | 'height' | 'depth'
const DIM_FIELDS: DimField[] = ['width', 'height', 'depth']

/**
 * Локальные черновики полей габаритов. Без них любая перерисовка панели
 * (появление ошибки) возвращала бы в input значение из модели и стирала
 * набираемое число.
 */
const dimDrafts = ref<Record<DimField, string>>({
  width: '',
  height: '',
  depth: '',
})

/** Поля габаритов с недопустимым черновиком (целые 10…6000 мм). */
const dimErrors = ref<Record<DimField, boolean>>({
  width: false,
  height: false,
  depth: false,
})

function syncDims() {
  const mod = currentModule.value
  dimErrors.value = { width: false, height: false, depth: false }
  if (!mod) {
    dimDrafts.value = { width: '', height: '', depth: '' }
    return
  }
  dimDrafts.value = {
    width: String(mod.dimensions.width),
    height: String(mod.dimensions.height),
    depth: String(mod.dimensions.depth),
  }
}

watch(() => projectStore.currentModuleId, syncDims, { immediate: true })

// Внешние изменения габаритов (undo/redo, загрузка) подтягиваем в черновики,
// не затирая поле с незавершённым некорректным вводом.
watch(
  () => currentModule.value?.dimensions,
  (dims) => {
    if (!dims)
      return
    for (const field of DIM_FIELDS) {
      if (!dimErrors.value[field] && dimDrafts.value[field] !== String(dims[field]))
        dimDrafts.value[field] = String(dims[field])
    }
  },
)

function updateDim(field: DimField, e: Event) {
  const mod = currentModule.value
  if (!mod)
    return
  const rawValue = (e.target as HTMLInputElement).value
  dimDrafts.value = { ...dimDrafts.value, [field]: rawValue }
  const raw = rawValue.trim()
  const value = Number(raw)
  if (raw === '' || !isValidModuleDimension(value)) {
    // Некорректный черновик не пишем в модель; на blur/Enter значение
    // приводится к допустимому в commitDim.
    dimErrors.value = { ...dimErrors.value, [field]: true }
    return
  }
  dimErrors.value = { ...dimErrors.value, [field]: false }
  projectStore.updateModule(mod.id, {
    dimensions: { ...mod.dimensions, [field]: value },
  })
}

/** Привести значение к целым мм 10…6000 (округление и ограничение). */
function commitDim(field: DimField) {
  const mod = currentModule.value
  if (!mod)
    return
  const value = sanitizeModuleDimension(Number(dimDrafts.value[field]))
  dimDrafts.value = { ...dimDrafts.value, [field]: String(value) }
  dimErrors.value = { ...dimErrors.value, [field]: false }
  if (mod.dimensions[field] !== value) {
    projectStore.updateModule(mod.id, {
      dimensions: { ...mod.dimensions, [field]: value },
    })
  }
}

function updateParam(key: string, value: number | string | boolean) {
  if (currentModule.value) {
    projectStore.updateModule(currentModule.value.id, {
      parameters: { ...currentModule.value.parameters, [key]: value },
    })
  }
}

function onNameInput(e: Event) {
  const mod = currentModule.value
  if (mod) {
    projectStore.updateModule(mod.id, {
      name: (e.target as HTMLInputElement).value,
    })
  }
}

function updatePosition(axis: 'x' | 'y' | 'z', value: number) {
  const mod = currentModule.value
  if (mod)
    projectStore.moveModule(mod.id, { ...mod.position, [axis]: value })
}

function updateRotationY(value: number) {
  const mod = currentModule.value
  if (mod)
    projectStore.rotateModuleY(mod.id, value)
}

function snapToWall(wall: WallSide) {
  projectStore.snapCurrentModuleToWall(wall)
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('properties.title') }}
      </div>

      <template v-if="currentModule">
        <div class="form-group">
          <label class="form-label">{{ t('properties.name') }}</label>
          <input
            class="form-input"
            type="text"
            :value="currentModule.name"
            data-testid="prop-name"
            @input="onNameInput"
          >
        </div>

        <div
          v-if="applianceInfo"
          class="form-group"
          data-testid="prop-appliance-info"
        >
          <label class="form-label">{{ t('properties.applianceFromCatalog') }}</label>
          <div class="text-sm">
            {{ applianceInfo.category }}
            <template v-if="applianceInfo.brand">
              · {{ applianceInfo.brand }} {{ applianceInfo.modelCode }}
            </template>
          </div>
          <div v-if="applianceInfo.price" class="text-xs text-muted">
            {{ t('properties.fromPrice', { price: formatPrice(applianceInfo.price, projectStore.project.currency) }) }}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.width') }}</label>
          <input
            class="form-input"
            type="number"
            :min="MODULE_DIMENSION_LIMITS.min"
            :max="MODULE_DIMENSION_LIMITS.max"
            step="1"
            :value="dimDrafts.width"
            data-testid="prop-width"
            :aria-invalid="dimErrors.width || undefined"
            @input="(e) => updateDim('width', e)"
            @change="commitDim('width')"
          >
          <p v-if="dimErrors.width" class="text-xs dim-error" data-testid="prop-width-error">
            {{ t('properties.dimensionRange') }}
          </p>
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.height') }}</label>
          <input
            class="form-input"
            type="number"
            :min="MODULE_DIMENSION_LIMITS.min"
            :max="MODULE_DIMENSION_LIMITS.max"
            step="1"
            :value="dimDrafts.height"
            data-testid="prop-height"
            :aria-invalid="dimErrors.height || undefined"
            @input="(e) => updateDim('height', e)"
            @change="commitDim('height')"
          >
          <p v-if="dimErrors.height" class="text-xs dim-error" data-testid="prop-height-error">
            {{ t('properties.dimensionRange') }}
          </p>
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.depth') }}</label>
          <input
            class="form-input"
            type="number"
            :min="MODULE_DIMENSION_LIMITS.min"
            :max="MODULE_DIMENSION_LIMITS.max"
            step="1"
            :value="dimDrafts.depth"
            data-testid="prop-depth"
            :aria-invalid="dimErrors.depth || undefined"
            @input="(e) => updateDim('depth', e)"
            @change="commitDim('depth')"
          >
          <p v-if="dimErrors.depth" class="text-xs dim-error" data-testid="prop-depth-error">
            {{ t('properties.dimensionRange') }}
          </p>
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.posX') }}</label>
          <input
            class="form-input"
            type="number"
            :value="currentModule.position.x"
            data-testid="prop-x"
            @input="
              (e) => updatePosition('x', +(e.target as HTMLInputElement).value)
            "
          >
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.posY') }}</label>
          <input
            class="form-input"
            type="number"
            :value="currentModule.position.y"
            data-testid="prop-y"
            @input="
              (e) => updatePosition('y', +(e.target as HTMLInputElement).value)
            "
          >
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.posZ') }}</label>
          <input
            class="form-input"
            type="number"
            :value="currentModule.position.z"
            data-testid="prop-z"
            @input="
              (e) => updatePosition('z', +(e.target as HTMLInputElement).value)
            "
          >
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.rotY') }}</label>
          <input
            class="form-input"
            type="number"
            :value="currentModule.rotation.y"
            data-testid="prop-roty"
            @input="
              (e) => updateRotationY(+(e.target as HTMLInputElement).value)
            "
          >
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.snapToWall') }}</label>
          <div class="wall-buttons">
            <button
              v-for="wall in WALL_SIDES"
              :key="wall"
              class="btn btn-secondary btn-sm"
              :data-testid="`prop-wall-${wall}`"
              :title="t('properties.snapWallTitle', { wall: t(`room.wallsMap.${wall}`).toLowerCase() })"
              @click="snapToWall(wall)"
            >
              {{ t(`room.wallsMap.${wall}`) }}
            </button>
          </div>
        </div>

        <template v-if="!isAppliance">
          <div class="form-group">
            <label class="form-label">{{ t('properties.wallThickness') }}</label>
            <input
              class="form-input"
              type="number"
              :value="currentModule.parameters.thickness"
              data-testid="prop-thickness"
              @input="
                (e) =>
                  updateParam('thickness', +(e.target as HTMLInputElement).value)
              "
            >
          </div>

          <div class="form-group">
            <label class="form-label">{{ t('properties.shelfCount') }}</label>
            <input
              class="form-input"
              type="number"
              :value="currentModule.parameters.shelfCount"
              data-testid="prop-shelves"
              @input="
                (e) =>
                  updateParam('shelfCount', +(e.target as HTMLInputElement).value)
              "
            >
          </div>

          <div class="form-group">
            <label class="form-label">{{ t('properties.doorCount') }}</label>
            <input
              class="form-input"
              type="number"
              :value="currentModule.parameters.doorCount"
              data-testid="prop-doors"
              @input="
                (e) =>
                  updateParam('doorCount', +(e.target as HTMLInputElement).value)
              "
            >
          </div>

          <div v-if="canChooseDoorType" class="form-group">
            <label class="form-label">{{ t('properties.doorType') }}</label>
            <select
              class="form-input"
              :value="currentDoorType"
              data-testid="prop-doortype"
              @change="
                (e) =>
                  updateParam(
                    'doorType',
                    (e.target as HTMLSelectElement).value,
                  )
              "
            >
              <option value="hinged">
                {{ t('properties.hinged') }}
              </option>
              <option value="sliding">
                {{ t('properties.sliding') }}
              </option>
            </select>
          </div>
        </template>

        <button
          class="btn btn-danger btn-sm mt-4"
          data-testid="delete-module"
          @click="projectStore.deleteModule(currentModule.id)"
        >
          {{ t('properties.deleteModule') }}
        </button>
      </template>

      <div v-else class="text-muted text-sm p-4">
        {{ t('properties.selectModule') }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.wall-buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
}

.dim-error {
  color: var(--color-danger-text);
  margin-top: 4px;
  line-height: 1.3;
}
</style>
