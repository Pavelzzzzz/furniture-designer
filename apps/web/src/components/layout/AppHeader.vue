<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useUIStore } from '@/stores/ui'
import { useProjectStore } from '@/stores/project'
import ModuleTree from '@/components/layout/ModuleTree.vue'
import ModuleProperties from '@/components/layout/ModuleProperties.vue'
import MaterialPanel from '@/components/layout/MaterialPanel.vue'
import HardwarePanel from '@/components/layout/HardwarePanel.vue'

const importInput = ref<HTMLInputElement | null>(null)
const uiStore = useUIStore()
const projectStore = useProjectStore()

onMounted(() => uiStore.initTheme())

function exportProject() {
  const json = projectStore.exportProject()
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${projectStore.project.name.replace(/\s+/g, '_')}.json`
  a.click()
  URL.revokeObjectURL(url)
  uiStore.addToast('success', 'Проект экспортирован')
}

function importProject() {
  importInput.value?.click()
}

function handleImport(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = (event) => {
    const result = event.target?.result as string
    if (projectStore.importProject(result)) {
      uiStore.addToast('success', 'Проект импортирован')
    } else {
      uiStore.addToast('error', 'Ошибка импорта: неверный формат')
    }
    ;(e.target as HTMLInputElement).value = ''
  }
  reader.readAsText(file)
}

function newProject() {
  if (confirm('Создать новый проект? Несохранённые изменения будут потеряны.')) {
    projectStore.newProject()
    uiStore.addToast('success', 'Новый проект создан')
  }
}
</script>

<template>
  <header class="app-header">
    <div class="flex items-center gap-4">
      <button class="btn btn-ghost btn-sm" @click="uiStore.toggleToolbar" title="Панель инструментов">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="3" y1="12" x2="21" y2="12"></line>
          <line x1="3" y1="6" x2="21" y2="6"></line>
          <line x1="3" y1="18" x2="21" y2="18"></line>
        </svg>
      </button>
      <h1>{{ projectStore.project.name }}</h1>
    </div>

    <div class="flex items-center gap-2">
      <button class="btn btn-secondary btn-sm" @click="projectStore.saveToStorage()" title="Сохранить (Ctrl+S)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
          <polyline points="17 21 17 13 7 13 7 21"></polyline>
          <polyline points="7 3 7 8 15 8"></polyline>
        </svg>
        Сохранить
      </button>

      <button class="btn btn-secondary btn-sm" @click="exportProject" title="Экспорт проекта">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="17 8 12 3 7 8"></polyline>
          <line x1="12" y1="3" x2="12" y2="15"></line>
        </svg>
      </button>

      <button class="btn btn-secondary btn-sm" @click="importProject" title="Импорт проекта">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
      </button>

      <button class="btn btn-secondary btn-sm" @click="newProject" title="Новый проект">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="12" y1="5" x2="12" y2="19"></line>
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
      </button>

      <div class="tabs" role="tablist">
        <button role="tab" class="tab" :class="{ active: uiStore.activeTab === 'modules' }" @click="uiStore.setActiveTab('modules')">Модули</button>
        <button role="tab" class="tab" :class="{ active: uiStore.activeTab === 'materials' }" @click="uiStore.setActiveTab('materials')">Материалы</button>
        <button role="tab" class="tab" :class="{ active: uiStore.activeTab === 'hardware' }" @click="uiStore.setActiveTab('hardware')">Фурнитура</button>
        <button role="tab" class="tab" :class="{ active: uiStore.activeTab === 'properties' }" @click="uiStore.setActiveTab('properties')">Свойства</button>
      </div>

      <button class="btn btn-ghost btn-sm" @click="uiStore.toggleSidebar" title="Боковая панель">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="9" y1="3" x2="9" y2="21"></line>
        </svg>
      </button>
    </div>
  </header>

  <template v-if="uiStore.activeTab === 'modules'">
    <ModuleTree />
  </template>
  <template v-if="uiStore.activeTab === 'materials'">
    <MaterialPanel />
  </template>
  <template v-if="uiStore.activeTab === 'hardware'">
    <HardwarePanel />
  </template>
  <template v-if="uiStore.activeTab === 'properties'">
    <ModuleProperties />
  </template>

  <input type="file" id="import-file" accept=".json" style="display: none" ref="importInput" @change="handleImport" />
</template>