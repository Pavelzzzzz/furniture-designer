<script setup lang="ts">
import { computed } from 'vue'
import {
  exportDXF,
  exportHardwareCSV,
  exportPartsCSV,
} from '@/engine/export/exporters'
import { exportGLB } from '@/engine/export/glb'
import { selectAllHardware } from '@/engine/hardware/selector'
import { formatPrice } from '@/engine/pricing/currency'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

function materialName(id: string) {
  return projectStore.materials.find(m => m.id === id)?.name || id
}

const parts = computed(() => projectStore.parts)
const hardwareList = computed(() =>
  selectAllHardware(projectStore.modules, projectStore.hardware),
)

const totalSheets = computed(() => {
  const byMaterial = new Map<string, number>()
  parts.value.forEach(p =>
    byMaterial.set(p.materialId, (byMaterial.get(p.materialId) || 0) + 1),
  )
  return byMaterial.size
})

const totalCost = computed(() => {
  const hw = hardwareList.value.reduce(
    (s, h) =>
      s
      + projectStore.convertPrice(h.item.price, h.item.priceCurrency)
      * h.quantity,
    0,
  )
  const mat = parts.value.reduce((s, p) => {
    const m = projectStore.materials.find(x => x.id === p.materialId)
    return s + (m?.pricePerSheet || 0) * 0
  }, 0)
  return hw + mat
})

function download(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

async function exportGLBfile() {
  if (projectStore.modules.length === 0) {
    uiStore.addToast('warning', 'В проекте нет модулей для экспорта')
    return
  }
  try {
    const buffer = await exportGLB(projectStore.modules)
    downloadBlob(
      new Blob([buffer], { type: 'model/gltf-binary' }),
      'furniture.glb',
    )
    uiStore.addToast('success', 'GLB выгружен (glTF Binary, для AR/просмотра)')
  } catch (e) {
    console.error('GLB export failed:', e)
    uiStore.addToast('error', 'Ошибка экспорта GLB')
  }
}

function exportCSV() {
  if (parts.value.length === 0) {
    uiStore.addToast(
      'warning',
      'Сначала рассчитайте детали (кнопка «Рассчитать детали»)',
    )
    return
  }
  download(
    exportPartsCSV(parts.value, materialName),
    'parts.csv',
    'text/csv;charset=utf-8',
  )
  uiStore.addToast(
    'success',
    'CSV раскроя выгружен (совместим с Базис-Мебельщик)',
  )
}

function exportDXFfile() {
  if (parts.value.length === 0) {
    uiStore.addToast('warning', 'Сначала рассчитайте детали')
    return
  }
  download(exportDXF(parts.value), 'parts.dxf', 'application/dxf')
  uiStore.addToast('success', 'DXF выгружен (R12, полилинии деталей)')
}

function exportHW() {
  if (hardwareList.value.length === 0) {
    uiStore.addToast('warning', 'Нет фурнитуры для выгрузки')
    return
  }
  const flat = hardwareList.value.map(h => ({
    name: h.item.name,
    brand: h.item.brand,
    article: h.item.article,
    quantity: h.quantity,
    price: projectStore.convertPrice(h.item.price, h.item.priceCurrency),
  }))
  download(
    exportHardwareCSV(flat, projectStore.project.currency),
    'hardware.csv',
    'text/csv;charset=utf-8',
  )
  uiStore.addToast('success', 'Ведомость фурнитуры выгружена')
}
</script>

<template>
  <div class="export-view">
    <h2 class="view-title">
      Экспорт производства
    </h2>

    <div class="export-grid">
      <div class="panel export-card">
        <div class="export-card-icon">
          ▤
        </div>
        <h3>Раскрой (CSV)</h3>
        <p class="text-muted text-sm">
          Детали с размерами, материалом, кромкой и количеством. Разделитель
          «;», BOM — открывается в Excel и импортируется в Базис-Мебельщик.
        </p>
        <button class="btn btn-primary btn-sm" @click="exportCSV">
          Скачать CSV
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ◫
        </div>
        <h3>Чертёж (DXF)</h3>
        <p class="text-muted text-sm">
          Контуры всех деталей в DXF R12 (POLYLINE) — для ЧПУ и раскройных
          станков.
        </p>
        <button class="btn btn-secondary btn-sm" @click="exportDXFfile">
          Скачать DXF
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ⚙
        </div>
        <h3>Фурнитура (CSV)</h3>
        <p class="text-muted text-sm">
          Ведомость фурнитуры с брендом, артикулом, количеством и суммой.
        </p>
        <button class="btn btn-secondary btn-sm" @click="exportHW">
          Скачать CSV
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ◈
        </div>
        <h3>3D-модель (GLB)</h3>
        <p class="text-muted text-sm">
          glTF Binary со всеми модулями — для просмотра на телефоне и
          AR-презентации клиенту.
        </p>
        <button class="btn btn-secondary btn-sm" @click="exportGLBfile">
          Скачать GLB
        </button>
      </div>
    </div>

    <div class="panel summary">
      <div class="prop-grid">
        <div>
          <div class="prop-label">
            Деталей в раскрое
          </div>
          <div class="prop-value">
            {{ parts.length }}
          </div>
        </div>
        <div>
          <div class="prop-label">
            Материалов
          </div>
          <div class="prop-value">
            {{ totalSheets }}
          </div>
        </div>
        <div>
          <div class="prop-label">
            Позиций фурнитуры
          </div>
          <div class="prop-value">
            {{ hardwareList.length }}
          </div>
        </div>
        <div>
          <div class="prop-label">
            Стоимость фурнитуры
          </div>
          <div class="prop-value">
            {{ formatPrice(totalCost, projectStore.project.currency) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.export-view {
  padding: 24px;
  height: 100%;
  overflow-y: auto;
}
.view-title {
  font-size: 20px;
  font-weight: 700;
  margin-bottom: 20px;
}
.export-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 16px;
  margin-bottom: 20px;
}
.export-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.export-card-icon {
  font-size: 28px;
  color: var(--color-primary);
}
.export-card h3 {
  font-size: 15px;
  font-weight: 600;
}
.export-card .btn {
  align-self: flex-start;
  margin-top: 4px;
}
.summary {
  max-width: 640px;
}
</style>
