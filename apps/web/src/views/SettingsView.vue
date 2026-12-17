<script setup lang="ts">
import { useUIStore } from '@/stores/ui'

const uiStore = useUIStore()
</script>

<template>
  <div class="p-6">
    <h2 class="text-xl font-bold mb-4">
      Настройки
    </h2>
    <div class="panel">
      <div class="form-group">
        <label class="form-label">Тема</label>
        <select class="form-input" :value="uiStore.theme" @change="e => uiStore.setTheme((e.target as HTMLSelectElement).value as 'light' | 'dark')">
          <option value="light">
            Светлая
          </option>
          <option value="dark">
            Тёмная
          </option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Язык</label>
        <select class="form-input" :value="uiStore.language" @change="e => uiStore.language = (e.target as HTMLSelectElement).value as 'ru' | 'en'">
          <option value="ru">
            Русский
          </option>
          <option value="en">
            English
          </option>
        </select>
      </div>
    </div>
  </div>
</template>
