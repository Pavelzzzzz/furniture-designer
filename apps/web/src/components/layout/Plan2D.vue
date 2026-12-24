<script setup lang="ts">
import type { FabricObject, TPointerEventInfo } from 'fabric'
import type { PlanViewMode } from '@/engine/plan/projection'
import { Canvas, Point, Rect, Text } from 'fabric'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  projectModule,
  unprojectPosition,
  viewBounds,
} from '@/engine/plan/projection'
import { magnetSnap, toSnapBox } from '@/engine/snap'
import { t } from '@/i18n'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()

const wrapRef = ref<HTMLDivElement>()
const canvasEl = ref<HTMLCanvasElement>()
const isEmpty = ref(true)
const viewMode = ref<PlanViewMode>('plan')

const VIEWS = computed<Array<{ id: PlanViewMode, label: string }>>(() => [
  { id: 'plan', label: t('plan.plan') },
  { id: 'facade', label: t('plan.facade') },
  { id: 'section', label: t('plan.section') },
])

const GRID = 50
const GRID_FINE = 10
const MIN_ZOOM = 0.01
const MAX_ZOOM = 4

let canvas: Canvas | null = null
let resizeObserver: ResizeObserver | null = null

const rects = new Map<string, Rect>()
const labels = new Map<string, Text>()
const rectIds = new WeakMap<Rect, string>()
/** Floor reference line shown in facade/section views. */
let floorRect: Rect | null = null

let panning = false
let panLast = { x: 0, y: 0 }

/** Кастомная резинка выделения: Ctrl/Cmd+drag по пустому месту. */
const bandActive = ref(false)
const bandBox = ref({ left: 0, top: 0, width: 0, height: 0 })
let bandStartClient: { x: number, y: number } | null = null
/** Флаг согласования fabric-активного объекта с выделением стора. */
/**
 * Флаг «синхронизируем fabric из store»: программный
 * setActiveObject/discardActiveObject синхронно генерирует fabric-события
 * selection:created/cleared, которые не должны писать обратно в store и
 * урезать выделение до одного объекта.
 */
let fabricReconciling = false

/** Axes a drag gesture may change in the current view. */
function dragAxes(mode: PlanViewMode) {
  if (mode === 'plan')
    return { x: true, z: true }
  if (mode === 'facade')
    return { x: true, y: true }
  return { z: true, y: true }
}

function snap(value: number, fine: boolean): number {
  const grid = fine ? GRID_FINE : GRID
  return Math.round(value / grid) * grid
}

function zoomOf(): number {
  return canvas ? canvas.getZoom() : 1
}

function updateStrokeWidths() {
  const zoom = zoomOf()
  const selected = projectStore.selectedModuleIds
  for (const [id, rect] of rects) {
    rect.set({ strokeWidth: (selected.includes(id) ? 2 : 1) / zoom })
  }
  // Подписи не должны перекрывать соседей: шрифт уменьшается по ширине
  // модуля и скрывается, если подпись всё равно не влезает (отдалённый план).
  for (const [id, rect] of rects) {
    const label = labels.get(id)
    if (!label)
      continue
    const availW = (rect.width ?? 0) * zoom
    const availH = (rect.height ?? 0) * zoom
    const chars = Math.max(String(label.text ?? '').length, 1)
    // ~0.62 — средняя ширина символа при font-size 12px.
    const fitPx = Math.min(12, availW / (0.62 * chars))
    if (fitPx >= 7 && availH >= 14) {
      label.set({ visible: true, fontSize: fitPx / zoom })
    } else {
      label.set({ visible: false })
    }
  }
  if (floorRect)
    floorRect.set({ strokeWidth: 1 / zoom })
}

function ensureFloorRect() {
  if (!canvas || floorRect)
    return
  floorRect = new Rect({
    objectCaching: false,
    originX: 'left',
    originY: 'center',
    selectable: false,
    evented: false,
    fill: '#94a3b8',
    stroke: '#94a3b8',
  })
  canvas.add(floorRect)
}

