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
import { nestParts } from '@/engine/nesting'
import { getAlgorithmInfo, NESTING_ALGORITHMS, type NestingAlgorithm } from '@/engine/nesting/algorithms'
import { partDrawingSvg } from '@/engine/viz/drawings'
import { boringMapSvg, sheetMapSvg } from '@/engine/viz/svg'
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
    uiStore.addToast('warning', 'Сначала рассчитайте детали')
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
    uiStore.addToast('success', 'Размерные чертежи сохранены (PDF)')
  } catch (e) {
    console.error('Drawings PDF failed:', e)
    uiStore.addToast('error', 'Ошибка экспорта чертежей')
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
    uiStore.addToast('warning', 'Сначала рассчитайте детали')
    return
  }
  const blob = new Blob([gcode.value], { type: 'text/x-gcode;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = gcodeFilename(projectStore.project.name)
  a.click()
  URL.revokeObjectURL(url)
  uiStore.addToast('success', 'G-code выгружен')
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
      <button
        class="tab"
        :class="{ active: activeTab === 'drawings' }"
        data-testid="tab-drawings"
        @click="activeTab = 'drawings'"
      >
        Чертежи
      </button>
      <button
        class="tab"
        :class="{ active: activeTab === 'cnc' }"
        data-testid="tab-cnc"
        @click="activeTab = 'cnc'"
      >
        ЧПУ (G-code)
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
    <template v-else-if="activeTab === 'boring'">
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

      <p v-if="allBoredParts.length === 0" class="text-muted">
        Нет деталей. Добавьте модули в проект.
      </p>

      <p v-else class="text-sm text-muted mb-4">
        Нажмите на карточку детали, чтобы открыть детальный просмотр схемы присадки.
      </p>

      <div class="boring-grid" data-testid="boring-grid">
        <button
          v-for="part in boredParts"
          :key="part.name"
          class="boring-card card"
          :class="{ empty: part.holes.length === 0 }"
          :data-testid="`boring-part-${part.name}`"
          :title="`Открыть детальный просмотр: ${part.name}`"
          @click="modalBoringPart = part"
        >
          <div class="boring-card-head">
            <span class="font-semibold truncate">№{{ part.numbers.join(', ') }} {{ part.name }}</span>
            <span class="badge" :class="part.holes.length === 0 ? 'badge-plain' : 'badge-holes'">
              {{ part.holes.length > 0 ? `${part.holes.length} отв./шт` : 'без присадки' }}
            </span>
          </div>
          <div class="text-xs text-muted">
            {{ part.width }}×{{ part.height }} мм · {{ part.quantity }} шт · всего
            {{ part.holes.length * part.quantity }} отв.
          </div>
          <div class="boring-thumb" data-testid="boring-map">
            <span v-if="part.holes.length === 0" class="text-xs text-muted">без присадки</span>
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
        :aria-label="`Присадка: ${modalBoringPart.name}`"
        @click.self="modalBoringPart = null"
      >
        <div class="boring-modal card">
          <div class="boring-modal-head">
            <div>
              <h3 class="font-semibold">
                №{{ modalBoringPart.numbers.join(', ') }} {{ modalBoringPart.name }}
              </h3>
              <div class="text-sm text-muted">
                {{ modalBoringPart.width }}×{{ modalBoringPart.height }} мм ·
                {{ modalBoringPart.holes.length }} отв./шт ·
                {{ modalBoringPart.quantity }} шт · всего
                {{ modalBoringPart.holes.length * modalBoringPart.quantity }}
              </div>
            </div>
            <button
              class="btn btn-secondary boring-modal-close"
              data-testid="boring-modal-close"
              aria-label="Закрыть"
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
              Деталь без присадки по 32-й системе (полка, задняя стенка и т. п.).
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
            Размерные чертежи деталей
          </h3>
          <p class="text-sm text-muted">
            Контур панели, габариты, кромка (синяя линия), отверстия присадки и основная надпись.
            PDF: титульная спецификация + по странице на каждую позицию.
          </p>
        </div>
        <button
          class="btn btn-primary"
          data-testid="export-drawings-pdf"
          :disabled="drawingsExporting || projectStore.parts.length === 0"
          @click="downloadDrawingsPdf"
        >
          {{ drawingsExporting ? 'Формирование…' : 'Скачать чертежи (PDF)' }}
        </button>
      </div>

      <p v-if="allBoredParts.length === 0" class="text-muted">
        Нет деталей. Добавьте модули в проект и рассчитайте детали.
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
            <span class="badge badge-plain">{{ part.quantity }} шт</span>
          </div>
          <div class="text-xs text-muted">
            {{ part.width }}×{{ part.height }} мм · {{ part.holes.length }} отв.
          </div>
          <div class="boring-thumb drawing-thumb" v-html="drawingSvg(part)" />
        </div>
      </div>
    </template>

    <!-- ===== ЧПУ (G-code) ===== -->
    <template v-else>
      <div class="card mb-6">
        <h3 class="font-semibold mb-2">
          Постпроцессор и режимы
        </h3>
        <div class="grid grid-cols-2 gap-4">
          <label class="flex flex-col gap-1">
            <span class="text-sm">Постпроцессор</span>
            <select v-model="gcodePost" class="select" data-testid="gcode-post">
              <option v-for="p in GCODE_POSTS" :key="p.id" :value="p.id">
                {{ p.label }}
              </option>
            </select>
            <span class="text-xs text-muted">{{ selectedPostNote }}</span>
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm">Подача при резании (мм/мин)</span>
            <input v-model.number="gcodeFeed" type="number" min="100" max="20000" class="input">
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm">Обороты шпинделя (об/мин)</span>
            <input v-model.number="gcodeSpindle" type="number" min="1000" max="30000" class="input">
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-sm">Зазор между деталями (мм)</span>
            <input v-model.number="gcodeGap" type="number" min="0" max="100" class="input">
          </label>
        </div>
        <label class="flex items-center gap-2 mt-4">
          <input v-model="gcodeHoles" type="checkbox" class="checkbox" data-testid="gcode-holes">
          <span class="text-sm">Прорезать отверстия присадки (32-я система, чашки петель)</span>
        </label>
      </div>

      <div class="grid grid-cols-4 gap-4 mb-6">
        <div class="card text-center" data-testid="gcode-contours">
          <div class="text-3xl font-bold">
            {{ gcodeSimulation.cutMoves }}
          </div>
          <div class="text-sm text-muted">
            режущих ходов
          </div>
        </div>
        <div class="card text-center">
          <div class="text-3xl font-bold">
            {{ gcodeSimulation.rapidMoves }}
          </div>
          <div class="text-sm text-muted">
            быстрых переходов
          </div>
        </div>
        <div class="card text-center" data-testid="gcode-duration">
          <div class="text-3xl font-bold">
            {{ Math.ceil(gcodeSimulation.durationSec / 60) }} мин
          </div>
          <div class="text-sm text-muted">
            оценка времени
          </div>
        </div>
        <div class="card text-center">
          <div class="text-3xl font-bold">
            {{ gcodeSimulation.bounds.maxX.toFixed(0) }}×{{ gcodeSimulation.bounds.maxY.toFixed(0) }}
          </div>
          <div class="text-sm text-muted">
            поле обработки, мм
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
            Скачать .nc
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
