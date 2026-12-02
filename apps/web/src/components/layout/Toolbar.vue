<script setup lang="ts">
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

const moduleTypes = [
  { type: 'cabinet', label: 'Шкаф', icon: '📦' },
  { type: 'base_cabinet', label: 'Напольный', icon: '🗄️' },
  { type: 'wall_cabinet', label: 'Навесной', icon: '📐' },
  { type: 'corner_cabinet', label: 'Угловой', icon: '📐' },
  { type: 'drawer', label: 'Ящик', icon: '🗃️' },
  { type: 'shelf', label: 'Полка', icon: '📏' },
  { type: 'door_swing', label: 'Дверь распашная', icon: '🚪' },
  { type: 'door_sliding', label: 'Дверь раздвижная', icon: '🚪' }
] as const

function addModule(type: typeof moduleTypes[number]['type']) {
  const id = projectStore.addModule({
    type,
    name: `${moduleTypes.find(m => m.type === type)?.label || type} ${projectStore.modules.length + 1}`,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 800, height: 2400, depth: 600 },
    parameters: { thickness: 16, backThickness: 3, shelfCount: 0, doorCount: 0 },
    children: []
  })
  projectStore.setCurrentModule(id)
  uiStore.addToast('success', `Добавлен модуль: ${moduleTypes.find(m => m.type === type)?.label}`)
}
</script>

<template>
  <div class="toolbar">
    <div class="toolbar-section">
      <div class="toolbar-title">Модули</div>
      <div class="grid grid-cols-2 gap-2">
        <button
          v-for="m in moduleTypes"
          :key="m.type"
          class="btn btn-secondary btn-sm"
          @click="addModule(m.type)"
        >
          {{ m.icon }} {{ m.label }}
        </button>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">Действия</div>
      <div class="flex flex-col gap-2">
        <button class="btn btn-primary btn-sm" @click="projectStore.generateParts()">
          Рассчитать детали
        </button>
        <button class="btn btn-secondary btn-sm" @click="projectStore.saveToStorage()">
          Сохранить проект
        </button>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">Настройки</div>
      <div class="form-group">
        <label class="form-label">Толщина кромки (мм)</label>
        <input
          class="form-input"
          type="number"
          step="0.1"
          :value="projectStore.project.settings.edgeBandingThickness"
          @input="e => projectStore.project.settings.edgeBandingThickness = +(e.target as HTMLInputElement).value"
        />
      </div>
      <div class="form-group">
        <label class="form-label">Ширина пропила (мм)</label>
        <input
          class="form-input"
          type="number"
          :value="projectStore.project.settings.sawKerf"
          @input="e => projectStore.project.settings.sawKerf = +(e.target as HTMLInputElement).value"
        />
      </div>
    </div>
  </div>
</template>