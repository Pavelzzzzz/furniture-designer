<script setup lang="ts">
import { useUIStore } from '@/stores/ui'
import AnimationPanel from './AnimationPanel.vue'
import AppliancePanel from './AppliancePanel.vue'
import ConstructorPanel from './ConstructorPanel.vue'
import ErgonomicsPanel from './ErgonomicsPanel.vue'
import HardwarePanel from './HardwarePanel.vue'
import MaterialPanel from './MaterialPanel.vue'
import ModulePalette from './ModulePalette.vue'
import ModuleProperties from './ModuleProperties.vue'
import ModuleTree from './ModuleTree.vue'
import Plan2D from './Plan2D.vue'
import RoomPanel from './RoomPanel.vue'

const uiStore = useUIStore()

const tabs = [
  { id: 'modules', label: 'Модули' },
  { id: 'tree', label: 'Дерево' },
  { id: 'plan', label: 'План' },
  { id: 'properties', label: 'Свойства' },
  { id: 'materials', label: 'Материал' },
  { id: 'hardware', label: 'Фурнитура' },
  { id: 'appliances', label: 'Техника' },
  { id: 'room', label: 'Комната' },
  { id: 'animation', label: 'Анимация' },
  { id: 'ergonomics', label: 'Эргономика' },
  { id: 'constructor', label: 'Конструктор' },
] as const
</script>

<template>
  <aside class="sidebar">
    <div class="tabs">
      <button
        v-for="t in tabs"
        :key="t.id"
        class="tab"
        :class="{ active: uiStore.sidebarTab === t.id }"
        :data-testid="`sidebar-tab-${t.id}`"
        @click="uiStore.setSidebarTab(t.id)"
      >
        {{ t.label }}
      </button>
    </div>

    <div class="sidebar-body">
      <ModulePalette v-if="uiStore.sidebarTab === 'modules'" />
      <ModuleTree v-else-if="uiStore.sidebarTab === 'tree'" />
      <Plan2D v-else-if="uiStore.sidebarTab === 'plan'" />
      <ModuleProperties v-else-if="uiStore.sidebarTab === 'properties'" />
      <MaterialPanel v-else-if="uiStore.sidebarTab === 'materials'" />
      <HardwarePanel v-else-if="uiStore.sidebarTab === 'hardware'" />
      <AppliancePanel v-else-if="uiStore.sidebarTab === 'appliances'" />
      <RoomPanel v-else-if="uiStore.sidebarTab === 'room'" />
      <AnimationPanel v-else-if="uiStore.sidebarTab === 'animation'" />
      <ErgonomicsPanel v-else-if="uiStore.sidebarTab === 'ergonomics'" />
      <ConstructorPanel v-else-if="uiStore.sidebarTab === 'constructor'" />
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  width: 300px;
  height: 100%;
  background: var(--color-bg-elevated);
  border-left: 1px solid var(--color-border);
}
.tabs {
  display: flex;
  gap: 2px;
  padding: 6px;
  border-bottom: 1px solid var(--color-border);
  flex-wrap: wrap;
}
.tab {
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  padding: 4px 7px;
  border-radius: var(--radius-sm);
  color: var(--color-text-muted);
  font-family: inherit;
}
.tab:hover {
  background: var(--color-bg);
  color: var(--color-text);
}
.tab.active {
  background: var(--color-primary-light);
  color: var(--color-primary-text);
  font-weight: 600;
}
.sidebar-body {
  flex: 1;
  overflow-y: auto;
  min-height: 0;
}
@media (max-width: 1000px) {
  .sidebar {
    width: 260px;
  }
}
</style>
