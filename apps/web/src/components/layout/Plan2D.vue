<script setup lang="ts">
import type { FabricObject, TPointerEventInfo } from 'fabric'
import type { PlanViewMode } from '@/engine/plan/projection'
import { Canvas, Point, Rect, Text } from 'fabric'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  projectModule,
  unprojectPosition,
  viewBounds,
} from '@/engine/plan/projection'
import { magnetSnap, toSnapBox } from '@/engine/snap'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()

const wrapRef = ref<HTMLDivElement>()
const canvasEl = ref<HTMLCanvasElement>()
const isEmpty = ref(true)
const viewMode = ref<PlanViewMode>('plan')

const VIEWS: Array<{ id: PlanViewMode, label: string }> = [
  { id: 'plan', label: 'План' },
  { id: 'facade', label: 'Фасад' },
  { id: 'section', label: 'Разрез' },
]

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
  const selectedId = projectStore.currentModuleId
  for (const [id, rect] of rects) {
    rect.set({ strokeWidth: (id === selectedId ? 2 : 1) / zoom })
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
    const selected = projectStore.currentModuleId === m.id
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
  const id = moduleIdOf(opt.selected?.[0])
  if (id)
    projectStore.setCurrentModule(id)
}

function onSelectionCleared() {
  if (projectStore.currentModuleId !== null)
    projectStore.setCurrentModule(null)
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

watch(
  () => projectStore.currentModuleId,
  () => {
    if (!canvas)
      return
    const id = projectStore.currentModuleId
    const rect = id ? rects.get(id) : undefined
    if (rect)
      canvas.setActiveObject(rect)
    else if (canvas.getActiveObject())
      canvas.discardActiveObject()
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
        :title="`Вид: ${v.label}`"
        @click="setView(v.id)"
      >
        {{ v.label }}
      </button>
    </div>
    <button class="plan-fit" title="Вписать в экран" @click="fitToModules">
      ⤢
    </button>
    <div v-if="isEmpty" class="plan-empty">
      Модулей нет — добавьте их на вкладке «Модули»
    </div>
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
