<script setup lang="ts">
import type { Module } from '@/engine/model/project'
import type { ShelfCheck } from '@/engine/structural'
import { computed } from 'vue'
import { shelfCheckForModule, structuralIssuesForProject } from '@/engine/structural'
import { t } from '@/i18n'
import { useProjectStore } from '@/stores/project'
import { useStandardsStore } from '@/stores/standards'

const projectStore = useProjectStore()
const standardsStore = useStandardsStore()

/** Замечания по всему проекту: пролёты полок, широкий навес и т.п. */
const issues = computed(() =>
  structuralIssuesForProject(projectStore.modules, standardsStore.provider),
)

/** Полки корпусных модулей с расчётом пролёта — для правки нагрузки. */
const shelves = computed(() =>
  projectStore.modules
    .map(mod => ({ mod, check: shelfCheckForModule(mod, standardsStore.structural) }))
    .filter((entry): entry is { mod: Module, check: ShelfCheck } => entry.check !== null),
)

function setShelfLoad(modId: string, value: number): void {
  const mod = projectStore.modules.find(m => m.id === modId)
  if (!mod || !Number.isFinite(value))
    return
  projectStore.updateModule(modId, {
    parameters: { ...mod.parameters, shelfLoadKgPerMeter: Math.max(1, value) },
  })
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('constructor.title') }}
      </div>

      <div class="text-xs text-muted mb-3" data-testid="constructor-norms">
        {{ t('constructor.norms', { load: standardsStore.structural.shelfBaseLoadKgPerM }) }}
      </div>

      <div v-if="!issues.length" class="constructor-ok" data-testid="constructor-ok">
        {{ t('constructor.ok') }}
      </div>
      <div v-else class="flex flex-col gap-2 mb-3">
        <div
          v-for="(issue, i) in issues"
          :key="`${issue.code}-${issue.moduleId ?? 'project'}-${i}`"
          class="constructor-issue"
          :class="issue.severity"
          data-testid="constructor-issue"
        >
          {{ issue.message }}
        </div>
      </div>

      <template v-if="shelves.length">
        <div class="toolbar-title mt-2">
          {{ t('constructor.shelves') }}
        </div>
        <div
          v-for="{ mod, check } in shelves"
          :key="mod.id"
          class="shelf-row"
          data-testid="constructor-shelf"
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs truncate">{{ mod.name }}</span>
            <span
              class="text-xs"
              :class="check.spanMm > check.limitMm ? 'over-limit' : 'text-muted'"
            >
              {{ t('constructor.dims', { span: Math.round(check.spanMm), limit: check.limitMm }) }}
            </span>
          </div>
          <label class="flex items-center gap-2 text-xs text-muted mt-1">
            {{ t('constructor.load') }}
            <input
              class="form-input"
              type="number"
              min="1"
              step="5"
              :value="check.loadKgPerMeter"
              data-testid="constructor-shelf-load"
              @change="setShelfLoad(mod.id, Number(($event.target as HTMLInputElement).value))"
            >
          </label>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.constructor-ok {
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: #dcfce7;
  color: #166534;
  font-size: 12px;
}
.constructor-issue {
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  line-height: 1.4;
}
.constructor-issue.warning {
  background: #fef3c7;
  color: #92400e;
}
.constructor-issue.error {
  background: #fee2e2;
  color: #991b1b;
}
.shelf-row {
  padding: 6px 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  margin-bottom: 6px;
}
.over-limit {
  color: #dc2626;
}

:global(.dark) .constructor-ok {
  background: rgba(34, 197, 94, 0.18);
  color: #86efac;
}
:global(.dark) .constructor-issue.warning {
  background: rgba(245, 158, 11, 0.2);
  color: #fcd34d;
}
:global(.dark) .constructor-issue.error {
  background: rgba(239, 68, 68, 0.2);
  color: #fca5a5;
}
</style>