function syncFloorRect() {
  if (!canvas)
    return
  if (viewMode.value === 'plan') {
    if (floorRect)
      floorRect.set({ visible: false })
    return
  }
  ensureFloorRect()
  const b = viewBounds(projectStore.modules, viewMode.value)
  const minX = b ? b.minX : -1000
  const maxX = b ? b.maxX : 1000
  floorRect?.set({
    visible: true,
    left: minX - 100,
    top: 0,
    width: maxX - minX + 200,
    height: 1 / zoomOf(),
    strokeWidth: 1 / zoomOf(),
  })
}

function syncFromStore() {
  if (!canvas)
    return
  const modules = projectStore.modules
  isEmpty.value = modules.length === 0
  const seen = new Set<string>()
  for (const m of modules) {
    seen.add(m.id)
    const p = projectModule(m, viewMode.value)
    let rect = rects.get(m.id)
    if (!rect) {
      rect = new Rect({
        objectCaching: false,
        originX: 'center',
        originY: 'center',
        fill: 'rgba(148, 163, 184, 0.12)',
        borderColor: 'transparent',
        transparentCorners: false,
        hasControls: false,
        selectable: true,
      })
      rectIds.set(rect, m.id)
      rects.set(m.id, rect)
      const label = new Text(m.name, {
        objectCaching: false,
        originX: 'center',
        originY: 'center',
        fill: '#6b7280',
        selectable: false,
        evented: false,
        hasControls: false,
      })
      labels.set(m.id, label)
      canvas.add(rect, label)
    }
    const selected = projectStore.selectedModuleIds.includes(m.id)
    rect.set({
      left: p.cx,
      top: p.cy,
      width: p.width,
      height: p.height,
      angle: p.angle,
      fill: selected ? 'rgba(59, 130, 246, 0.18)' : 'rgba(148, 163, 184, 0.12)',
      stroke: selected ? '#3b82f6' : '#94a3b8',
    })
    // `set` does not refresh fabric's cached hit-test coords (aCoords),
    // so hit-testing (findTarget) would use stale geometry.
    rect.setCoords()
    const label = labels.get(m.id)
    if (label) {
      label.set({
        text: m.name,
        left: p.cx,
        top: p.cy,
        angle: p.angle,
      })
    }
  }
  for (const [id, rect] of rects) {
    if (!seen.has(id)) {
      const label = labels.get(id)
      if (label)
        canvas.remove(label)
      canvas.remove(rect)
      rects.delete(id)
      labels.delete(id)
    }
  }
  syncFloorRect()
  updateStrokeWidths()
  canvas.requestRenderAll()
}

function fitToModules() {
  if (!canvas)
    return
  const modules = projectStore.modules
  const el = wrapRef.value
  if (!el)
    return
  const cw = el.clientWidth
  const ch = el.clientHeight
  const b = viewBounds(modules, viewMode.value)
  if (!b) {
    canvas.setViewportTransform([0.15, 0, 0, 0.15, cw / 2, ch / 2])
    updateStrokeWidths()
    canvas.requestRenderAll()
    return
  }
  const bw = Math.max(b.maxX - b.minX, 1)
  const bh = Math.max(b.maxY - b.minY, 1)
  const zoom = Math.min(Math.min(cw / bw, ch / bh) * 0.85, MAX_ZOOM)
  const z = Math.max(zoom, MIN_ZOOM)
  const cx = (b.minX + b.maxX) / 2
  const cy = (b.minY + b.maxY) / 2
  canvas.setViewportTransform([z, 0, 0, z, cw / 2 - cx * z, ch / 2 - cy * z])
  updateStrokeWidths()
  canvas.requestRenderAll()
}

function moduleIdOf(target: unknown): string | null {
  return target instanceof Rect ? (rectIds.get(target) ?? null) : null
}

// selection:created/updated carry the list of selected objects (not a pointer event)
function onSelectionCreated(opt: { selected?: FabricObject[] }) {
  if (fabricReconciling)
    return
  const id = moduleIdOf(opt.selected?.[0])
  if (id)
    projectStore.setCurrentModule(id)
}

