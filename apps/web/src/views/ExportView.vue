<script setup lang="ts">
import type { GcodePost } from '@/engine/export/gcode'
import type { PurchaseVariants } from '@/engine/model/project'
import type { CurrencyCode } from '@/engine/pricing/currency'
import type {
  HardwareQuoteLineDto,
  ServiceQuoteLineDto,
} from '@/engine/pricing/quote'
import { computed, onMounted, ref } from 'vue'
import { applianceLabelFromCategory } from '@/engine/appliances/catalog'
import { boringMapsForParts } from '@/engine/boring'
import {
  exportDXF,
  exportHardwareCSV,
  exportPartsCSV,
} from '@/engine/export/exporters'
import {
  GCODE_POSTS,
  gcodeFilename,
  generateGcode,
} from '@/engine/export/gcode'
import { exportGLB } from '@/engine/export/glb'
import { exportInstructionPdf } from '@/engine/export/instructionPdf'
import { buildProposalDocument, exportProposalPdf } from '@/engine/export/proposalPdf'
import { selectAllHardware } from '@/engine/hardware/selector'
import { formatPrice } from '@/engine/pricing/currency'
import { materialRowKey } from '@/engine/pricing/quote'
import { useKbStore } from '@/stores/kb'
import { usePricingStore } from '@/stores/pricing'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()
const pricingStore = usePricingStore()
const kbStore = useKbStore()
const catalog = kbStore.catalog

function materialName(id: string) {
  return projectStore.materials.find(m => m.id === id)?.name || id
}

const parts = computed(() => projectStore.parts)
// Каталог фурнитуры — из базы знаний (backend), не из проекта.
const hardwareList = computed(() =>
  selectAllHardware(projectStore.modules, catalog.hardware()),
)

const totalSheets = computed(() => {
  const byMaterial = new Map<string, number>()
  parts.value.forEach(p =>
    byMaterial.set(p.materialId, (byMaterial.get(p.materialId) || 0) + 1),
  )
  return byMaterial.size
})

// === Смета производства (Фаза 1) ===

const quote = computed(() => pricingStore.quote)
const totals = computed(() => pricingStore.totals)

onMounted(() => {
  // Прайс-бук нужен для бейджа источника цен; смета — из живого бэкенда.
  void pricingStore.loadPriceBook()
  void pricingStore.requestQuote()
})

const currency = computed<CurrencyCode>(() =>
  (quote.value?.currency ?? 'BYN') as CurrencyCode,
)

interface QuoteRowView {
  key: string
  group: keyof PurchaseVariants
  label: string
  quantity: number
  unit: string
  bestTotal: number
}

function unitLabel(unit: string): string {
  if (unit === 'm2')
    return 'м²'
  if (unit === 'm')
    return 'п.м'
  if (unit === 'hole')
    return 'отв.'
  if (unit === 'sheet')
    return 'листов'
  if (unit === 'pair')
    return 'пар'
  return 'шт'
}

const materialRows = computed<QuoteRowView[]>(() =>
  (quote.value?.materials ?? []).map(row => ({
    key: materialRowKey(row),
    group: 'materials' as const,
    label: row.name,
    quantity: row.sheets,
    unit: 'sheet',
    bestTotal: row.best_total,
  })),
)

const hardwareRows = computed<QuoteRowView[]>(() =>
  (quote.value?.hardware ?? []).map((row: HardwareQuoteLineDto) => ({
    key: row.category,
    group: 'hardware' as const,
    label: row.category,
    quantity: row.quantity,
    unit: 'piece',
    bestTotal: row.best_total,
  })),
)

const serviceRows = computed<QuoteRowView[]>(() =>
  (quote.value?.services ?? []).map((row: ServiceQuoteLineDto) => ({
    key: row.service,
    group: 'services' as const,
    label: row.service,
    quantity: row.quantity,
    unit: row.unit,
    bestTotal: row.best_total,
  })),
)

const SERVICE_LABELS: Record<string, string> = {
  cutting: 'Распил ЛДСП',
  edge_banding: 'Кромка ПВХ',
  boring: 'Присадка',
}

const HARDWARE_LABELS: Record<string, string> = {
  hinge: 'Петли',
  drawer_slide: 'Направляющие',
  lift_system: 'Подъёмники',
  sliding_door: 'Раздвижные двери',
  leg: 'Ножки',
  connector: 'Коннекторы',
  handle: 'Ручки',
}

function rowLabel(row: QuoteRowView): string {
  if (row.group === 'services')
    return SERVICE_LABELS[row.key] ?? row.key
  if (row.group === 'hardware') {
    const appliance = applianceLabelFromCategory(row.key)
    if (appliance)
      return `${appliance} (техника)`
    return HARDWARE_LABELS[row.key] ?? row.key
  }
  return row.label
}

function variantsOf(row: QuoteRowView) {
  const q = quote.value
  if (!q)
    return []
  if (row.group === 'materials') {
    const m = q.materials.find(x => materialRowKey(x) === row.key)
    return m?.variants ?? []
  }
  if (row.group === 'hardware')
    return q.hardware.find(x => x.category === row.key)?.variants ?? []
  return q.services.find(x => x.service === row.key)?.variants ?? []
}

