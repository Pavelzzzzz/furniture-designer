<script setup lang="ts">
import { onMounted } from 'vue'
import ToastContainer from '@/components/feedback/ToastContainer.vue'
import AppHeader from '@/components/layout/AppHeader.vue'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

onMounted(() => {
  projectStore.loadFromStorage()
  uiStore.initTheme()
})
</script>

<template>
  <div class="app">
    <AppHeader />

    <main class="app-main">
      <router-view />
    </main>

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
