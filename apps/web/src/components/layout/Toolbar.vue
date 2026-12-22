<script setup lang="ts">
import { computed } from 'vue'
import { useCloudStore } from '@/stores/cloud'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const cloudStore = useCloudStore()
const uiStore = useUIStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog
const hardwareCount = computed(() => catalog.hardware().length)

async function save() {
  const ok = await cloudStore.saveCurrentProject()
  if (ok) {
    uiStore.addToast('success', 'Проект сохранён в облако')
  } else {
    uiStore.addToast('error', cloudStore.error ?? 'Не удалось сохранить проект')
  }
}

function generate() {
  const n = projectStore.generateParts()
  uiStore.addToast(
    n > 0 ? 'success' : 'warning',
    n > 0 ? `Рассчитано деталей: ${n}` : 'Нет модулей для расчёта',
  )
}
</script>

<template>
  <div class="toolbar">
    <div class="toolbar-group">
      <button class="btn btn-primary btn-sm" @click="generate">
        ▦ Рассчитать детали
      </button>
      <button class="btn btn-secondary btn-sm" @click="save">
        💾 Сохранить
      </button>
    </div>

    <div class="toolbar-group">
      <button
        class="btn btn-ghost btn-sm"
        title="Отменить (Ctrl+Z)"
        :disabled="!projectStore.canUndo"
        @click="projectStore.undo()"
      >
        ↶
      </button>
      <button
        class="btn btn-ghost btn-sm"
        title="Вернуть (Ctrl+Shift+Z)"
        :disabled="!projectStore.canRedo"
        @click="projectStore.redo()"
      >
        ↷
      </button>
    </div>

    <div class="toolbar-group toolbar-meta">
      <span class="chip">Модулей: {{ projectStore.modules.length }}</span>
      <span class="chip">Деталей: {{ projectStore.parts.length }}</span>
      <span class="chip">Фурнитуры: {{ hardwareCount }}</span>
    </div>

    <div class="toolbar-group">
      <button
        class="btn btn-ghost btn-sm"
        title="Панель"
        @click="uiStore.toggleSidebar"
      >
        {{ uiStore.showSidebar ? "⇥" : "⇤" }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 44px;
  padding: 0 12px;
  background: var(--color-bg-elevated);
  border-right: 1px solid var(--color-border);
}
.toolbar-group {
  display: flex;
  align-items: center;
  gap: 6px;
}
.toolbar-meta {
  flex: 1;
  justify-content: center;
}
.chip {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 10px;
  background: var(--color-bg);
  color: var(--color-text-muted);
}
@media (max-width: 1100px) {
  .toolbar-meta {
    display: none;
  }
}
</style>