function selectedSupplierId(row: QuoteRowView): string {
  return projectStore.project.purchaseVariants[row.group][row.key] ?? ''
}

function chooseVariant(row: QuoteRowView, supplierId: string) {
  // Повторный клик по выбранному — сброс на «лучший вариант».
  const next = selectedSupplierId(row) === supplierId ? '' : supplierId
  projectStore.setVariantSelection(row.group, row.key, next)
}

function deltaToBest(row: QuoteRowView, total: number): string {
  const delta = Math.round((total - row.bestTotal) * 100) / 100
  if (delta <= 0)
    return ''
  return `+${formatPrice(delta, currency.value)}`
}

function exportQuoteCSV() {
  const q = quote.value
  if (!q) {
    uiStore.addToast('warning', 'Смета ещё не рассчитана')
    return
  }
  const lines: string[] = [
    'group;row;quantity;unit;supplier;price_byn;total_byn;best',
  ]
  const push = (
    group: string,
    rowKey: string,
    qty: number,
    variants: { supplier_name: string, price_byn: number, total: number, is_best: boolean }[],
  ) => {
    for (const v of variants) {
      lines.push(
        [group, rowKey, qty, '', v.supplier_name, v.price_byn, v.total, v.is_best ? 'да' : ''].join(';'),
      )
    }
  }
  for (const row of q.materials)
    push('материал', row.name, row.sheets, row.variants)
  for (const row of q.hardware) {
    const appliance = applianceLabelFromCategory(row.category)
    push(
      appliance ? 'техника' : 'фурнитура',
      appliance ?? row.category,
      row.quantity,
      row.variants,
    )
  }
  for (const row of q.services)
    push('услуга', row.service, row.quantity, row.variants)
  download(lines.join('\n'), 'quote.csv', 'text/csv;charset=utf-8')
  uiStore.addToast('success', 'Смета выгружена (CSV)')
}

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

const proposalBusy = ref(false)
const gcodePost = ref<GcodePost>('grbl')

async function exportProposal() {
  if (proposalBusy.value)
    return
  proposalBusy.value = true
  try {
    const doc = buildProposalDocument({
      project: projectStore.project,
      quote: quote.value,
      totals: totals.value,
    })
    await exportProposalPdf(doc)
    uiStore.addToast('success', 'Коммерческое предложение сохранено (PDF)')
  } catch (e) {
    console.error('Proposal PDF failed:', e)
    uiStore.addToast('error', 'Ошибка экспорта КП')
  } finally {
    proposalBusy.value = false
  }
}

function exportGcodeFile() {
  if (projectStore.parts.length === 0) {
    uiStore.addToast('warning', 'Сначала рассчитайте детали')
    return
  }
  const gcode = generateGcode(
    projectStore.parts,
    boringMapsForParts(projectStore.parts),
    { post: gcodePost.value },
  )
  download(gcode, gcodeFilename(projectStore.project.name), 'text/x-gcode;charset=utf-8')
  uiStore.addToast('success', `G-code выгружен (${gcodePost.value.toUpperCase()})`)
}

