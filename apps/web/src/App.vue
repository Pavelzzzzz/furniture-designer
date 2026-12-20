<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import ToastContainer from '@/components/feedback/ToastContainer.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import AssemblyModal from '@/components/layout/AssemblyModal.vue'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const uiStore = useUIStore()

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName)
    return false
  const tag = el.tagName
  return (
    tag === 'INPUT'
    || tag === 'TEXTAREA'
    || tag === 'SELECT'
    || el.isContentEditable
  )
}

/** Global editor hotkeys: undo/redo, arrow-key nudge (Shift = fine), Delete. */
function onKeyDown(e: KeyboardEvent) {
  if (isEditableTarget(e.target))
    return
  const mod = e.ctrlKey || e.metaKey
  const key = e.key.toLowerCase()

  if (mod && key === 'z') {
    e.preventDefault()
    if (e.shiftKey)
      projectStore.redo()
    else projectStore.undo()
    return
  }
  if (mod && key === 'y') {
    e.preventDefault()
    projectStore.redo()
    return
  }

  const id = projectStore.currentModuleId
  if (!id)
    return

  if (key === 'delete' || key === 'backspace') {
    e.preventDefault()
    projectStore.deleteModule(id)
    projectStore.setCurrentModule(null)
    return
  }

  const step = e.shiftKey ? 10 : 50
  const deltas: Record<string, { x: number, z: number }> = {
    arrowleft: { x: -step, z: 0 },
    arrowright: { x: step, z: 0 },
    arrowup: { x: 0, z: -step },
    arrowdown: { x: 0, z: step },
  }
  const d = deltas[key]
  if (!d)
    return
  e.preventDefault()
  const mod2 = projectStore.modules.find(m => m.id === id)
  if (mod2) {
    projectStore.moveModule(id, {
      x: mod2.position.x + d.x,
      y: mod2.position.y,
      z: mod2.position.z + d.z,
    })
  }
}

onMounted(() => {
  void kbStore.load()
  uiStore.initTheme()
  window.addEventListener('keydown', onKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
})
</script>

<template>
  <div class="app">
    <AppHeader />

    <main class="app-main">
      <router-view />
    </main>

    <AssemblyModal />
    <ToastContainer />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background: var(--color-bg);
}

.app-main {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  position: relative;
}
</style>
