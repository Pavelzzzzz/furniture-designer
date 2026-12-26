<script setup lang="ts">
import type { BoredPart } from '@/engine/boring'
import type { GcodePost } from '@/engine/export/gcode'
import type { Part } from '@/engine/model/project'
import type { NestingResult, SheetLayout } from '@/engine/nesting'
import { computed, ref, watch } from 'vue'
import { boringMapsForParts, countBoringHoles, HINGE_CUP, SYSTEM_32 } from '@/engine/boring'
import { exportDrawingsPdf } from '@/engine/export/drawingsPdf'
import {
  GCODE_POSTS,
  gcodeFilename,
  generateGcode,
  simulateGcode,
} from '@/engine/export/gcode'
import { countPartPieces } from '@/engine/model/project'
import { nestParts } from '@/engine/nesting'
import { getAlgorithmInfo, NESTING_ALGORITHMS, type NestingAlgorithm } from '@/engine/nesting/algorithms'
import { partDrawingSvg } from '@/engine/viz/drawings'
import { boringMapSvg, sheetMapSvg } from '@/engine/viz/svg'
import { t } from '@/i18n'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

const activeTab = ref<'nesting' | 'boring' | 'drawings' | 'cnc'>('nesting')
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
    // Стоимость отходов — в валюте проекта (цена листа пересчитывается из
    // валюты поставщика по курсам проекта).
    const priceBySheet = projectStore.convertPrice(material?.pricePerSheet, material?.priceCurrency)
    groups.push({
      materialId,
      name: material?.name ?? materialId,
      priceBySheet,
      priceCurrency: projectStore.project.currency,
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

const totalParts = computed(() => countPartPieces(projectStore.parts))

const totalSheets = computed(() => {
  return materialGroups.value.reduce((sum, g) => sum + g.result.totalSheets, 0)
})

const totalWasteM2 = computed(() => {
  return materialGroups.value.reduce((sum, g) => sum + g.wasteM2, 0)
})

// === Вкладка «Присадка» ===

// Все типы деталей проекта (включая детали без присадки — полки, верх/низ,
// задние стенки): пользователь видит полный список, а не только «дырявые».
const allBoredParts = computed<BoredPart[]>(() => boringMapsForParts(projectStore.parts))

// Детали с отверстиями — первыми; внутри группы — по имени.
const boredParts = computed<BoredPart[]>(() =>
  [...allBoredParts.value].sort(
    (a, b) =>
      (b.holes.length > 0 ? 1 : 0) - (a.holes.length > 0 ? 1 : 0)
      || a.name.localeCompare(b.name, 'ru'),
  ),
)

/** Деталь, открытая в модальном детальном просмотре. */
const modalBoringPart = ref<BoredPart | null>(null)

watch(modalBoringPart, (part, _prev, onClean) => {
  if (!part)
    return
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape')
      modalBoringPart.value = null
  }
  window.addEventListener('keydown', onKey)
  onClean(() => window.removeEventListener('keydown', onKey))
})

const totalHoles = computed(() => countBoringHoles(projectStore.parts))

const boringCostByn = computed(() => totalHoles.value * projectStore.project.settings.serviceRates.boring)

function svgForSheets(sheets: SheetLayout[]): string {
  return sheetMapSvg(sheets, { scale: 0.09, labels: true })
}

/** Масштаб карты присадки: панель вписывается в заданный бокс. */
function fitScale(part: BoredPart, maxH: number, maxW: number): number {
  return Math.max(
    0.05,
    Math.min(0.6, maxH / Math.max(part.height, 1), maxW / Math.max(part.width, 1)),
  )
}

/** Превью-значок для компактной карточки: без заголовка и легенды. */
function previewSvg(part: BoredPart): string {
  return boringMapSvg([part], { scale: fitScale(part, 132, 150), labels: false })
}

/** Детальная карта в модальном окне: с подписями и легендой, крупно. */
function detailSvg(part: BoredPart): string {
  return boringMapSvg([part], { scale: fitScale(part, 560, 620) })
}

function exportResult() {
  if (materialGroups.value.length === 0) {
    uiStore.addToast('warning', t('nesting.toastNoResult'))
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
  uiStore.addToast('success', t('nesting.toastExported'))
}

// === Вкладка «Чертежи» ===

const drawingsExporting = ref(false)

function materialName(id: string): string {
  return projectStore.materials.find(m => m.id === id)?.name ?? id
}

function drawingSvg(part: BoredPart): string {
  const meta = projectStore.parts.find(p => p.name === part.name)
  return partDrawingSvg(part, meta, {
    scale: 0.24,
    materialName: meta ? materialName(meta.materialId) : '',
  })
}

async function downloadDrawingsPdf() {
  if (drawingsExporting.value)
    return
  if (projectStore.parts.length === 0) {
    uiStore.addToast('warning', t('nesting.toastCalculateFirst'))
    return
  }
  drawingsExporting.value = true
  try {
    await exportDrawingsPdf(
      projectStore.parts,
      allBoredParts.value,
      materialName,
      projectStore.project.name,
    )
    uiStore.addToast('success', t('nesting.toastDrawingsSaved'))
  } catch (e) {
    console.error('Drawings PDF failed:', e)
    uiStore.addToast('error', t('nesting.toastDrawingsFailed'))
  } finally {
    drawingsExporting.value = false
  }
}

// === Вкладка «ЧПУ» ===

const gcodePost = ref<GcodePost>('grbl')
const gcodeFeed = ref(3200)
const gcodeSpindle = ref(18000)
const gcodeHoles = ref(true)
const gcodeGap = ref(10)

const gcode = computed(() => generateGcode(projectStore.parts, allBoredParts.value, {
  post: gcodePost.value,
  feedRate: gcodeFeed.value,
  spindleSpeed: gcodeSpindle.value,
  includeHoles: gcodeHoles.value,
  gap: gcodeGap.value,
}))
const gcodeSimulation = computed(() => simulateGcode(gcode.value))
const selectedPostNote = computed(() =>
  GCODE_POSTS.find(p => p.id === gcodePost.value)?.note ?? '',
)

function downloadGcode() {
  if (projectStore.parts.length === 0) {
    uiStore.addToast('warning', t('nesting.toastCalculateFirst'))
    return
  }
  const blob = new Blob([gcode.value], { type: 'text/x-gcode;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = gcodeFilename(projectStore.project.name)
  a.click()
  URL.revokeObjectURL(url)
  uiStore.addToast('success', t('nesting.toastGcodeDownloaded'))
}
</script>

<template>
  <div class="nesting-view">
    <h2 class="text-2xl font-bold mb-4">
      {{ t('nesting.title') }}
    </h2>

    <div class="tabs" data-testid="production-tabs">
      <button
        class="tab"
        :class="{ active: activeTab === 'nesting' }"
        data-testid="tab-nesting"
        @click="activeTab = 'nesting'"
      >
        {{ t('nesting.tabNesting') }}
      </button>
      <button
        class="tab"
        :class="{ active: activeTab === 'boring' }"
        data-testid="tab-boring"
        @click="activeTab = 'boring'"
      >
        {{ t('nesting.tabBoring') }}
      </button>
      <button
        class="tab"
        :class="{ active: activeTab === 'drawings' }"
        data-testid="tab-drawings"
        @click="activeTab = 'drawings'"
      >
        {{ t('nesting.tabDrawings') }}
      </button>
      <button
        class="tab"
        :class="{ active: activeTab === 'cnc' }"
        data-testid="tab-cnc"
        @click="activeTab = 'cnc'"
      >
        {{ t('nesting.tabCnc') }}
      </button>
    </div>

    <!-- ===== Раскрой ===== -->
    <template v-if="activeTab === 'nesting'">
      <div class="card mb-6">
        <h3 class="font-semibold mb-4">
          {{ t('nesting.algorithm') }}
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
            <span class="text-sm">{{ t('nesting.allowRotation') }}</span>
          </label>
          <label class="flex items-center gap-2">
            <span class="text-sm">{{ t('nesting.kerf') }}</span>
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
            {{ t('nesting.statParts') }}
          </div>
        </div>
        <div class="card text-center" data-testid="stat-sheets">
          <div class="text-3xl font-bold">
            {{ totalSheets }}
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.statSheets') }}
          </div>
        </div>
        <div class="card text-center" data-testid="stat-waste">
          <div class="text-3xl font-bold">
            {{ totalWasteM2.toFixed(2) }}
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.statWaste') }}
          </div>
        </div>
      </div>

      <!-- Группы по материалу -->
      <p v-if="materialGroups.length === 0" class="text-muted mb-4">
        {{ t('nesting.noParts') }}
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
            {{ t('nesting.groupInfo', {
              w: group.sheetSize.width,
              h: group.sheetSize.height,
              sheets: group.result.totalSheets,
              util: group.result.averageUtilization.toFixed(1),
              waste: group.wasteM2.toFixed(2),
              cost: group.wasteCost.toFixed(2),
              currency: group.priceCurrency,
            }) }}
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
        {{ t('nesting.exportJson') }}
      </button>
    </template>

    <!-- ===== Присадка ===== -->
    <template v-else-if="activeTab === 'boring'">
      <div class="grid grid-cols-3 gap-4 mb-6">
        <div class="card text-center" data-testid="stat-holes">
          <div class="text-3xl font-bold">
            {{ totalHoles }}
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.holesTotal') }}
          </div>
        </div>
        <div class="card text-center">
          <div class="text-3xl font-bold">
            {{ t('nesting.diameter', { d: SYSTEM_32.diameter }) }}
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.system32Info', { pitch: SYSTEM_32.pitch, first: SYSTEM_32.firstHole }) }}
          </div>
        </div>
        <div class="card text-center" data-testid="stat-boring-cost">
          <div class="text-3xl font-bold">
            {{ boringCostByn.toFixed(2) }} BYN
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.boringCost', { rate: projectStore.project.settings.serviceRates.boring }) }}
          </div>
        </div>
      </div>

      <p class="text-sm text-muted mb-4">
        {{ t('nesting.boringDescription', { first: SYSTEM_32.firstHole, pitch: SYSTEM_32.pitch, endOffset: HINGE_CUP.endOffset }) }}
      </p>

      <p v-if="allBoredParts.length === 0" class="text-muted">
        {{ t('nesting.noPartsShort') }}
      </p>

      <p v-else class="text-sm text-muted mb-4">
        {{ t('nesting.clickCardHint') }}
      </p>

      <div class="boring-grid" data-testid="boring-grid">
        <button
          v-for="part in boredParts"
          :key="part.name"
          class="boring-card card"
          :class="{ empty: part.holes.length === 0 }"
          :data-testid="`boring-part-${part.name}`"
          :title="t('nesting.openDetailTitle', { name: part.name })"
          @click="modalBoringPart = part"
        >
          <div class="boring-card-head">
            <span class="font-semibold truncate">№{{ part.numbers.join(', ') }} {{ part.name }}</span>
            <span class="badge" :class="part.holes.length === 0 ? 'badge-plain' : 'badge-holes'">
              {{ part.holes.length > 0 ? t('nesting.holesPerPart', { n: part.holes.length }) : t('nesting.noBoring') }}
            </span>
          </div>
          <div class="text-xs text-muted">
            {{ t('nesting.partDims', { w: part.width, h: part.height, qty: part.quantity, holes: part.holes.length * part.quantity }) }}
          </div>
          <div class="boring-thumb" data-testid="boring-map">
            <span v-if="part.holes.length === 0" class="text-xs text-muted">{{ t('nesting.noBoring') }}</span>
            <span v-else v-html="previewSvg(part)" />
          </div>
        </button>
      </div>

      <!-- Детальный просмотр по клику на карточку -->
      <div
        v-if="modalBoringPart"
        class="boring-modal-overlay"
        data-testid="boring-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="t('nesting.boringModalLabel', { name: modalBoringPart.name })"
        @click.self="modalBoringPart = null"
      >
        <div class="boring-modal card">
          <div class="boring-modal-head">
            <div>
              <h3 class="font-semibold">
                №{{ modalBoringPart.numbers.join(', ') }} {{ modalBoringPart.name }}
              </h3>
              <div class="text-sm text-muted">
                {{ t('nesting.partDimsModal', {
                  w: modalBoringPart.width,
                  h: modalBoringPart.height,
                  holes: modalBoringPart.holes.length,
                  qty: modalBoringPart.quantity,
                  total: modalBoringPart.holes.length * modalBoringPart.quantity,
                }) }}
              </div>
            </div>
            <button
              class="btn btn-secondary boring-modal-close"
              data-testid="boring-modal-close"
              :aria-label="t('nesting.close')"
              @click="modalBoringPart = null"
            >
              ✕
            </button>
          </div>
          <div class="boring-modal-body overflow-auto border rounded bg-white p-3 flex justify-center">
            <span
              v-if="modalBoringPart.holes.length === 0"
              class="text-sm text-muted"
            >
              {{ t('nesting.noBoringDetail') }}
            </span>
            <span v-else v-html="detailSvg(modalBoringPart)" />
          </div>
        </div>
      </div>
    </template>

    <!-- ===== Чертежи ===== -->
    <template v-else-if="activeTab === 'drawings'">
      <div class="card mb-6 flex items-center justify-between gap-4">
        <div>
          <h3 class="font-semibold">
            {{ t('nesting.drawingsTitle') }}
          </h3>
          <p class="text-sm text-muted">
            {{ t('nesting.drawingsDesc') }}
          </p>
        </div>
        <button
          class="btn btn-primary"
          data-testid="export-drawings-pdf"
          :disabled="drawingsExporting || projectStore.parts.length === 0"
          @click="downloadDrawingsPdf"
        >
          {{ drawingsExporting ? t('nesting.forming') : t('nesting.downloadDrawings') }}
        </button>
      </div>

      <p v-if="allBoredParts.length === 0" class="text-muted">
        {{ t('nesting.noPartsCalculate') }}
      </p>

      <div class="boring-grid" data-testid="drawings-grid">
        <div
          v-for="part in boredParts"
          :key="part.name"
          class="boring-card card"
          :data-testid="`drawing-part-${part.name}`"
        >
          <div class="boring-card-head">
            <span class="font-semibold truncate">№{{ part.numbers.join(', ') }} {{ part.name }}</span>
            <span class="badge badge-plain">{{ t('nesting.qtyShort', { n: part.quantity }) }}</span>
          </div>
          <div class="text-xs text-muted">
            {{ t('nesting.partDimsShort', { w: part.width, h: part.height, holes: part.holes.length }) }}
          </div>
          <div class="boring-thumb drawing-thumb" v-html="drawingSvg(part)" />
        </div>
      </div>
    </template>

    <!-- ===== ЧПУ (G-code) ===== -->
    <template v-else>
      <div class="card mb-6">
        <h3 class="font-semibold mb-2">
          {{ t('nesting.cncTitle') }}
        </h3>
        <div class="grid grid-cols-2 gap-4">
          <label class="flex flex-col gap-1">
            <span class="text-sm">{{ t('nesting.post') }}</span>
            <select v-model="gcodePost" class="select" data-testid="gcode-post">
              <option v-for="p in GCODE_POSTS" :key="p.id" :value="p.id">
                {{ p.label }}
              </option>
            </select>
            <span class="text-xs text-muted">{{ selectedPostNote }}</span>
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm">{{ t('nesting.feed') }}</span>
            <input v-model.number="gcodeFeed" type="number" min="100" max="20000" class="input">
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm">{{ t('nesting.spindle') }}</span>
            <input v-model.number="gcodeSpindle" type="number" min="1000" max="30000" class="input">
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm">{{ t('nesting.gap') }}</span>
            <input v-model.number="gcodeGap" type="number" min="0" max="100" class="input">
          </label>
        </div>
        <label class="flex items-center gap-2 mt-4">
          <input v-model="gcodeHoles" type="checkbox" class="checkbox" data-testid="gcode-holes">
          <span class="text-sm">{{ t('nesting.cutHoles') }}</span>
        </label>
      </div>

      <div class="grid grid-cols-4 gap-4 mb-6">
        <div class="card text-center" data-testid="gcode-contours">
          <div class="text-3xl font-bold">
            {{ gcodeSimulation.cutMoves }}
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.cutMoves') }}
          </div>
        </div>
        <div class="card text-center">
          <div class="text-3xl font-bold">
            {{ gcodeSimulation.rapidMoves }}
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.rapidMoves') }}
          </div>
        </div>
        <div class="card text-center" data-testid="gcode-duration">
          <div class="text-3xl font-bold">
            {{ t('nesting.duration', { n: Math.ceil(gcodeSimulation.durationSec / 60) }) }}
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.timeEstimate') }}
          </div>
        </div>
        <div class="card text-center">
          <div class="text-3xl font-bold">
            {{ gcodeSimulation.bounds.maxX.toFixed(0) }}×{{ gcodeSimulation.bounds.maxY.toFixed(0) }}
          </div>
          <div class="text-sm text-muted">
            {{ t('nesting.workArea') }}
          </div>
        </div>
      </div>

      <div class="card mb-4">
        <div class="flex items-center justify-between mb-2">
          <h3 class="font-semibold">
            G-code ({{ gcodePost.toUpperCase() }})
          </h3>
          <button
            class="btn btn-primary"
            data-testid="export-gcode"
            @click="downloadGcode"
          >
            {{ t('nesting.downloadNc') }}
          </button>
        </div>
        <pre class="gcode-preview" data-testid="gcode-preview">{{ gcode }}</pre>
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

/* Компактная сетка карточек присадки: много колонок, карточки кликабельны. */
.boring-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 12px;
}

.boring-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s, transform 0.1s;
}

.boring-card:hover,
.boring-card:focus-visible {
  border-color: var(--c-primary, #2563eb);
  box-shadow: 0 2px 8px rgb(37 99 235 / 0.2);
  transform: translateY(-1px);
}

.boring-card.empty {
  opacity: 0.65;
}

.boring-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.badge {
  flex-shrink: 0;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}

.badge-holes {
  background: #dbeafe;
  color: #1d4ed8;
}

.badge-plain {
  background: var(--c-bg-muted, #e5e7eb);
  color: #4b5563;
}

/* Значок схемы вписывается в фиксированный бокс превью. */
.boring-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 136px;
  overflow: hidden;
  border: 1px solid var(--c-border, #e5e7eb);
  border-radius: 6px;
  background: #fff;
}

.boring-thumb :deep(svg) {
  max-width: 100%;
  max-height: 100%;
}

/* Модальный детальный просмотр: поверх шапки (z-index 100), ниже тостов (2000). */
.boring-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(15 23 42 / 0.55);
}

.boring-modal {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(860px, 100%);
  max-height: 90vh;
}

.boring-modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.boring-modal-close {
  flex-shrink: 0;
}

.boring-modal-body {
  max-height: calc(90vh - 120px);
}

.drawing-thumb {
  height: auto;
  min-height: 136px;
  padding: 4px;
}

.gcode-preview {
  max-height: 420px;
  overflow: auto;
  padding: 12px;
  border: 1px solid var(--c-border, #e5e7eb);
  border-radius: 8px;
  background: #0f172a;
  color: #e2e8f0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
}
</style>
