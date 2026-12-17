<script setup lang="ts">
import Canvas3D from '@/components/layout/Canvas3D.vue'
import Sidebar from '@/components/layout/Sidebar.vue'
import Toolbar from '@/components/layout/Toolbar.vue'
import { useUIStore } from '@/stores/ui'

const uiStore = useUIStore()
</script>

<template>
  <div class="editor-layout">
    <div class="editor-top">
      <Toolbar v-if="uiStore.showToolbar" />
    </div>
    <div class="editor-body">
      <div class="editor-canvas">
        <Canvas3D />
      </div>
      <Sidebar v-if="uiStore.showSidebar" />
    </div>
  </div>
</template>

<style scoped>
.editor-layout {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
}
.editor-top { flex-shrink: 0; }
.editor-body { display: flex; flex: 1; min-height: 0; }
.editor-canvas { flex: 1; min-width: 0; position: relative; }
</style>