async function exportInstruction() {
  if (projectStore.modules.length === 0) {
    uiStore.addToast('warning', 'Нет модулей для инструкции сборки')
    return
  }
  try {
    await exportInstructionPdf(projectStore.modules, projectStore.project.name)
    uiStore.addToast('success', 'PDF-инструкция сборки выгружена')
  } catch (e) {
    console.error('Instruction PDF failed:', e)
    uiStore.addToast('error', 'Ошибка экспорта PDF-инструкции')
  }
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

      <div class="panel export-card">
        <div class="export-card-icon">
          ▦
        </div>
        <h3>Инструкция сборки (PDF)</h3>
        <p class="text-muted text-sm">
          Разнесённые схемы каждого модуля с подписями деталей и ведомостью
          крепежа — по странице на модуль.
        </p>
        <button
          class="btn btn-secondary btn-sm"
          data-testid="export-instruction-pdf"
          @click="exportInstruction"
        >
          Скачать PDF
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          📑
        </div>
        <h3>Коммерческое предложение (PDF)</h3>
        <p class="text-muted text-sm">
          КП клиенту: состав проекта, габариты модулей, материалы, фурнитура,
          услуги и итоговая сумма по текущей смете.
        </p>
        <button
          class="btn btn-primary btn-sm"
          data-testid="export-proposal-pdf"
          :disabled="proposalBusy"
          @click="exportProposal"
        >
          {{ proposalBusy ? 'Формирование…' : 'Скачать КП (PDF)' }}
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ⚙
        </div>
        <h3>G-code для ЧПУ (.nc)</h3>
        <p class="text-muted text-sm">
          Контуры деталей и отверстия присадки по постпроцессорам GRBL, Mach3,
          LinuxCNC. Детали раскладываются в поле с зазором 10 мм.
        </p>
        <div class="gcode-export-row">
          <select
            v-model="gcodePost"
            class="input input-sm"
            data-testid="export-gcode-post"
          >
            <option v-for="p in GCODE_POSTS" :key="p.id" :value="p.id">
              {{ p.label }}
            </option>
          </select>
          <button
            class="btn btn-secondary btn-sm"
            data-testid="export-gcode-file"
            @click="exportGcodeFile"
          >
            Скачать .nc
          </button>
        </div>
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
            Смета (с выбором)
          </div>
          <div class="prop-value">
            {{ formatPrice(totals.selected, currency) }}
          </div>
        </div>
      </div>
    </div>

    <div class="panel quote-panel">
      <div class="quote-head">
        <h3>Смета производства</h3>
        <div class="quote-head-actions">
          <span v-if="pricingStore.quote && pricingStore.priceBook" class="source-badge">
            цены поставщиков (БД)
          </span>
          <button
            class="btn btn-secondary btn-sm"
            :disabled="pricingStore.loading"
            @click="pricingStore.requestQuote()"
          >
            Пересчитать
          </button>
          <button class="btn btn-secondary btn-sm" @click="exportQuoteCSV">
            Смета CSV
          </button>
        </div>
      </div>

      <p v-if="pricingStore.error" class="text-muted text-sm">
        {{ pricingStore.error }}
      </p>

      <table v-if="quote" class="quote-table" data-testid="quote-table">
        <tbody>
          <template
            v-for="rows in [materialRows, hardwareRows, serviceRows]"
            :key="rows === materialRows ? 'm' : rows === hardwareRows ? 'h' : 's'"
          >
            <tr v-if="rows.length">
              <td colspan="4" class="quote-group">
                {{ rows === materialRows ? 'Материалы' : rows === hardwareRows ? 'Фурнитура' : 'Услуги' }}
              </td>
            </tr>
            <tr
              v-for="row in rows"
              :key="`${row.group}:${row.key}`"
              class="quote-row"
            >
              <td class="quote-label">
                {{ rowLabel(row) }}
              </td>
              <td class="quote-qty">
                {{ row.quantity }} {{ unitLabel(row.unit) }}
              </td>
              <td class="quote-variants">
                <label
                  v-for="v in variantsOf(row)"
                  :key="v.supplier_id"
                  class="variant-option"
                  :class="{ active: selectedSupplierId(row) === v.supplier_id }"
                >
                  <input
                    type="radio"
                    :name="`variant-${row.group}-${row.key}`"
                    :checked="selectedSupplierId(row) === v.supplier_id"
                    @change="chooseVariant(row, v.supplier_id)"
                  >
                  <span class="variant-name">{{ v.supplier_name }}</span>
                  <span class="variant-price">{{ formatPrice(v.price_byn, currency) }}</span>
                  <span v-if="v.is_best" class="best-badge">лучшая</span>
                  <span v-else-if="deltaToBest(row, v.total)" class="delta">
                    {{ deltaToBest(row, v.total) }}
                  </span>
                </label>
                <span v-if="!variantsOf(row).length" class="text-muted text-sm">
                  нет предложений
                </span>
              </td>
              <td class="quote-total">
                {{ formatPrice(row.bestTotal, currency) }}
              </td>
            </tr>
          </template>
        </tbody>
        <tfoot>
          <tr>
            <td>Итого (лучшие варианты)</td>
            <td />
            <td />
            <td class="quote-total">
              {{ formatPrice(totals.best, currency) }}
            </td>
          </tr>
          <tr>
            <td>Итого (с выбором закупки)</td>
            <td />
            <td />
            <td class="quote-total">
              {{ formatPrice(totals.selected, currency) }}
            </td>
          </tr>
        </tfoot>
      </table>
      <p v-else class="text-muted text-sm">
        Смета пуста — добавьте модули и рассчитайте детали.
      </p>
    </div>
  </div>
</template>

<style scoped>
.gcode-export-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.gcode-export-row .input {
  flex: 1;
  min-width: 0;
}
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
  color: var(--color-primary-text);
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
  margin-bottom: 20px;
}
.quote-panel {
  max-width: 900px;
}
.quote-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.quote-head h3 {
  font-size: 15px;
  font-weight: 600;
}
.quote-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.source-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 10px;
  background: var(--color-surface-2, #eee);
  color: var(--color-text-muted, #666);
}
.quote-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.quote-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--color-border, #ddd);
  vertical-align: top;
}
.quote-group {
  font-weight: 600;
  background: var(--color-surface-2, #f5f5f5);
}
.quote-label {
  white-space: nowrap;
}
.quote-qty {
  white-space: nowrap;
  color: var(--color-text-muted, #666);
}
.quote-total {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.quote-variants {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.variant-option {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border: 1px solid var(--color-border, #ddd);
  border-radius: 6px;
  cursor: pointer;
}
.variant-option.active {
  border-color: var(--color-primary);
  background: color-mix(in srgb, var(--color-primary) 8%, transparent);
}
.variant-name {
  font-weight: 500;
}
.variant-price {
  color: var(--color-text-muted, #666);
  font-variant-numeric: tabular-nums;
}
.best-badge {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 8px;
  background: #2e7d32;
  color: #fff;
}
.delta {
  font-size: 11px;
  color: var(--color-danger-text);
}
</style>
