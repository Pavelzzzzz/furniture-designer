<script setup lang="ts">
import { useUIStore } from '@/stores/ui'

const uiStore = useUIStore()

function dismiss(id: string) {
  uiStore.removeToast(id)
}

function icon(type: string) {
  switch (type) {
    case 'success': return '✓'
    case 'error': return '✗'
    case 'warning': return '⚠'
    default: return 'ℹ'
  }
}
</script>

<template>
  <div class="toast-container">
    <div
      v-for="toast in uiStore.toasts"
      :key="toast.id"
      class="toast"
      :class="toast.type"
    >
      <span class="font-bold">{{ icon(toast.type) }}</span>
      <span class="flex-1">{{ toast.message }}</span>
      <button class="text-muted hover:text-black" @click="dismiss(toast.id)">
        ✕
      </button>
    </div>
  </div>
</template>
