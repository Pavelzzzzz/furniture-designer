<script setup lang="ts">
import type { ModuleType } from '@/engine/cabinet/presets'
import type { WallSide } from '@/engine/room/room'
import type { ScenarioId } from '@/engine/wizards/scenarios'
import { computed, ref } from 'vue'
import { applianceToModule } from '@/engine/appliances/module'
import { defaultCustomPanels } from '@/engine/cabinet/custom'
import { modulePreset } from '@/engine/cabinet/presets'
import { WALL_SIDES } from '@/engine/room/room'
import { buildScenario, SCENARIOS } from '@/engine/wizards/scenarios'
import { t } from '@/i18n'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog
const uiStore = useUIStore()
const scenarioWall = ref<WallSide>('back')

function applyScenario(id: ScenarioId) {
  const mods = buildScenario(id, projectStore.project.room, scenarioWall.value)
  if (mods.length === 0) {
    uiStore.addToast('warning', t('palette.scenarioFailed'))
    return
  }
  const ids = projectStore.addModulesBatch(mods)
  if (ids[0])
    projectStore.setCurrentModule(ids[0])
  uiStore.addToast('success', t('palette.addedModules', { n: mods.length }))
}

/** Пресеты модулей из базы знаний (backend /api/kb/presets). */
const palettePresets = computed(() => catalog.presets())

function findPreset(type: ModuleType) {
  // Fallback к статическому пресету — для неизвестных бэкендом типов.
  return catalog.presetFor(type) ?? modulePreset(type)
}

function addModule(type: ModuleType) {
  // Кнопка «Техника» в палитре добавляет модель по умолчанию из каталога
  // (духовой шкаф); полный каталог — на вкладке «Техника».
  if (type === 'appliance') {
    const models = catalog.appliances()
    const model = models.find(m => m.category === 'oven') ?? models[0]
    if (model) {
      const id = projectStore.addModule(
        applianceToModule(model, projectStore.modules),
      )
      projectStore.setCurrentModule(id)
      uiStore.addToast('success', t('palette.addedAppliance', { name: model.name }))
      return
    }
  }
  const preset = findPreset(type)
  const width = preset.dimensions.width
  // Свой модуль стартует со стандартного корпуса из панелей; дальше —
  // полностью свободная правка на вкладке «Конструктор».
  const panels = type === 'custom'
    ? defaultCustomPanels(
        preset.dimensions.width,
        preset.dimensions.height,
        preset.dimensions.depth,
        Number(preset.parameters.thickness) || 16,
        Number(preset.parameters.backThickness) || 3,
      )
    : undefined
  // Place new modules in a row: their left edge touches the right edge
  // of the rightmost existing module (position.x is the center).
  let rightEdge = 0
  for (const m of projectStore.modules)
    rightEdge = Math.max(rightEdge, m.position.x + m.dimensions.width / 2)
  const id = projectStore.addModule({
    type,
    name: `${preset.label} ${projectStore.modules.length + 1}`,
    position: { x: rightEdge + width / 2, y: preset.elevation, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { ...preset.dimensions },
    parameters: { ...preset.parameters },
    ...(panels ? { panels } : {}),
    children: [],
  })
  projectStore.setCurrentModule(id)
  uiStore.addToast('success', t('palette.addedModule', { label: preset.label }))
}
</script>

<template>
  <div class="palette">
    <div class="scenarios">
      <div class="toolbar-title">
        {{ t('palette.scenarios') }}
      </div>
      <div class="scenario-row">
        <select
          v-model="scenarioWall"
          class="scenario-wall"
          data-testid="scenario-wall"
          :title="t('palette.wallTitle')"
        >
          <option v-for="w in WALL_SIDES" :key="w" :value="w">
            {{ t('palette.wallOption', { wall: t(`room.wallsMap.${w}`) }) }}
          </option>
        </select>
      </div>
      <div class="palette-grid">
        <button
          v-for="s in SCENARIOS"
          :key="s.id"
          class="palette-btn scenario-btn"
          :data-testid="`scenario-${s.id}`"
          :title="s.description"
          @click="applyScenario(s.id)"
        >
          <span class="palette-icon">{{ s.icon }}</span>
          <span class="palette-label">{{ s.title }}</span>
        </button>
      </div>
    </div>
    <div class="toolbar-title">
      {{ t('palette.addModule') }}
    </div>
    <div class="palette-grid">
      <button
        v-for="p in palettePresets"
        :key="p.type"
        class="palette-btn"
        :data-testid="`palette-add-${p.type}`"
        :title="t('palette.addTitle', { label: p.label })"
        @click="addModule(p.type)"
      >
        <span class="palette-icon">{{ p.icon }}</span>
        <span class="palette-label">{{ p.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.palette {
  padding: 12px;
}
.scenarios {
  padding-bottom: 12px;
  margin-bottom: 12px;
  border-bottom: 1px solid var(--color-border);
}
.scenario-row {
  margin-top: 8px;
}
.scenario-wall {
  width: 100%;
  padding: 4px 6px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);
  color: var(--color-text);
  font-family: inherit;
  font-size: 12px;
}
.scenario-btn {
  border-style: dashed;
}
.palette-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-top: 8px;
}
.palette-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 4px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg);
  cursor: pointer;
  font-family: inherit;
  transition: all var(--transition-fast);
}
.palette-btn:hover {
  border-color: var(--color-primary);
  background: var(--color-primary-light);
}
.palette-icon {
  font-size: 18px;
  line-height: 1;
}
.palette-label {
  font-size: 10px;
  color: var(--color-text-muted);
  text-align: center;
  line-height: 1.2;
}
</style>
