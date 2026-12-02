<script setup lang="ts">
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'
import AppHeader from '@/components/layout/AppHeader.vue'
import Toolbar from '@/components/layout/Toolbar.vue'
import Sidebar from '@/components/layout/Sidebar.vue'
import Canvas3D from '@/components/layout/Canvas3D.vue'
import ToastContainer from '@/components/feedback/ToastContainer.vue'

const projectStore = useProjectStore()
const uiStore = useUIStore()

// Initialize project on mount
projectStore.loadFromStorage()
</script>

<template>
  <div class="app flex h-screen w-screen overflow-hidden">
    <!-- Header -->
    <AppHeader />

    <!-- Main Layout -->
    <div class="flex flex-1 overflow-hidden">
      <!-- Left Toolbar -->
      <Toolbar v-if="uiStore.showToolbar" class="toolbar" />

      <!-- Center Canvas -->
      <div class="flex-1 relative min-w-0">
        <Canvas3D />
      </div>

      <!-- Right Sidebar -->
      <Sidebar v-if="uiStore.showSidebar" class="sidebar" />
    </div>

    <!-- Toast notifications -->
    <ToastContainer />
  </div>
</template>

<style scoped>
.app {
  background: var(--color-bg);
}
</style>