function onSelectionCleared() {
  if (fabricReconciling)
    return
  if (projectStore.selectedModuleIds.length > 0)
    projectStore.clearSelection()
}

// Fabric 6 fires `object:moving` during a drag and `object:modified` when it
// ends; both payloads carry the dragged object (and an optional source event).
function onObjectTransform(opt: { target?: FabricObject, e?: Event }) {
  const id = moduleIdOf(opt.target)
  if (!id)
    return
  const rect = opt.target as Rect
  const e = opt.e as MouseEvent | undefined
  const fine = !!e && e.shiftKey
  const mod = projectStore.modules.find(m => m.id === id)
  if (!mod)
    return
  // Grid first…
  const cx = snap(rect.left ?? 0, fine)
  const cy = snap(rect.top ?? 0, fine)
  const base = unprojectPosition(
    viewMode.value,
    cx,
    cy,
    mod.dimensions,
    mod.position,
  )
  // …then magnets win: align edges/centers to neighbours, floor and walls.
  const others = projectStore.modules.filter(m => m.id !== id).map(toSnapBox)
  const mag = magnetSnap(
    toSnapBox({ position: base, dimensions: mod.dimensions }),
    others,
    {
      axes: dragAxes(viewMode.value),
    },
  )
  projectStore.moveModule(id, {
    x: mag.x,
    y: mag.y,
    z: mag.z,
  })
  // Reflect the snapped position back onto the fabric rect so the magnet
  // pull is visible during the gesture.
  const snapped = projectModule(
    {
      position: { x: mag.x, y: mag.y, z: mag.z },
      rotation: mod.rotation,
      dimensions: mod.dimensions,
    },
    viewMode.value,
  )
  rect.set({ left: snapped.cx, top: snapped.cy })
  // `set` does not refresh fabric's cached hit-test coords (aCoords)
  rect.setCoords()
  canvas?.requestRenderAll()
}

function onWheel(opt: TPointerEventInfo<WheelEvent>) {
  if (!canvas)
    return
  const e = opt.e
  e.preventDefault()
  const zoom = canvas.getZoom()
  const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1
  const next = Math.min(Math.max(zoom * factor, MIN_ZOOM), MAX_ZOOM)
  if (next === zoom)
    return
  canvas.zoomToPoint(canvas.getViewportPoint(e), next)
  updateStrokeWidths()
  canvas.requestRenderAll()
}

function onCanvasDown(opt: TPointerEventInfo) {
  if (!opt.target) {
    panning = true
    const e = opt.e as MouseEvent
    panLast = { x: e.clientX, y: e.clientY }
  }
}

/**
 * Захват фазы capture на обёртке: срабатывает ДО слушателя fabric на
 * upperCanvasEl. Для Ctrl/Cmd/Shift-жестов гасим mousedown, чтобы fabric
 * не сводил выделение к одному модулю до нашей обработки, а Ctrl+drag по
 * пустому месту запускал кастомную резинку вместо панорамирования.
 */
function onWrapMouseDownCapture(e: MouseEvent) {
  if (!canvas || e.button !== 0)
    return
  const modKey = e.ctrlKey || e.metaKey
  const target = canvas.findTarget(e)
  const id = target ? rectIds.get(target as Rect) ?? null : null
  if (id && (modKey || e.shiftKey)) {
    e.stopPropagation()
    if (e.shiftKey && !modKey)
      projectStore.selectRangeTo(id)
    else
      projectStore.toggleModuleSelection(id)
    return
  }
  if (!id && modKey) {
    e.stopPropagation()
    startRubberBand(e)
  }
}

function startRubberBand(e: MouseEvent) {
  bandStartClient = { x: e.clientX, y: e.clientY }
  bandActive.value = true
  updateBandBox(e.clientX, e.clientY)
  window.addEventListener('mousemove', onBandMouseMove)
  window.addEventListener('mouseup', onBandMouseUp)
}

