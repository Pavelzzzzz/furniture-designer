<script setup lang="ts">
import type { WallSide } from '@/engine/room/room'
import { computed } from 'vue'
import { applianceCategoryMeta } from '@/engine/appliances/catalog'
import {
  DOOR_TYPE_CABINET_TYPES,
  doorTypeOf,
} from '@/engine/cabinet/presets'
import { formatPrice } from '@/engine/pricing/currency'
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
  return {
    category: category ? t(`appliancePanel.categorySingular.${category}`) : applianceCategoryMeta(category).singular,
    brand,
    modelCode,
    price,
  }
})

function updateDim(field: 'width' | 'height' | 'depth', value: number) {
  if (currentModule.value) {
    projectStore.updateModule(currentModule.value.id, {
      dimensions: { ...currentModule.value.dimensions, [field]: value },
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
            {{ t('properties.fromPrice', { price: formatPrice(applianceInfo.price, 'BYN') }) }}
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.width') }}</label>
          <input
            class="form-input"
            type="number"
            :value="currentModule.dimensions.width"
            data-testid="prop-width"
            @input="
              (e) => updateDim('width', +(e.target as HTMLInputElement).value)
            "
          >
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.height') }}</label>
          <input
            class="form-input"
            type="number"
            :value="currentModule.dimensions.height"
            data-testid="prop-height"
            @input="
              (e) => updateDim('height', +(e.target as HTMLInputElement).value)
            "
          >
        </div>

        <div class="form-group">
          <label class="form-label">{{ t('properties.depth') }}</label>
          <input
            class="form-input"
            type="number"
            :value="currentModule.dimensions.depth"
            data-testid="prop-depth"
            @input="
              (e) => updateDim('depth', +(e.target as HTMLInputElement).value)
            "
          >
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
</style>
