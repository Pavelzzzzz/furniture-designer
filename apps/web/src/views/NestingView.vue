<script setup lang="ts">
import type { NestingResult } from '@/engine/nesting'
import { computed, ref } from 'vue'
import { nestParts } from '@/engine/nesting'
import { getAlgorithmInfo, NESTING_ALGORITHMS, type NestingAlgorithm } from '@/engine/nesting/algorithms'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

const selectedAlgorithm = ref<NestingAlgorithm>('guillotine')
const allowRotation = ref(true)
const kerf = ref(3)
const result = ref<NestingResult | null>(null)
const isCalculating = ref(false)

const selectedInfo = computed(() => getAlgorithmInfo(selectedAlgorithm.value))

const totalParts = computed(() => {
  return projectStore.parts.reduce((sum, p) => sum + p.quantity, 0)
})

const totalArea = computed(() => {
  return projectStore.parts.reduce((sum, p) => sum + (p.width * p.height * p.quantity) / 1e6, 0)
})

function calculateNesting() {
  if (projectStore.parts.length === 0) {
    uiStore.addToast('warning', 'Нет деталей для раскроя. Добавьте модули в проект.')
    return
  }

  isCalculating.value = true

  setTimeout(() => {
    try {
      const res = nestParts(projectStore.parts, 2800, 2070, kerf.value, selectedAlgorithm.value, allowRotation.value)
      result.value = res
      uiStore.addToast('success', `Раскрой готов: ${res.totalSheets} листов`)
    } catch (e) {
      uiStore.addToast('error', `Ошибка раскроя: ${e}`)
    } finally {
      isCalculating.value = false
    }
  }, 10)
}

function exportResult() {
  if (!result.value)
    return

  const data = JSON.stringify(result.value, null, 2)
  const blob = new Blob([data], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'nesting_result.json'
  a.click()
  URL.revokeObjectURL(url)
  uiStore.addToast('success', 'Результат экспортирован')
}
</script>

<template>
  <div class="p-6">
    <h2 class="text-2xl font-bold mb-6">
      Раскрой материала
    </h2>

    <!-- Algorithm Selection -->
    <div class="card mb-6">
      <h3 class="font-semibold mb-4">
        Алгоритм раскроя
      </h3>
      <div class="space-y-2">
        <select v-model="selectedAlgorithm" class="select w-full">
          <option v-for="alg in NESTING_ALGORITHMS" :key="alg.id" :value="alg.id">
            {{ alg.name }}
          </option>
        </select>
        <p v-if="selectedInfo" class="text-sm text-gray-500">
          {{ selectedInfo.description }}
        </p>
        <p v-if="selectedInfo" class="text-xs text-gray-400">
          Категория: {{ selectedInfo.category }} · Время: ~{{ selectedInfo.avgTimeMs }} ms · Ротация:
          {{ selectedInfo.supportsRotation ? 'да' : 'нет' }}
        </p>
      </div>

      <div class="flex items-center gap-4 mt-4">
        <label class="flex items-center gap-2">
          <input v-model="allowRotation" type="checkbox" class="checkbox">
          <span class="text-sm">Разрешить поворот на 90°</span>
        </label>
        <label class="flex items-center gap-2">
          <span class="text-sm">Ширина пропила (мм):</span>
          <input v-model="kerf" type="number" min="0" max="10" class="input input-sm w-20">
        </label>
      </div>
    </div>

    <!-- Stats -->
    <div class="grid grid-cols-3 gap-4 mb-6">
      <div class="card text-center">
        <div class="text-3xl font-bold">
          {{ totalParts }}
        </div>
        <div class="text-sm text-gray-500">
          деталей
        </div>
      </div>
      <div class="card text-center">
        <div class="text-3xl font-bold">
          {{ totalArea.toFixed(2) }}
        </div>
        <div class="text-sm text-gray-500">
          м² материала
        </div>
      </div>
      <div class="card text-center">
        <div class="text-3xl font-bold">
          {{ result?.totalSheets ?? '—' }}
        </div>
        <div class="text-sm text-gray-500">
          листов
        </div>
      </div>
    </div>

    <!-- Calculate Button -->
    <button class="btn btn-primary w-full mb-6" :disabled="isCalculating" @click="calculateNesting">
      {{ isCalculating ? 'Расчёт...' : 'Рассчитать раскрой' }}
    </button>

    <!-- Results -->
    <div v-if="result" class="space-y-4">
      <div class="card">
        <h3 class="font-semibold mb-2">
          Результат
        </h3>
        <div class="grid grid-cols-2 gap-4 text-sm">
          <div>
            <span class="text-gray-500">Алгоритм:</span>
            {{ getAlgorithmInfo(result.algorithm)?.name }}
          </div>
          <div>
            <span class="text-gray-500">Утилизация:</span>
            {{ result.averageUtilization.toFixed(1) }}%
          </div>
          <div>
            <span class="text-gray-500">Листов:</span>
            {{ result.totalSheets }}
          </div>
          <div>
            <span class="text-gray-500">Деталей:</span>
            {{ result.totalParts }}
          </div>
        </div>
      </div>

      <button class="btn btn-secondary w-full" @click="exportResult">
        Экспорт результата (JSON)
      </button>
    </div>
  </div>
</template>
