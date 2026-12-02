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
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="toolbar-title">Модули</div>
      <div class="grid grid-cols-2 gap-2">
        <button
          v-for="m in moduleTypes"
          :key="m.type"
          class="btn btn-secondary btn-sm flex items-center justify-center"
          @click="addModule(m.type)"
          :title="`Добавить: ${m.label}`"
        >
          {{ m.icon }} {{ m.label }}
        </button>
      </div>
    </div>

    <div class="toolbar-section flex-1">
      <div class="toolbar-title">Дерево модулей</div>
      <div class="tree">
        <div
          v-for="mod in projectStore.modules"
          :key="mod.id"
          class="tree-item"
          :class="{ selected: projectStore.currentModuleId === mod.id }"
          @click="projectStore.setCurrentModule(mod.id)"
        >
          <span class="icon">{{ moduleTypes.find(m => m.type === mod.type)?.icon }}</span>
          <span class="text-sm">{{ mod.name }}</span>
        </div>
      </div>
    </div>

    <div class="toolbar-section">
      <button class="btn btn-primary btn-sm w-full" @click="projectStore.generateParts()">
        Рассчитать детали
      </button>
    </div>
  </div>
</template>