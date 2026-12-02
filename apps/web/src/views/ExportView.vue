<script setup lang="ts">
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
</script>

<template>
  <div class="p-6">
    <h2 class="text-xl font-bold mb-4">Экспорт</h2>
    <div class="panel">
      <p class="text-muted">Экспорт в DXF/CSV/BPP будет реализован в следующей итерации.</p>
    </div>
  </div>
</template>