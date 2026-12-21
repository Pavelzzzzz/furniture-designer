<script setup lang="ts">
import type { BoredPart } from '@/engine/boring'
import type { Part } from '@/engine/model/project'
import type { NestingResult, SheetLayout } from '@/engine/nesting'
import { computed, ref } from 'vue'
import { boringMapsForParts, countBoringHoles, HINGE_CUP, SYSTEM_32 } from '@/engine/boring'
import { nestParts } from '@/engine/nesting'
import { getAlgorithmInfo, NESTING_ALGORITHMS, type NestingAlgorithm } from '@/engine/nesting/algorithms'
import { boringMapSvg, sheetMapSvg } from '@/engine/viz/svg'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

const activeTab = ref<'nesting' | 'boring'>('nesting')
const selectedAlgorithm = ref<NestingAlgorithm>('guillotine')
const allowRotation = ref(true)
const kerf = ref(3)

const selectedInfo = computed(() => getAlgorithmInfo(selectedAlgorithm.value))

const DEFAULT_SHEET = { width: 2800, height: 2070 }

interface MaterialGroup {
  materialId: string
  name: string
  priceBySheet: number
  priceCurrency: string
  sheetSize: { width: number, height: number }
  parts: Part[]
  result: NestingResult
  /** Отход материала, м² (площадь листов минус площадь деталей). */
  wasteM2: number
  /** Стоимость отхода, в валюте цены листа. */
  wasteCost: number
}

/** Группировка деталей по материалу + раскрой на листе каждого материала. */
const materialGroups = computed<MaterialGroup[]>(() => {
  const byMaterial = new Map<string, Part[]>()
  for (const p of projectStore.parts) {
    const list = byMaterial.get(p.materialId)
    if (list)
      list.push(p)
    else
      byMaterial.set(p.materialId, [p])
  }

  const groups: MaterialGroup[] = []
  for (const [materialId, parts] of byMaterial) {
    const material = projectStore.materials.find(m => m.id === materialId)
    const sheetSize = material?.sheetSize ?? DEFAULT_SHEET
    const result = nestParts(
      parts,
      sheetSize.width,
      sheetSize.height,
      kerf.value,
      selectedAlgorithm.value,
      allowRotation.value,
    )
    const sheetAreaM2 = (sheetSize.width * sheetSize.height) / 1e6
    const partsAreaM2 = parts.reduce((s, p) => s + (p.width * p.height * p.quantity) / 1e6, 0)
    const wasteM2 = Math.max(result.totalSheets * sheetAreaM2 - partsAreaM2, 0)
    const priceBySheet = material?.pricePerSheet ?? 0
    groups.push({
      materialId,
      name: material?.name ?? materialId,
      priceBySheet,
      priceCurrency: material?.priceCurrency ?? projectStore.project.currency,
      sheetSize,
      parts,
      result,
      wasteM2,
      wasteCost: sheetAreaM2 > 0 ? (wasteM2 / sheetAreaM2) * priceBySheet : 0,
    })
  }
  // Крупные группы (больше деталей) — первыми.
  groups.sort((a, b) => b.parts.length - a.parts.length)
  return groups
})

const totalParts = computed(() => {
  return projectStore.parts.reduce((sum, p) => sum + p.quantity, 0)
})

const totalSheets = computed(() => {
  return materialGroups.value.reduce((sum, g) => sum + g.result.totalSheets, 0)
})

const totalWasteM2 = computed(() => {
  return materialGroups.value.reduce((sum, g) => sum + g.wasteM2, 0)
})

// === Вкладка «Присадка» ===

const boredParts = computed<BoredPart[]>(() =>
  boringMapsForParts(projectStore.parts).filter(p => p.holes.length > 0),
)

const totalHoles = computed(() => countBoringHoles(projectStore.parts))

const boringCostByn = computed(() => totalHoles.value * projectStore.project.settings.serviceRates.boring)

function svgForSheets(sheets: SheetLayout[]): string {
  return sheetMapSvg(sheets, { scale: 0.09, labels: true })
}

function svgForBoring(part: BoredPart): string {
  // Подгоняем масштаб под читаемый размер карточки, а не под общий 0.09:
  // узкие высокие боковины и фасады получаются крупными и с различимыми значками.
  const targetH = 460
  const targetW = 520
  const scale = Math.max(
    0.05,
    Math.min(
      0.6,
      targetH / Math.max(part.height, 1),
      targetW / Math.max(part.width, 1),
    ),
  )
  return boringMapSvg([part], { scale })
}