function updateBandBox(clientX: number, clientY: number) {
  const wrap = wrapRef.value
  if (!wrap || !bandStartClient)
    return
  const wr = wrap.getBoundingClientRect()
  const x1 = Math.min(bandStartClient.x, clientX) - wr.left
  const y1 = Math.min(bandStartClient.y, clientY) - wr.top
  const x2 = Math.max(bandStartClient.x, clientX) - wr.left
  const y2 = Math.max(bandStartClient.y, clientY) - wr.top
  bandBox.value = { left: x1, top: y1, width: x2 - x1, height: y2 - y1 }
}

function onBandMouseMove(e: MouseEvent) {
  updateBandBox(e.clientX, e.clientY)
}

function onBandMouseUp(e: MouseEvent) {
  window.removeEventListener('mousemove', onBandMouseMove)
  window.removeEventListener('mouseup', onBandMouseUp)
  bandActive.value = false
  const start = bandStartClient
  bandStartClient = null
  finishRubberBand(start?.x ?? e.clientX, start?.y ?? e.clientY, e.clientX, e.clientY)
}

/** Пересечение Bands с прямоугольниками модулей в координатах сцены. */
function finishRubberBand(startClientX: number, startClientY: number, clientX: number, clientY: number) {
  if (!canvas)
    return
  const canvasRect = canvasEl.value?.getBoundingClientRect()
  if (!canvasRect)
    return
  const vt = canvas.viewportTransform
  const a = vt[0] ?? 1
  const d = vt[3] ?? 1
  // Клиентские координаты → координаты вьюпорта канваса → сцена.
  const sx1 = (Math.min(startClientX, clientX) - canvasRect.left - vt[4]) / a
  const sx2 = (Math.max(startClientX, clientX) - canvasRect.left - vt[4]) / a
  const sy1 = (Math.min(startClientY, clientY) - canvasRect.top - vt[5]) / d
  const sy2 = (Math.max(startClientY, clientY) - canvasRect.top - vt[5]) / d
  const ids: string[] = []
  for (const m of projectStore.modules) {
    const r = rects.get(m.id)
    if (!r)
      continue
    // originX/Y = 'center': left/top — центр прямоугольника.
    const cx = r.left ?? 0
    const cy = r.top ?? 0
    const hw = (r.width ?? 0) / 2
    const hh = (r.height ?? 0) / 2
    if (cx + hw >= sx1 && cx - hw <= sx2 && cy + hh >= sy1 && cy - hh <= sy2)
      ids.push(m.id)
  }
  projectStore.setSelection(ids)
}

function onCanvasMove(opt: TPointerEventInfo) {
  if (!panning || !canvas)
    return
  const e = opt.e as MouseEvent
  const dx = e.clientX - panLast.x
  const dy = e.clientY - panLast.y
  panLast = { x: e.clientX, y: e.clientY }
  canvas.relativePan(new Point(dx, dy))
  canvas.requestRenderAll()
}

function onWindowMouseUp() {
  panning = false
}

function setView(mode: PlanViewMode) {
  if (viewMode.value === mode)
    return
  viewMode.value = mode
  syncFromStore()
  fitToModules()
}

watch(
  () => projectStore.modules,
  () => syncFromStore(),
)

function applySelectionStyles() {
  const selected = projectStore.selectedModuleIds
  for (const [id, rect] of rects) {
    rect.set({
      fill: selected.includes(id) ? 'rgba(59, 130, 246, 0.18)' : 'rgba(148, 163, 184, 0.12)',
      stroke: selected.includes(id) ? '#3b82f6' : '#94a3b8',
    })
    rect.setCoords()
  }
}

watch(
  () => projectStore.selectedModuleIds,
  () => {
    if (!canvas)
      return
    applySelectionStyles()
    canvas.requestRenderAll()
  },
)

