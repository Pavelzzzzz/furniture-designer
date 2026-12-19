<script setup lang="ts">
import { ref } from 'vue'
import Canvas3D from '@/components/layout/Canvas3D.vue'
import Sidebar from '@/components/layout/Sidebar.vue'
import Toolbar from '@/components/layout/Toolbar.vue'
import { useUIStore } from '@/stores/ui'

const uiStore = useUIStore()
const canvasRef = ref<InstanceType<typeof Canvas3D> | null>(null)
const photoreal = ref(true)

function toggleMode() {
  photoreal.value = !photoreal.value
}

function downloadScreenshot() {
  const url = canvasRef.value?.screenshot()
  if (!url)
    return
  const a = document.createElement('a')
  a.href = url
  a.download = 'kitchen-render.png'
  a.click()
}
</script>

<template>
  <div class="editor-layout">
    <div class="editor-top">
      <Toolbar v-if="uiStore.showToolbar" />
    </div>
    <div class="editor-body">
      <div class="editor-canvas">
        <Canvas3D ref="canvasRef" :mode="photoreal ? 'photoreal' : 'solid'" />
        <div class="render-controls">
          <button
            data-testid="render-mode-toggle"
            class="render-btn"
            :class="{ active: photoreal }"
            :title="photoreal ? 'Переключить в схематичный вид' : 'Фотореалистичный рендер'"
            @click="toggleMode"
          >
            {{ photoreal ? '🌆 Фотореализм' : '📐 Схема' }}
          </button>
          <button
            data-testid="render-screenshot"
            class="render-btn"
            title="Снимок вида в PNG"
            @click="downloadScreenshot"
          >
            📷 PNG
          </button>
        </div>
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
.render-controls {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  gap: 8px;
}
.render-btn {
  padding: 6px 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-bg-elevated);
  color: var(--color-text);
  font-size: 13px;
  cursor: pointer;
  box-shadow: 0 1px 3px rgb(0 0 0 / 10%);
}
.render-btn.active {
  border-color: var(--color-primary);
  color: var(--color-primary-text);
}
</style>
