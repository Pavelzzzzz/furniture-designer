<script setup lang="ts">
import type { ModuleType } from '@/engine/cabinet/presets'
import { computed } from 'vue'
import { applianceToModule } from '@/engine/appliances/module'
import { defaultCustomPanels } from '@/engine/cabinet/custom'
import { modulePreset } from '@/engine/cabinet/presets'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog
const uiStore = useUIStore()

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
      uiStore.addToast('success', `Добавлена техника: ${model.name}`)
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
  uiStore.addToast('success', `Добавлен модуль: ${preset.label}`)
}
</script>

<template>
  <div class="palette">
    <div class="toolbar-title">
      Добавить модуль
    </div>
    <div class="palette-grid">
      <button
        v-for="p in palettePresets"
        :key="p.type"
        class="palette-btn"
        :data-testid="`palette-add-${p.type}`"
        :title="`Добавить: ${p.label}`"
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
