<script setup lang="ts">
import { useUIStore } from '@/stores/ui'
import ModuleTree from './ModuleTree.vue'
import ModuleProperties from './ModuleProperties.vue'
import MaterialPanel from './MaterialPanel.vue'
import HardwarePanel from './HardwarePanel.vue'

const uiStore = useUIStore()
</script>

<template>
  <aside class="sidebar">
    <div class="tabs">
      <button class="tab" :class="{ active: uiStore.sidebarTab === 'tree' }" @click="uiStore.setSidebarTab('tree')">Дерево</button>
      <button class="tab" :class="{ active: uiStore.sidebarTab === 'properties' }" @click="uiStore.setSidebarTab('properties')">Свойства</button>
      <button class="tab" :class="{ active: uiStore.sidebarTab === 'hardware' }" @click="uiStore.setSidebarTab('hardware')">Фурнитура</button>
    </div>

    <div class="flex-1 overflow-y-auto">
      <ModuleTree v-if="uiStore.sidebarTab === 'tree'" />
      <ModuleProperties v-else-if="uiStore.sidebarTab === 'properties'" />
      <HardwarePanel v-else-if="uiStore.sidebarTab === 'hardware'" />
    </div>
  </aside>
</template>