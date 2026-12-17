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
  { type: 'door_sliding', label: 'Дверь раздвижная', icon: '🚪' },
] as const

function addModule(type: (typeof moduleTypes)[number]['type']) {
  const width = 800
  // Place new modules in a row: their left edge touches the right edge
  // of the rightmost existing module (position.x is the center).
  let rightEdge = 0
  for (const m of projectStore.modules)
    rightEdge = Math.max(rightEdge, m.position.x + m.dimensions.width / 2)
  const id = projectStore.addModule({
    type,
    name: `${moduleTypes.find(m => m.type === type)?.label || type} ${projectStore.modules.length + 1}`,
    position: { x: rightEdge + width / 2, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width, height: 2400, depth: 600 },
    parameters: {
      thickness: 16,
      backThickness: 3,
      shelfCount: 0,
      doorCount: 0,
    },
    children: [],
  })
  projectStore.setCurrentModule(id)
  uiStore.addToast(
    'success',
    `Добавлен модуль: ${moduleTypes.find(m => m.type === type)?.label}`,
  )
}
</script>

<template>
  <div class="palette">
    <div class="toolbar-title">
      Добавить модуль
    </div>
    <div class="palette-grid">
      <button
        v-for="m in moduleTypes"
        :key="m.type"
        class="palette-btn"
        :title="`Добавить: ${m.label}`"
        @click="addModule(m.type)"
      >
        <span class="palette-icon">{{ m.icon }}</span>
        <span class="palette-label">{{ m.label }}</span>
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
