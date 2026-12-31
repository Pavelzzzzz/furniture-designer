<script setup lang="ts">
import { computed } from 'vue'
import { selectAllHardware } from '@/engine/hardware/selector'
import { countPartPieces, hasValidModuleDimensions } from '@/engine/model/project'
import { t } from '@/i18n'
import { useCloudStore } from '@/stores/cloud'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const cloudStore = useCloudStore()
const uiStore = useUIStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog
// Чип фурнитуры — по составу текущего проекта, а не по размеру каталога.
const hardwareCount = computed(
  () => selectAllHardware(
    projectStore.modules,
    catalog.hardware(),
    projectStore.project.hardwareSelection,
  ).length,
)
const partsCount = computed(() => countPartPieces(projectStore.parts))
const invalidDimensions = computed(
  () => projectStore.modules.some(m => !hasValidModuleDimensions(m.dimensions)),
)

async function save() {
  const ok = await cloudStore.saveCurrentProject()
  if (ok) {
    uiStore.addToast('success', t('header.savedCloud'))
  } else {
    uiStore.addToast('error', cloudStore.error ?? t('header.saveFailed'))
  }
}

function generate() {
  if (invalidDimensions.value) {
    uiStore.addToast('error', t('toolbar.invalidDimensions'))
    return
  }
  const n = projectStore.generateParts()
  uiStore.addToast(
    n > 0 ? 'success' : 'warning',
    n > 0 ? t('toolbar.calculated', { n }) : t('toolbar.nothingToCalculate'),
  )
}
</script>

<template>
  <div class="toolbar">
    <div class="toolbar-group">
      <button
        class="btn btn-primary btn-sm"
        data-testid="generate-parts-toolbar"
        :disabled="invalidDimensions"
        :title="invalidDimensions ? t('toolbar.invalidDimensions') : undefined"
        @click="generate"
      >
        {{ t('toolbar.generate') }}
      </button>
      <button class="btn btn-secondary btn-sm" @click="save">
        {{ t('toolbar.save') }}
      </button>
    </div>

    <div class="toolbar-group">
      <button
        class="btn btn-ghost btn-sm"
        :title="t('toolbar.undo')"
        :disabled="!projectStore.canUndo"
        @click="projectStore.undo()"
      >
        ↶
      </button>
      <button
        class="btn btn-ghost btn-sm"
        :title="t('toolbar.redo')"
        :disabled="!projectStore.canRedo"
        @click="projectStore.redo()"
      >
        ↷
      </button>
    </div>

    <div class="toolbar-group toolbar-meta">
      <span class="chip">{{ t('toolbar.modulesCount', { n: projectStore.modules.length }) }}</span>
      <span class="chip">{{ t('toolbar.partsCount', { n: partsCount }) }}</span>
      <span class="chip">{{ t('toolbar.hardwareCount', { n: hardwareCount }) }}</span>
    </div>

    <div class="toolbar-group">
      <button
        class="btn btn-ghost btn-sm"
        :title="t('toolbar.panel')"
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
