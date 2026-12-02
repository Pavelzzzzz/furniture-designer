<script setup lang="ts">
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
</script>

<template>
  <div class="p-6">
    <h2 class="text-xl font-bold mb-4">Раскрой материалов</h2>
    <div class="panel">
      <p class="text-muted">Движок раскроя будет реализован в следующей итерации.</p>
      <p class="text-sm mt-2">Детали: {{ projectStore.parts.length }}</p>
    </div>
  </div>
</template>