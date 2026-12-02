<script setup lang="ts">
import { useProjectStore } from '@/stores/project'
import Canvas3D from '@/components/layout/Canvas3D.vue'

const projectStore = useProjectStore()
</script>

<template>
  <div class="h-full flex flex-col">
    <Canvas3D />
  </div>
</template>