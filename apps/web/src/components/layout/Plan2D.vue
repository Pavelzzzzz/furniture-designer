<script setup lang="ts">
import type { FabricObject, TPointerEventInfo } from 'fabric'
import { Canvas, Point, Rect, Text } from 'fabric'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()

const wrapRef = ref<HTMLDivElement>()
const canvasEl = ref<HTMLCanvasElement>()
const isEmpty = ref(true)

const GRID = 50
const GRID_FINE = 10
const MIN_ZOOM = 0.01
const MAX_ZOOM = 4

let canvas: Canvas | null = null
let resizeObserver: ResizeObserver | null = null

const rects = new Map<string, Rect>()
const labels = new Map<string, Text>()
const rectIds = new WeakMap<Rect, string>()

let panning = false
let panLast = { x: 0, y: 0 }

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
  for (const label of labels.values()) {
    label.set({ fontSize: 12 / zoom })
  }
}

function syncFromStore() {
  if (!canvas)
    return
  const modules = projectStore.modules
  isEmpty.value = modules.length === 0
  const seen = new Set<string>()
  for (const m of modules) {
    seen.add(m.id)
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
      left: m.position.x,
      top: m.position.z,
      width: m.dimensions.width,
      height: m.dimensions.depth,
      angle: -m.rotation.y,
      fill: selected ? 'rgba(59, 130, 246, 0.18)' : 'rgba(148, 163, 184, 0.12)',
      stroke: selected ? '#3b82f6' : '#94a3b8',
    })
    const label = labels.get(m.id)
    if (label) {
      label.set({
        text: m.name,
        left: m.position.x,
        top: m.position.z,
        angle: -m.rotation.y,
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
  if (modules.length === 0) {
    canvas.setViewportTransform([0.15, 0, 0, 0.15, cw / 2, ch / 2])
    updateStrokeWidths()
    canvas.requestRenderAll()
    return
  }
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const m of modules) {
    minX = Math.min(minX, m.position.x - m.dimensions.width / 2)
    maxX = Math.max(maxX, m.position.x + m.dimensions.width / 2)
    minZ = Math.min(minZ, m.position.z - m.dimensions.depth / 2)
    maxZ = Math.max(maxZ, m.position.z + m.dimensions.depth / 2)
  }
  const bw = Math.max(maxX - minX, 1)
  const bh = Math.max(maxZ - minZ, 1)
  const zoom = Math.min(Math.min(cw / bw, ch / bh) * 0.85, MAX_ZOOM)
  const z = Math.max(zoom, MIN_ZOOM)
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  canvas.setViewportTransform([z, 0, 0, z, cw / 2 - cx * z, ch / 2 - cz * z])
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
  rect.set({
    left: snap(rect.left ?? 0, fine),
    top: snap(rect.top ?? 0, fine),
  })
  projectStore.moveModule(id, {
    x: rect.left ?? 0,
    y: projectStore.modules.find(m => m.id === id)?.position.y ?? 0,
    z: rect.top ?? 0,
  })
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
})

defineExpose({ fitToModules })
</script>

<template>
  <div ref="wrapRef" class="plan-wrap">
    <canvas ref="canvasEl" />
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
  color: var(--color-primary);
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
