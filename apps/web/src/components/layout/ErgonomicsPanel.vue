<script setup lang="ts">
import { computed } from 'vue'
import { checkErgonomics } from '@/engine/ergonomics'
import { useAnimationStore } from '@/stores/animation'
import { useProjectStore } from '@/stores/project'
import { useStandardsStore } from '@/stores/standards'

const projectStore = useProjectStore()
const anim = useAnimationStore()
const standardsStore = useStandardsStore()

const norms = computed(() => standardsStore.ergonomics)
const issues = computed(() =>
  checkErgonomics(projectStore.modules, anim.values, standardsStore.provider),
)
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="toolbar-title">
        Эргономика
      </div>

      <div class="text-xs text-muted mb-3" data-testid="ergonomics-norms">
        Рабочая поверхность {{ norms.worktopMinMm }}–{{ norms.worktopMaxMm }} мм ·
        проход от {{ norms.passageMinMm }} мм ·
        коллизии дверей и ящиков при открытии
      </div>

      <div v-if="!issues.length" class="ergo-ok" data-testid="ergonomics-ok">
        Нормы соблюдены, коллизий нет.
      </div>
      <div v-else class="flex flex-col gap-2">
        <div
          v-for="issue in issues"
          :key="issue.id"
          class="ergo-issue"
          :class="issue.level"
          data-testid="ergonomics-issue"
        >
          {{ issue.message }}
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ergo-ok {
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: #dcfce7;
  color: #166534;
  font-size: 12px;
}
.ergo-issue {
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  line-height: 1.4;
}
.ergo-issue.warning {
  background: #fef3c7;
  color: #92400e;
}
.ergo-issue.error {
  background: #fee2e2;
  color: #991b1b;
}

:global(.dark) .ergo-ok {
  background: rgba(34, 197, 94, 0.18);
  color: #86efac;
}
:global(.dark) .ergo-issue.warning {
  background: rgba(245, 158, 11, 0.2);
  color: #fcd34d;
}
:global(.dark) .ergo-issue.error {
  background: rgba(239, 68, 68, 0.2);
  color: #fca5a5;
}
</style>