watch(
  () => projectStore.currentModuleId,
  () => {
    if (!canvas)
      return
    const id = projectStore.currentModuleId
    const rect = id ? rects.get(id) : undefined
    fabricReconciling = true
    try {
      if (rect)
        canvas.setActiveObject(rect)
      else if (canvas.getActiveObject())
        canvas.discardActiveObject()
    } finally {
      fabricReconciling = false
    }
    syncFromStore()
  },
)

onMounted(() => {
  if (!canvasEl.value || !wrapRef.value)
    return
  canvas = new Canvas(canvasEl.value, { selection: false })
  canvas.setDimensions({
    width: wrapRef.value.clientWidth,
    height: wrapRef.value.clientHeight,
  })
  canvas.on('selection:created', onSelectionCreated)
  canvas.on('selection:updated', onSelectionCreated)
  canvas.on('selection:cleared', onSelectionCleared)
  canvas.on('object:moving', onObjectTransform)
  canvas.on('object:modified', onObjectTransform)
  canvas.on('mouse:wheel', onWheel)
  canvas.on('mouse:down', onCanvasDown)
  canvas.on('mouse:move', onCanvasMove)
  window.addEventListener('mouseup', onWindowMouseUp)
  wrapRef.value.addEventListener('mousedown', onWrapMouseDownCapture, true)
  resizeObserver = new ResizeObserver(() => {
    if (!canvas || !wrapRef.value)
      return
    canvas.setDimensions({
      width: wrapRef.value.clientWidth,
      height: wrapRef.value.clientHeight,
    })
    canvas.requestRenderAll()
  })
  resizeObserver.observe(wrapRef.value)
  syncFromStore()
  fitToModules()
})

onBeforeUnmount(() => {
  window.removeEventListener('mouseup', onWindowMouseUp)
  wrapRef.value?.removeEventListener('mousedown', onWrapMouseDownCapture, true)
  window.removeEventListener('mousemove', onBandMouseMove)
  window.removeEventListener('mouseup', onBandMouseUp)
  resizeObserver?.disconnect()
  canvas?.dispose()
  canvas = null
  rects.clear()
  labels.clear()
  floorRect = null
})

defineExpose({ fitToModules })
</script>

<template>
  <div ref="wrapRef" class="plan-wrap">
    <canvas ref="canvasEl" />
    <div class="plan-views">
      <button
        v-for="v in VIEWS"
        :key="v.id"
        class="plan-view-btn"
        :class="{ active: viewMode === v.id }"
        :title="t('plan.viewTitle', { label: v.label })"
        @click="setView(v.id)"
      >
        {{ v.label }}
      </button>
    </div>
    <button class="plan-fit" :title="t('plan.fit')" @click="fitToModules">
      ⤢
    </button>
    <div v-if="isEmpty" class="plan-empty">
      {{ t('plan.empty') }}
    </div>
    <div
      v-if="bandActive"
      class="plan-band"
      :style="{
        left: `${bandBox.left}px`,
        top: `${bandBox.top}px`,
        width: `${bandBox.width}px`,
        height: `${bandBox.height}px`,
      }"
    />
  </div>
</template>

<style scoped>
.plan-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--color-bg);
}
.plan-views {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
  display: flex;
  gap: 2px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  padding: 2px;
}
.plan-view-btn {
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  font-family: inherit;
  font-size: 11px;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: all var(--transition-fast);
}
.plan-view-btn:hover {
  color: var(--color-text);
}
.plan-view-btn.active {
  background: var(--color-primary-light);
  color: var(--color-primary-text);
  font-weight: 600;
}
.plan-fit {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 2;
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-muted);
  border-radius: var(--radius-sm);
  width: 26px;
  height: 26px;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}
.plan-fit:hover {
  color: var(--color-primary-text);
}
.plan-band {
  position: absolute;
  z-index: 3;
  pointer-events: none;
  border: 1px solid var(--color-primary);
  background: rgba(59, 130, 246, 0.12);
}
.plan-empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 16px;
  color: var(--color-text-muted);
  font-size: 12px;
  pointer-events: none;
}
</style>