function exportResult() {
  if (materialGroups.value.length === 0) {
    uiStore.addToast('warning', 'Нет результата раскроя для экспорта')
    return
  }
  const data = JSON.stringify({
    algorithm: selectedAlgorithm.value,
    kerf: kerf.value,
    groups: materialGroups.value.map(g => ({
      material: g.name,
      sheetSize: g.sheetSize,
      sheets: g.result.totalSheets,
      utilization: g.result.averageUtilization,
      wasteM2: Math.round(g.wasteM2 * 100) / 100,
      layout: g.result.sheets,
    })),
  }, null, 2)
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
  <div class="nesting-view">
    <h2 class="text-2xl font-bold mb-4">
      Производственные карты
    </h2>

    <div class="tabs" data-testid="production-tabs">
      <button
        class="tab"
        :class="{ active: activeTab === 'nesting' }"
        data-testid="tab-nesting"
        @click="activeTab = 'nesting'"
      >
        Раскрой
      </button>
      <button
        class="tab"
        :class="{ active: activeTab === 'boring' }"
        data-testid="tab-boring"
        @click="activeTab = 'boring'"
      >
        Присадка
      </button>
    </div>

    <!-- ===== Раскрой ===== -->
    <template v-if="activeTab === 'nesting'">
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
          <p v-if="selectedInfo" class="text-sm text-muted">
            {{ selectedInfo.description }}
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
          <div class="text-sm text-muted">
            деталей
          </div>
        </div>
        <div class="card text-center" data-testid="stat-sheets">
          <div class="text-3xl font-bold">
            {{ totalSheets }}
          </div>
          <div class="text-sm text-muted">
            листов
          </div>
        </div>
        <div class="card text-center" data-testid="stat-waste">
          <div class="text-3xl font-bold">
            {{ totalWasteM2.toFixed(2) }}
          </div>
          <div class="text-sm text-muted">
            м² отхода
          </div>
        </div>
      </div>

      <!-- Группы по материалу -->
      <p v-if="materialGroups.length === 0" class="text-muted mb-4">
        Нет деталей для раскроя. Добавьте модули в проект.
      </p>

      <div
        v-for="group in materialGroups"
        :key="group.materialId"
        class="card mb-6"
        :data-testid="`material-group-${group.materialId}`"
      >
        <div class="flex items-center justify-between mb-2">
          <h3 class="font-semibold">
            {{ group.name }}
          </h3>
          <div class="text-sm text-muted">
            лист {{ group.sheetSize.width }}×{{ group.sheetSize.height }} мм ·
            {{ group.result.totalSheets }} лист(ов) · утилизация
            {{ group.result.averageUtilization.toFixed(1) }}% ·
            отход {{ group.wasteM2.toFixed(2) }} м² (≈{{ group.wasteCost.toFixed(2) }} {{ group.priceCurrency }})
          </div>
        </div>
        <div
          class="overflow-x-auto border rounded bg-white"
          data-testid="sheet-map"
          v-html="svgForSheets(group.result.sheets)"
        />
      </div>

      <button
        v-if="materialGroups.length > 0"
        class="btn btn-secondary w-full"
        data-testid="export-nesting"
        @click="exportResult"
      >
        Экспорт результата (JSON)
      </button>
    </template>

    <!-- ===== Присадка ===== -->
    <template v-else>
      <div class="grid grid-cols-3 gap-4 mb-6">
        <div class="card text-center" data-testid="stat-holes">
          <div class="text-3xl font-bold">
            {{ totalHoles }}
          </div>
          <div class="text-sm text-muted">
            отверстий всего
          </div>
        </div>
        <div class="card text-center">
          <div class="text-3xl font-bold">
            Ø{{ SYSTEM_32.diameter }} мм
          </div>
          <div class="text-sm text-muted">
            32-я система: шаг {{ SYSTEM_32.pitch }}, первое — {{ SYSTEM_32.firstHole }} мм
          </div>
        </div>
        <div class="card text-center" data-testid="stat-boring-cost">
          <div class="text-3xl font-bold">
            {{ boringCostByn.toFixed(2) }} BYN
          </div>
          <div class="text-sm text-muted">
            стоимость присадки (ставка {{ projectStore.project.settings.serviceRates.boring }} BYN/отв.)
          </div>
        </div>
      </div>

      <p class="text-sm text-muted mb-4">
        Присадка рассчитывается по 32-й системе (EN 14793): боковины — колонна Ø5 мм
        (первое отверстие {{ SYSTEM_32.firstHole }} мм от кромки, шаг {{ SYSTEM_32.pitch }} мм);
        фасады — чашки петель Ø35 мм, глубина 12.5 мм, крайние петли в {{ HINGE_CUP.endOffset }} мм от краёв.
        На схеме синие кружки — отверстия 32-й системы Ø5, красные с перекрестием — чашки петель Ø35.
      </p>

      <p v-if="boredParts.length === 0" class="text-muted">
        Нет деталей с присадкой. Добавьте модули в проект.
      </p>

      <div
        v-for="part in boredParts"
        :key="part.name"
        class="card mb-6"
        :data-testid="`boring-part-${part.name}`"
      >
        <div class="flex items-center justify-between mb-2">
          <h3 class="font-semibold">
            {{ part.name }}
          </h3>
          <div class="text-sm text-muted">
            {{ part.width }}×{{ part.height }} мм · {{ part.holes.length }} отв./шт ·
            {{ part.quantity }} шт · всего {{ part.holes.length * part.quantity }}
          </div>
        </div>
        <div
          class="overflow-x-auto border rounded bg-white p-3 flex justify-center"
          data-testid="boring-map"
          v-html="svgForBoring(part)"
        />
      </div>
    </template>
  </div>
</template>

<style scoped>
.nesting-view {
  padding: 24px;
  height: 100%;
  overflow-y: auto;
}
</style>
