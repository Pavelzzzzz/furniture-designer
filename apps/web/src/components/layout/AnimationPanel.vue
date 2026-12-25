<script setup lang="ts">
import type { OpeningSpec } from '@/engine/animation/openings'
import { computed } from 'vue'
import { t } from '@/i18n'
import { useAnimationStore } from '@/stores/animation'

const anim = useAnimationStore()

interface Group {
  moduleId: string
  moduleName: string
  items: OpeningSpec[]
}

const groups = computed<Group[]>(() => {
  const map = new Map<string, Group>()
  for (const spec of anim.specs) {
    let group = map.get(spec.moduleId)
    if (!group) {
      group = { moduleId: spec.moduleId, moduleName: spec.moduleName, items: [] }
      map.set(spec.moduleId, group)
    }
    group.items.push(spec)
  }
  return [...map.values()]
})

function percent(key: string): number {
  return Math.round((anim.targets[key] ?? 0) * 100)
}

function livePercent(key: string): number {
  return Math.round((anim.values[key] ?? 0) * 100)
}

function onSlide(key: string, event: Event) {
  const input = event.target as HTMLInputElement
  anim.setTarget(key, Number(input.value) / 100)
}
</script>

<template>
  <div class="flex flex-col h-full">
    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('animation.title') }}
      </div>

      <div v-if="!groups.length" class="text-xs text-muted" data-testid="openings-empty">
        {{ t('animation.empty') }}
      </div>

      <template v-else>
        <div class="anim-actions">
          <button
            class="btn btn-secondary btn-sm"
            data-testid="openings-open-all"
            @click="anim.setAll(1)"
          >
            {{ t('animation.openAll') }}
          </button>
          <button
            class="btn btn-secondary btn-sm"
            data-testid="openings-close-all"
            @click="anim.setAll(0)"
          >
            {{ t('animation.closeAll') }}
          </button>
        </div>

        <div v-for="group in groups" :key="group.moduleId" class="anim-group">
          <div class="text-xs font-semibold text-muted mb-2 uppercase">
            {{ group.moduleName }}
          </div>
          <div v-for="spec in group.items" :key="spec.key" class="panel p-2">
            <div class="anim-row">
              <span class="text-sm">{{ spec.label }}</span>
              <span class="text-xs text-muted" :data-testid="`opening-live-${spec.key}`">
                {{ livePercent(spec.key) }}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              class="anim-slider"
              :value="percent(spec.key)"
              :aria-label="`${group.moduleName}: ${spec.label}`"
              :data-testid="`opening-slider-${spec.key}`"
              @input="onSlide(spec.key, $event)"
            >
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.anim-actions {
  display: flex;
  gap: 6px;
  margin-bottom: 12px;
}
.anim-group {
  margin-bottom: 12px;
}
.anim-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}
.anim-slider {
  width: 100%;
  accent-color: var(--color-primary);
}
</style>
