<script setup lang="ts">
import { computed } from 'vue'
import { modulePreset } from '@/engine/cabinet/presets'
import { hasValidModuleDimensions } from '@/engine/model/project'
import { t } from '@/i18n'
import { useKbStore } from '@/stores/kb'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog
const invalidDimensions = computed(
  () => projectStore.modules.some(m => !hasValidModuleDimensions(m.dimensions)),
)

function presetIcon(type: string): string {
  return (catalog.presetFor(type) ?? modulePreset(type)).icon
}
const uiStore = useUIStore()

function removeModule(id: string) {
  projectStore.deleteModule(id)
  uiStore.addToast('info', t('tree.removed'))
}

/** Клик по строке дерева: обычный выбор, Ctrl/Cmd — переключение, Shift — диапазон. */
function onTreeClick(id: string, e: MouseEvent) {
  if (e.ctrlKey || e.metaKey)
    projectStore.toggleModuleSelection(id)
  else if (e.shiftKey)
    projectStore.selectRangeTo(id)
  else
    projectStore.setCurrentModule(id)
}
</script>

<template>
  <div class="tree-wrap">
    <div class="toolbar-title">
      {{ t('tree.title') }}
      <span
        v-if="projectStore.selectedModuleIds.length > 1"
        class="text-xs text-muted"
        data-testid="tree-selection-count"
      >
        {{ t('tree.selected', { n: projectStore.selectedModuleIds.length }) }}
      </span>
    </div>

    <div v-if="projectStore.modules.length === 0" class="empty">
      <p class="text-muted text-sm">
        {{ t('tree.empty') }}
      </p>
      <p class="text-xs text-muted">
        {{ t('tree.emptyAdd') }}
      </p>
    </div>

    <div v-else class="tree">
      <div
        v-for="mod in projectStore.modules"
        :key="mod.id"
        class="tree-item"
        :class="{ selected: projectStore.selectedModuleIds.includes(mod.id) }"
        :data-testid="`tree-module-${mod.id}`"
        @click="onTreeClick(mod.id, $event)"
      >
        <span class="icon">{{ presetIcon(mod.type) }}</span>
        <span class="tree-number" :data-testid="`module-number-${mod.id}`">{{ t('tree.moduleNumber', { n: mod.number }) }}</span>
        <span class="tree-name">{{ mod.name }}</span>
        <span class="tree-dims">{{ mod.dimensions.width }}×{{ mod.dimensions.height }}×{{
          mod.dimensions.depth
        }}</span>
        <button
          class="tree-assembly"
          :title="t('tree.assemblyTitle')"
          :data-testid="`assembly-open-${mod.id}`"
          @click.stop="uiStore.openAssembly(mod.id)"
        >
          ⛶
        </button>
        <button
          class="tree-del"
          :title="t('tree.deleteTitle')"
          @click.stop="removeModule(mod.id)"
        >
          ✕
        </button>
      </div>
    </div>

    <div class="tree-actions">
      <button
        class="btn btn-primary btn-sm w-full"
        data-testid="generate-parts"
        :disabled="invalidDimensions"
        :title="invalidDimensions ? t('toolbar.invalidDimensions') : undefined"
        @click="projectStore.generateParts()"
      >
        {{ t('tree.calculate') }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.tree-wrap {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 12px;
}
.empty {
  padding: 12px 0;
}
.tree {
  flex: 1;
  overflow-y: auto;
  margin: 8px 0;
}
.tree-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 13px;
  border-left: 3px solid transparent;
}
.tree-item:hover {
  background: var(--color-bg);
}
.tree-item.selected {
  background: var(--color-primary-light);
  border-left-color: var(--color-primary);
}
.tree-number {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 600;
  color: var(--color-primary);
  background: var(--color-primary-light);
  border-radius: var(--radius-sm);
  padding: 1px 5px;
}
.tree-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-dims {
  font-size: 10px;
  color: var(--color-text-muted);
}
.tree-assembly,
.tree-del {
  opacity: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--color-danger-text);
  font-size: 12px;
}
.tree-item:hover .tree-assembly,
.tree-item:hover .tree-del {
  opacity: 1;
}
.tree-actions {
  padding-top: 8px;
  border-top: 1px solid var(--color-border);
}
</style>
