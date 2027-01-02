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
import { countPartPieces } from '@/engine/model/project'
import { formatPrice } from '@/engine/pricing/currency'
import { materialRowKey } from '@/engine/pricing/quote'
import { t } from '@/i18n'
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
// Единая метрика «деталей» — штуки (сумма quantity), как в раскрое.
const partPieces = computed(() => countPartPieces(parts.value))
// Каталог фурнитуры — из базы знаний (backend), не из проекта.
const hardwareList = computed(() =>
  selectAllHardware(
    projectStore.modules,
    catalog.hardware(),
    projectStore.project.hardwareSelection,
  ),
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

// Смета приходит с бэкенда в валюте ответа (quote.currency, BYN). Все суммы
// показываем и выгружаем в валюте проекта, пересчитывая по его курсам.
const projectCurrency = computed<CurrencyCode>(() => projectStore.project.currency)

function toProjectCurrency(amount: number): number {
  const from = (quote.value?.currency ?? 'BYN') as CurrencyCode
  return projectStore.convertPrice(amount, from)
}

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
    return t('exportView.unitM2')
  if (unit === 'm')
    return t('exportView.unitM')
  if (unit === 'hole')
    return t('exportView.unitHole')
  if (unit === 'sheet')
    return t('exportView.unitSheet')
  if (unit === 'pair')
    return t('exportView.unitPair')
  return t('exportView.unitPiece')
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

const SERVICE_KEYS = new Set(['cutting', 'edge_banding', 'boring'])
const HARDWARE_KEYS = new Set([
  'hinge',
  'drawer_slide',
  'lift_system',
  'sliding_door',
  'leg',
  'connector',
  'handle',
])

function rowLabel(row: QuoteRowView): string {
  if (row.group === 'services')
    return SERVICE_KEYS.has(row.key) ? t(`exportView.services.${row.key}`) : row.key
  if (row.group === 'hardware') {
    const appliance = applianceLabelFromCategory(row.key)
    if (appliance)
      return t('exportView.applianceSuffix', { name: appliance })
    return HARDWARE_KEYS.has(row.key) ? t(`exportView.hardware.${row.key}`) : row.key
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
  return `+${formatPrice(toProjectCurrency(delta), projectCurrency.value)}`
}

function exportQuoteCSV() {
  const q = quote.value
  if (!q) {
    uiStore.addToast('warning', t('exportView.quoteNotReady'))
    return
  }
  const lines: string[] = [
    'group;row;quantity;unit;supplier;price;total;best',
  ]
  const push = (
    group: string,
    rowKey: string,
    qty: number,
    variants: { supplier_name: string, price_byn: number, total: number, is_best: boolean }[],
  ) => {
    for (const v of variants) {
      lines.push(
        [group, rowKey, qty, '', v.supplier_name, toProjectCurrency(v.price_byn), toProjectCurrency(v.total), v.is_best ? t('exportView.csvBestYes') : ''].join(';'),
      )
    }
  }
  for (const row of q.materials)
    push(t('exportView.csvGroupMaterial'), row.name, row.sheets, row.variants)
  for (const row of q.hardware) {
    const appliance = applianceLabelFromCategory(row.category)
    push(
      appliance ? t('exportView.csvGroupAppliance') : t('exportView.csvGroupHardware'),
      appliance ?? row.category,
      row.quantity,
      row.variants,
    )
  }
  for (const row of q.services)
    push(t('exportView.csvGroupService'), row.service, row.quantity, row.variants)
  download(lines.join('\n'), 'quote.csv', 'text/csv;charset=utf-8')
  uiStore.addToast('success', t('exportView.quoteExported'))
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
    uiStore.addToast('warning', t('exportView.noModules'))
    return
  }
  try {
    const buffer = await exportGLB(projectStore.modules)
    downloadBlob(
      new Blob([buffer], { type: 'model/gltf-binary' }),
      'furniture.glb',
    )
    uiStore.addToast('success', t('exportView.glbExported'))
  } catch (e) {
    console.error('GLB export failed:', e)
    uiStore.addToast('error', t('exportView.glbFailed'))
  }
}

function exportCSV() {
  if (parts.value.length === 0) {
    uiStore.addToast(
      'warning',
      t('exportView.calculateFirstHint'),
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
    t('exportView.partsCsvExported'),
  )
}

function exportDXFfile() {
  if (parts.value.length === 0) {
    uiStore.addToast('warning', t('nesting.toastCalculateFirst'))
    return
  }
  download(exportDXF(parts.value), 'parts.dxf', 'application/dxf')
  uiStore.addToast('success', t('exportView.dxfExported'))
}

function exportHW() {
  if (hardwareList.value.length === 0) {
    uiStore.addToast('warning', t('exportView.noHardware'))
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
  uiStore.addToast('success', t('exportView.hardwareExported'))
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
    uiStore.addToast('success', t('exportView.proposalSaved'))
  } catch (e) {
    console.error('Proposal PDF failed:', e)
    uiStore.addToast('error', t('exportView.proposalFailed'))
  } finally {
    proposalBusy.value = false
  }
}

function exportGcodeFile() {
  if (projectStore.parts.length === 0) {
    uiStore.addToast('warning', t('nesting.toastCalculateFirst'))
    return
  }
  const gcode = generateGcode(
    projectStore.parts,
    boringMapsForParts(projectStore.parts),
    { post: gcodePost.value },
  )
  download(gcode, gcodeFilename(projectStore.project.name), 'text/x-gcode;charset=utf-8')
  uiStore.addToast('success', t('exportView.gcodeExported', { post: gcodePost.value.toUpperCase() }))
}

async function exportInstruction() {
  if (projectStore.modules.length === 0) {
    uiStore.addToast('warning', t('exportView.noModulesInstruction'))
    return
  }
  try {
    await exportInstructionPdf(projectStore.modules, projectStore.project.name)
    uiStore.addToast('success', t('exportView.instructionSaved'))
  } catch (e) {
    console.error('Instruction PDF failed:', e)
    uiStore.addToast('error', t('exportView.instructionFailed'))
  }
}
</script>

<template>
  <div class="export-view">
    <h2 class="view-title">
      {{ t('exportView.title') }}
    </h2>

    <div class="export-grid">
      <div class="panel export-card">
        <div class="export-card-icon">
          ▤
        </div>
        <h3>{{ t('exportView.cardCsvTitle') }}</h3>
        <p class="text-muted text-sm">
          {{ t('exportView.cardCsvText') }}
        </p>
        <button class="btn btn-primary btn-sm" @click="exportCSV">
          {{ t('exportView.downloadCsv') }}
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ◫
        </div>
        <h3>{{ t('exportView.cardDxfTitle') }}</h3>
        <p class="text-muted text-sm">
          {{ t('exportView.cardDxfText') }}
        </p>
        <button class="btn btn-secondary btn-sm" @click="exportDXFfile">
          {{ t('exportView.downloadDxf') }}
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ⚙
        </div>
        <h3>{{ t('exportView.cardHardwareTitle') }}</h3>
        <p class="text-muted text-sm">
          {{ t('exportView.cardHardwareText') }}
        </p>
        <button class="btn btn-secondary btn-sm" @click="exportHW">
          {{ t('exportView.downloadCsv') }}
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ◈
        </div>
        <h3>{{ t('exportView.cardGlbTitle') }}</h3>
        <p class="text-muted text-sm">
          {{ t('exportView.cardGlbText') }}
        </p>
        <button class="btn btn-secondary btn-sm" @click="exportGLBfile">
          {{ t('exportView.downloadGlb') }}
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ▦
        </div>
        <h3>{{ t('exportView.cardInstructionTitle') }}</h3>
        <p class="text-muted text-sm">
          {{ t('exportView.cardInstructionText') }}
        </p>
        <button
          class="btn btn-secondary btn-sm"
          data-testid="export-instruction-pdf"
          @click="exportInstruction"
        >
          {{ t('exportView.downloadPdf') }}
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          📑
        </div>
        <h3>{{ t('exportView.cardProposalTitle') }}</h3>
        <p class="text-muted text-sm">
          {{ t('exportView.cardProposalText') }}
        </p>
        <button
          class="btn btn-primary btn-sm"
          data-testid="export-proposal-pdf"
          :disabled="proposalBusy"
          @click="exportProposal"
        >
          {{ proposalBusy ? t('nesting.forming') : t('exportView.downloadProposal') }}
        </button>
      </div>

      <div class="panel export-card">
        <div class="export-card-icon">
          ⚙
        </div>
        <h3>{{ t('exportView.cardGcodeTitle') }}</h3>
        <p class="text-muted text-sm">
          {{ t('exportView.cardGcodeText') }}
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
            {{ t('nesting.downloadNc') }}
          </button>
        </div>
      </div>
    </div>

    <div class="panel summary">
      <div class="prop-grid">
        <div>
          <div class="prop-label">
            {{ t('exportView.statParts') }}
          </div>
          <div class="prop-value">
            {{ partPieces }}
          </div>
        </div>
        <div>
          <div class="prop-label">
            {{ t('exportView.statMaterials') }}
          </div>
          <div class="prop-value">
            {{ totalSheets }}
          </div>
        </div>
        <div>
          <div class="prop-label">
            {{ t('exportView.statHardware') }}
          </div>
          <div class="prop-value">
            {{ hardwareList.length }}
          </div>
        </div>
        <div>
          <div class="prop-label">
            {{ t('exportView.statQuote') }}
          </div>
          <div class="prop-value">
            {{ formatPrice(toProjectCurrency(totals.selected), projectCurrency) }}
          </div>
        </div>
      </div>
    </div>

    <div class="panel quote-panel">
      <div class="quote-head">
        <h3>{{ t('exportView.quoteTitle') }}</h3>
        <div class="quote-head-actions">
          <span v-if="pricingStore.quote && pricingStore.priceBook" class="source-badge">
            {{ t('exportView.supplierPrices') }}
          </span>
          <button
            class="btn btn-secondary btn-sm"
            :disabled="pricingStore.loading"
            @click="pricingStore.requestQuote()"
          >
            {{ t('exportView.recalc') }}
          </button>
          <button class="btn btn-secondary btn-sm" @click="exportQuoteCSV">
            {{ t('exportView.quoteCsv') }}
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
                {{ rows === materialRows ? t('exportView.groupMaterials') : rows === hardwareRows ? t('exportView.groupHardware') : t('exportView.groupServices') }}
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
                  <span class="variant-price">{{ formatPrice(toProjectCurrency(v.price_byn), projectCurrency) }}</span>
                  <span v-if="v.is_best" class="best-badge">{{ t('exportView.best') }}</span>
                  <span v-else-if="deltaToBest(row, v.total)" class="delta">
                    {{ deltaToBest(row, v.total) }}
                  </span>
                </label>
                <span v-if="!variantsOf(row).length" class="text-muted text-sm">
                  {{ t('exportView.noOffers') }}
                </span>
              </td>
              <td class="quote-total">
                {{ formatPrice(toProjectCurrency(row.bestTotal), projectCurrency) }}
              </td>
            </tr>
          </template>
        </tbody>
        <tfoot>
          <tr>
            <td>{{ t('exportView.totalBest') }}</td>
            <td />
            <td />
            <td class="quote-total">
              {{ formatPrice(toProjectCurrency(totals.best), projectCurrency) }}
            </td>
          </tr>
          <tr>
            <td>{{ t('exportView.totalSelected') }}</td>
            <td />
            <td />
            <td class="quote-total">
              {{ formatPrice(toProjectCurrency(totals.selected), projectCurrency) }}
            </td>
          </tr>
        </tfoot>
      </table>
      <p v-else class="text-muted text-sm">
        {{ t('exportView.quoteEmpty') }}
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
