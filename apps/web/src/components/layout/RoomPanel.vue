<script setup lang="ts">
import type { FloorStyle, LightingMode, OutlinePreset, PlanPoint, RoomLightKind, RoomOpening, WallSide } from '@/engine/room/room'
import { computed, ref } from 'vue'
import {
  DECOR_CATALOG,
  decorModel,
} from '@/engine/decor/catalog'
import {
  edgeLength,
  lightingRig,
  makeOutlinePreset,
  OUTLINE_PRESETS,
  outlineBounds,
  outlineSize,
  parseOutlineImport,
  remapOpeningToOutline,
  sanitizeOutline,
  scaleOutline,
  WALL_SIDES,
  wallLength,
} from '@/engine/room/room'
import { t } from '@/i18n'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

const room = computed(() => projectStore.project.room)
const decor = computed(() => projectStore.project.decor)

const FLOOR_STYLES: FloorStyle[] = ['parquet', 'tile', 'concrete']
const LIGHT_KINDS: RoomLightKind[] = ['ceiling', 'spot', 'led']

const WALL_PRESETS = computed(() => [
  { name: t('room.wallPresets.light'), color: '#F1EDE4' },
  { name: t('room.wallPresets.white'), color: '#FAFAFA' },
  { name: t('room.wallPresets.gray'), color: '#D5D8DC' },
  { name: t('room.wallPresets.olive'), color: '#B8C2A8' },
  { name: t('room.wallPresets.terracotta'), color: '#D9A38B' },
])
const FLOOR_PRESETS = computed(() => [
  { name: t('room.floorPresets.oak'), color: '#B08968' },
  { name: t('room.floorPresets.walnut'), color: '#7A5C43' },
  { name: t('room.floorPresets.light'), color: '#D8C3A5' },
  { name: t('room.floorPresets.gray'), color: '#9CA3AF' },
])

function wallLabel(wall: WallSide): string {
  return t(`room.wallsMap.${wall}`)
}

function decorLabel(kind: string): string {
  const model = decorModel(kind)
  return model ? t(`room.decorNames.${model.kind}`) : kind
}

const wallSizes = computed(() => ({
  back: wallLength(room.value, 'back'),
  front: wallLength(room.value, 'front'),
  left: wallLength(room.value, 'left'),
  right: wallLength(room.value, 'right'),
}))

const outline = computed(() => room.value.outline)
const hasOutline = computed(() => (outline.value?.length ?? 0) >= 3)
const outlineDims = computed(() => outlineSize(outline.value))
const edgeOptions = computed(() => outline.value
  ? outline.value.map((_, i) => ({ index: i, length: Math.round(edgeLength(outline.value, i)) }))
  : [])

const importText = ref('')
const importError = ref('')

const outlinePreview = computed(() => {
  const pts = outline.value
  if (!pts || pts.length < 3)
    return { points: '', viewBox: '0 0 120 90' }
  const b = outlineBounds(pts)!
  const w = Math.max(1, b.maxX - b.minX)
  const d = Math.max(1, b.maxZ - b.minZ)
  const scale = Math.min(104 / w, 74 / d)
  const ox = 60 - ((b.minX + b.maxX) / 2) * scale
  const oy = 45 - ((b.minZ + b.maxZ) / 2) * scale
  return {
    points: pts.map(p => `${(p.x * scale + ox).toFixed(1)},${(p.z * scale + oy).toFixed(1)}`).join(' '),
    viewBox: '0 0 120 90',
  }
})

function applyOutlinePoints(points: PlanPoint[]): boolean {
  const clean = sanitizeOutline(points)
  if (!clean) {
    importError.value = t('room.importError')
    return false
  }
  importError.value = ''
  const size = outlineSize(clean)
  const previous = outline.value
  const remap = (list: RoomOpening[]) =>
    list.map(o => remapOpeningToOutline(o, previous, clean))
  projectStore.updateRoom({
    outline: clean,
    ...(size ? { width: size.width, depth: size.depth } : {}),
    windows: remap(room.value.windows),
    doors: remap(room.value.doors),
  })
  return true
}

function applyPreset(preset: OutlinePreset) {
  const points = makeOutlinePreset(preset, room.value.width, room.value.depth)
  if (preset === 'rectangle') {
    projectStore.updateRoom({ outline: null })
    return
  }
  applyOutlinePoints(points)
}

function updateNumber(field: 'width' | 'depth' | 'height', value: number) {
  if (!Number.isFinite(value))
    return
  if (hasOutline.value && outline.value && (field === 'width' || field === 'depth')) {
    const next = scaleOutline(
      outline.value,
      field === 'width' ? value : room.value.width,
      field === 'depth' ? value : room.value.depth,
    )
    applyOutlinePoints(next)
    return
  }
  projectStore.updateRoom({ [field]: value })
}

function updateVertex(index: number, axis: 'x' | 'z', value: number) {
  if (!outline.value || !Number.isFinite(value))
    return
  const next = outline.value.map((p, i) => (i === index ? { ...p, [axis]: Math.round(value) } : p))
  applyOutlinePoints(next)
}

function addVertex() {
  if (!outline.value)
    return
  const n = outline.value.length
  const a = outline.value[n - 1]!
  const b = outline.value[0]!
  applyOutlinePoints([...outline.value, {
    x: Math.round((a.x + b.x) / 2),
    z: Math.round((a.z + b.z) / 2),
  }])
}

function removeVertex(index: number) {
  if (!outline.value || outline.value.length <= 3)
    return
  applyOutlinePoints(outline.value.filter((_, i) => i !== index))
}

function applyImport() {
  const parsed = parseOutlineImport(importText.value)
  if (!parsed) {
    importError.value = t('room.importError')
    uiStore.addToast('error', importError.value)
    return
  }
  applyOutlinePoints(parsed)
  uiStore.addToast('success', t('room.importSuccess', { n: parsed.length }))
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file)
    return
  importText.value = await file.text()
  applyImport()
  input.value = ''
}

function updateOpening(kind: 'windows' | 'doors', id: string, patch: Partial<RoomOpening>) {
  const list = room.value[kind].map(o => (o.id === id ? { ...o, ...patch } : o))
  projectStore.updateRoom({ [kind]: list })
}

function addOpening(kind: 'windows' | 'doors') {
  const isDoor = kind === 'doors'
  const wall: WallSide = 'back'
  const length = hasOutline.value && outline.value
    ? edgeLength(outline.value, 0)
    : wallSizes.value[wall]
  const width = isDoor ? 900 : 1200
  const item: RoomOpening = {
    id: crypto.randomUUID(),
    wall,
    ...(hasOutline.value ? { edge: 0 } : {}),
    offset: Math.max(0, Math.round((length - width) / 2)),
    width,
    height: isDoor ? 2050 : 1500,
    sill: isDoor ? 0 : 850,
  }
  projectStore.updateRoom({ [kind]: [...room.value[kind], item] })
}

function removeOpening(kind: 'windows' | 'doors', id: string) {
  projectStore.updateRoom({
    [kind]: room.value[kind].filter(o => o.id !== id),
  })
}

function addLight(kind: RoomLightKind) {
  const y = kind === 'led' ? 1400 : room.value.height
  projectStore.updateRoom({
    lights: [
      ...room.value.lights,
      {
        id: crypto.randomUUID(),
        kind,
        x: 0,
        y,
        z: 0,
        intensity: 1,
      },
    ],
  })
}

function updateLight(id: string, patch: Partial<{ kind: RoomLightKind, x: number, y: number, z: number, intensity: number }>) {
  projectStore.updateRoom({
    lights: room.value.lights.map(l => (l.id === id ? { ...l, ...patch } : l)),
  })
}

function removeLight(id: string) {
  projectStore.updateRoom({
    lights: room.value.lights.filter(l => l.id !== id),
  })
}

function addDecor(kind: string) {
  // Новый декор появляется рядом с центром комнаты; координаты правятся ниже.
  const id = projectStore.addDecor(kind, { x: 0, y: 0, z: 0 })
  if (id)
    uiStore.addToast('success', t('room.addedDecor', { name: decorLabel(kind) }))
}

function updateDecorCoord(id: string, axis: 'x' | 'y' | 'z' | 'rotationY', value: number) {
  if (!Number.isFinite(value))
    return
  projectStore.updateDecor(id, { [axis]: value })
}
</script>

<template>
  <div class="room-panel">
    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('room.title') }}
      </div>
      <label class="check-row">
        <input
          type="checkbox"
          :checked="room.enabled"
          data-testid="room-enabled"
          @change="projectStore.updateRoom({ enabled: ($event.target as HTMLInputElement).checked })"
        >
        {{ t('room.show') }}
      </label>
      <div class="grid-3">
        <div class="form-group">
          <label class="form-label">{{ t('room.width') }}</label>
          <input
            class="form-input"
            type="number"
            min="1500"
            step="100"
            :value="room.width"
            data-testid="room-width"
            @change="updateNumber('width', +($event.target as HTMLInputElement).value)"
          >
        </div>
        <div class="form-group">
          <label class="form-label">{{ t('room.depth') }}</label>
          <input
            class="form-input"
            type="number"
            min="1500"
            step="100"
            :value="room.depth"
            data-testid="room-depth"
            @change="updateNumber('depth', +($event.target as HTMLInputElement).value)"
          >
        </div>
        <div class="form-group">
          <label class="form-label">{{ t('room.height') }}</label>
          <input
            class="form-input"
            type="number"
            min="2200"
            step="100"
            :value="room.height"
            data-testid="room-height"
            @change="updateNumber('height', +($event.target as HTMLInputElement).value)"
          >
        </div>
      </div>
      <div class="row-actions">
        <button
          class="btn btn-secondary btn-sm"
          data-testid="room-fit"
          @click="projectStore.fitRoom()"
        >
          {{ t('room.fit') }}
        </button>
        <label class="check-row">
          <input
            type="checkbox"
            :checked="room.showCeiling"
            data-testid="room-ceiling"
            @change="projectStore.updateRoom({ showCeiling: ($event.target as HTMLInputElement).checked })"
          >
          {{ t('room.ceiling') }}
        </label>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('room.floorPlan') }}
      </div>
      <div class="row-actions">
        <button
          v-for="preset in OUTLINE_PRESETS"
          :key="preset"
          class="btn btn-secondary btn-sm"
          :data-testid="`room-outline-${preset}`"
          @click="applyPreset(preset)"
        >
          {{ t(`room.presets.${preset}`) }}
        </button>
        <button
          class="btn btn-ghost btn-sm"
          data-testid="room-outline-reset"
          @click="applyPreset('rectangle')"
        >
          {{ t('room.resetOutline') }}
        </button>
      </div>
      <div v-if="hasOutline && outlineDims" class="outline-box">
        <svg class="outline-preview" :viewBox="outlinePreview.viewBox" role="img">
          <polygon :points="outlinePreview.points" fill="#e0f2fe" stroke="#0f172a" stroke-width="1.5" />
        </svg>
        <div class="hint">
          {{ t('room.outlineSize', { w: Math.round(outlineDims.width), d: Math.round(outlineDims.depth), n: outline!.length }) }}
        </div>
        <div v-for="(p, i) in outline" :key="i" class="vertex-row">
          <span class="vertex-label">{{ t('room.vertex', { n: i + 1 }) }}</span>
          <input
            class="form-input"
            type="number"
            step="50"
            :value="p.x"
            :data-testid="`room-outline-x-${i}`"
            @change="updateVertex(i, 'x', +($event.target as HTMLInputElement).value)"
          >
          <input
            class="form-input"
            type="number"
            step="50"
            :value="p.z"
            :data-testid="`room-outline-z-${i}`"
            @change="updateVertex(i, 'z', +($event.target as HTMLInputElement).value)"
          >
          <button
            class="btn btn-ghost btn-sm"
            :title="t('room.removeVertex')"
            :data-testid="`room-outline-remove-${i}`"
            :disabled="outline!.length <= 3"
            @click="removeVertex(i)"
          >
            ✕
          </button>
        </div>
        <div class="row-actions">
          <button
            class="btn btn-secondary btn-sm"
            data-testid="room-outline-add-vertex"
            :disabled="outline!.length >= 48"
            @click="addVertex()"
          >
            {{ t('room.addVertex') }}
          </button>
        </div>
      </div>
      <div class="import-box">
        <label class="form-label">{{ t('room.importPlan') }}</label>
        <div class="hint">
          {{ t('room.floorPlanHint') }}
        </div>
        <textarea
          v-model="importText"
          class="form-input import-textarea"
          rows="3"
          :placeholder="t('room.importPaste')"
          data-testid="room-outline-import"
        />
        <div class="row-actions">
          <button class="btn btn-secondary btn-sm" data-testid="room-outline-import-apply" @click="applyImport()">
            {{ t('room.importApply') }}
          </button>
          <label class="btn btn-ghost btn-sm file-btn">
            {{ t('room.importFile') }}
            <input type="file" accept=".csv,.json,.txt,text/csv,application/json" data-testid="room-outline-file" @change="onImportFile">
          </label>
        </div>
        <div v-if="importError" class="import-error">
          {{ importError }}
        </div>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('room.finish') }}
      </div>
      <div class="form-group">
        <label class="form-label">{{ t('room.walls') }}</label>
        <div class="swatches">
          <button
            v-for="p in WALL_PRESETS"
            :key="p.color"
            class="swatch"
            :class="{ active: room.wallColor.toLowerCase() === p.color.toLowerCase() }"
            :style="{ background: p.color }"
            :title="p.name"
            @click="projectStore.updateRoom({ wallColor: p.color })"
          />
          <input
            type="color"
            class="color-input"
            :value="room.wallColor"
            data-testid="room-wall-color"
            @input="projectStore.updateRoom({ wallColor: ($event.target as HTMLInputElement).value })"
          >
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">{{ t('room.floor') }}</label>
        <div class="swatches">
          <button
            v-for="p in FLOOR_PRESETS"
            :key="p.color"
            class="swatch"
            :class="{ active: room.floorColor.toLowerCase() === p.color.toLowerCase() }"
            :style="{ background: p.color }"
            :title="p.name"
            @click="projectStore.updateRoom({ floorColor: p.color })"
          />
          <input
            type="color"
            class="color-input"
            :value="room.floorColor"
            data-testid="room-floor-color"
            @input="projectStore.updateRoom({ floorColor: ($event.target as HTMLInputElement).value })"
          >
        </div>
        <select
          class="form-input"
          :value="room.floorStyle"
          data-testid="room-floor-style"
          @change="projectStore.updateRoom({ floorStyle: ($event.target as HTMLSelectElement).value as FloorStyle })"
        >
          <option v-for="style in FLOOR_STYLES" :key="style" :value="style">
            {{ t(`room.floorStyles.${style}`) }}
          </option>
        </select>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('room.lighting') }}
      </div>
      <div class="form-group">
        <label class="form-label">{{ t('room.scenario') }}</label>
        <select
          class="form-input"
          :value="room.lighting"
          data-testid="room-lighting"
          @change="projectStore.updateRoom({ lighting: ($event.target as HTMLSelectElement).value as LightingMode })"
        >
          <option value="day">
            {{ t('room.day') }}
          </option>
          <option value="evening">
            {{ t('room.evening') }}
          </option>
        </select>
        <div class="hint">
          {{ t('room.brightness', { value: lightingRig(room.lighting).roomLightScale.toFixed(2) }) }}
        </div>
      </div>

      <div class="list">
        <div v-for="(light, i) in room.lights" :key="light.id" class="list-card">
          <div class="list-head">
            <span>{{ t('room.lightN', { n: i + 1 }) }}</span>
            <button class="btn btn-ghost btn-sm" :title="t('room.remove')" @click="removeLight(light.id)">
              ✕
            </button>
          </div>
          <select
            class="form-input"
            :value="light.kind"
            @change="updateLight(light.id, { kind: ($event.target as HTMLSelectElement).value as RoomLightKind, y: ($event.target as HTMLSelectElement).value === 'led' ? 1400 : room.height })"
          >
            <option v-for="kind in LIGHT_KINDS" :key="kind" :value="kind">
              {{ t(`room.lightKinds.${kind}`) }}
            </option>
          </select>
          <div class="grid-3">
            <input
              class="form-input"
              type="number"
              :title="t('room.x')"
              :value="light.x"
              @change="updateLight(light.id, { x: +($event.target as HTMLInputElement).value })"
            >
            <input
              class="form-input"
              type="number"
              :title="t('room.y')"
              :value="light.y"
              @change="updateLight(light.id, { y: +($event.target as HTMLInputElement).value })"
            >
            <input
              class="form-input"
              type="number"
              :title="t('room.z')"
              :value="light.z"
              @change="updateLight(light.id, { z: +($event.target as HTMLInputElement).value })"
            >
          </div>
          <input
            class="form-input"
            type="range"
            min="0.2"
            max="3"
            step="0.1"
            :value="light.intensity"
            :title="t('room.intensity')"
            @input="updateLight(light.id, { intensity: +($event.target as HTMLInputElement).value })"
          >
        </div>
      </div>
      <div class="row-actions">
        <button class="btn btn-secondary btn-sm" data-testid="room-add-ceiling" @click="addLight('ceiling')">
          {{ t('room.addCeiling') }}
        </button>
        <button class="btn btn-secondary btn-sm" data-testid="room-add-spot" @click="addLight('spot')">
          {{ t('room.addSpot') }}
        </button>
        <button class="btn btn-secondary btn-sm" data-testid="room-add-led" @click="addLight('led')">
          {{ t('room.addLed') }}
        </button>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('room.openings') }}
      </div>
      <div v-for="(win, i) in room.windows" :key="win.id" class="list-card">
        <div class="list-head">
          <span>{{ t('room.windowN', { n: i + 1 }) }}</span>
          <button class="btn btn-ghost btn-sm" :title="t('room.remove')" @click="removeOpening('windows', win.id)">
            ✕
          </button>
        </div>
        <select
          v-if="hasOutline"
          class="form-input"
          :value="win.edge ?? 0"
          data-testid="window-edge"
          @change="updateOpening('windows', win.id, { edge: +($event.target as HTMLSelectElement).value })"
        >
          <option v-for="e in edgeOptions" :key="e.index" :value="e.index">
            {{ t('room.edgeN', { n: e.index + 1 }) }} — {{ e.length }} мм
          </option>
        </select>
        <select
          v-else
          class="form-input"
          :value="win.wall"
          data-testid="window-wall"
          @change="updateOpening('windows', win.id, { wall: ($event.target as HTMLSelectElement).value as WallSide })"
        >
          <option v-for="w in WALL_SIDES" :key="w" :value="w">
            {{ wallLabel(w) }}
          </option>
        </select>
        <div class="grid-2">
          <label class="mini">{{ t('room.offset') }}
            <input class="form-input" type="number" :value="win.offset" @change="updateOpening('windows', win.id, { offset: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">{{ t('room.widthShort') }}
            <input class="form-input" type="number" :value="win.width" @change="updateOpening('windows', win.id, { width: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">{{ t('room.heightShort') }}
            <input class="form-input" type="number" :value="win.height" @change="updateOpening('windows', win.id, { height: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">{{ t('room.sill') }}
            <input class="form-input" type="number" :value="win.sill" @change="updateOpening('windows', win.id, { sill: +($event.target as HTMLInputElement).value })">
          </label>
        </div>
      </div>
      <button class="btn btn-secondary btn-sm" data-testid="room-add-window" @click="addOpening('windows')">
        {{ t('room.addWindow') }}
      </button>

      <div v-for="(door, i) in room.doors" :key="door.id" class="list-card">
        <div class="list-head">
          <span>{{ t('room.doorN', { n: i + 1 }) }}</span>
          <button class="btn btn-ghost btn-sm" :title="t('room.remove')" @click="removeOpening('doors', door.id)">
            ✕
          </button>
        </div>
        <select
          v-if="hasOutline"
          class="form-input"
          :value="door.edge ?? 0"
          data-testid="door-edge"
          @change="updateOpening('doors', door.id, { edge: +($event.target as HTMLSelectElement).value })"
        >
          <option v-for="e in edgeOptions" :key="e.index" :value="e.index">
            {{ t('room.edgeN', { n: e.index + 1 }) }} — {{ e.length }} мм
          </option>
        </select>
        <select
          v-else
          class="form-input"
          :value="door.wall"
          @change="updateOpening('doors', door.id, { wall: ($event.target as HTMLSelectElement).value as WallSide })"
        >
          <option v-for="w in WALL_SIDES" :key="w" :value="w">
            {{ wallLabel(w) }}
          </option>
        </select>
        <div class="grid-2">
          <label class="mini">{{ t('room.offset') }}
            <input class="form-input" type="number" :value="door.offset" @change="updateOpening('doors', door.id, { offset: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">{{ t('room.widthShort') }}
            <input class="form-input" type="number" :value="door.width" @change="updateOpening('doors', door.id, { width: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">{{ t('room.heightShort') }}
            <input class="form-input" type="number" :value="door.height" @change="updateOpening('doors', door.id, { height: +($event.target as HTMLInputElement).value })">
          </label>
        </div>
      </div>
      <button class="btn btn-secondary btn-sm" data-testid="room-add-door" @click="addOpening('doors')">
        {{ t('room.addDoor') }}
      </button>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        {{ t('room.decor') }}
      </div>
      <div class="palette-grid">
        <button
          v-for="d in DECOR_CATALOG"
          :key="d.kind"
          class="decor-btn"
          :data-testid="`decor-add-${d.kind}`"
          :title="decorLabel(d.kind)"
          @click="addDecor(d.kind)"
        >
          <span>{{ d.icon }}</span>
          <span>{{ decorLabel(d.kind) }}</span>
        </button>
      </div>
      <div v-for="d in decor" :key="d.id" class="list-card">
        <div class="list-head">
          <span>{{ decorModel(d.kind)?.icon }} {{ decorLabel(d.kind) }}</span>
          <button class="btn btn-ghost btn-sm" :title="t('room.remove')" @click="projectStore.removeDecor(d.id)">
            ✕
          </button>
        </div>
        <div class="grid-4">
          <label class="mini">X
            <input class="form-input" type="number" :value="d.x" @change="updateDecorCoord(d.id, 'x', +($event.target as HTMLInputElement).value)">
          </label>
          <label class="mini">Y
            <input class="form-input" type="number" :value="d.y" @change="updateDecorCoord(d.id, 'y', +($event.target as HTMLInputElement).value)">
          </label>
          <label class="mini">Z
            <input class="form-input" type="number" :value="d.z" @change="updateDecorCoord(d.id, 'z', +($event.target as HTMLInputElement).value)">
          </label>
          <label class="mini">°Y
            <input class="form-input" type="number" :value="d.rotationY" @change="updateDecorCoord(d.id, 'rotationY', +($event.target as HTMLInputElement).value)">
          </label>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.room-panel { padding-bottom: 24px; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.grid-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
.grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.check-row { display: flex; align-items: center; gap: 6px; font-size: 12px; margin: 4px 0; }
.row-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; align-items: center; }
.swatches { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; align-items: center; }
.swatch { width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--color-border); cursor: pointer; padding: 0; }
.swatch.active { border-color: var(--color-primary); }
.color-input { width: 28px; height: 24px; padding: 0; border: 1px solid var(--color-border); border-radius: 4px; background: transparent; }
.hint { font-size: 11px; color: var(--color-text-muted); margin-top: 4px; }
.list { display: flex; flex-direction: column; gap: 6px; }
.list-card { border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: 6px; margin-bottom: 6px; display: flex; flex-direction: column; gap: 4px; }
.list-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; font-weight: 600; }
.mini { display: flex; flex-direction: column; font-size: 10px; color: var(--color-text-muted); gap: 2px; }
.palette-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 8px; }
.decor-btn { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 4px; font-size: 10px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-bg); color: var(--color-text); cursor: pointer; font-family: inherit; }
.decor-btn:hover { border-color: var(--color-primary); background: var(--color-primary-light); }
.outline-box { border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: 6px; margin-top: 6px; display: flex; flex-direction: column; gap: 4px; }
.outline-preview { width: 100%; height: 90px; background: var(--color-bg); border-radius: 4px; }
.vertex-row { display: grid; grid-template-columns: 62px 1fr 1fr 24px; gap: 4px; align-items: center; }
.vertex-label { font-size: 10px; color: var(--color-text-muted); }
.import-box { margin-top: 8px; display: flex; flex-direction: column; gap: 4px; }
.import-textarea { font-family: monospace; font-size: 11px; resize: vertical; }
.import-error { font-size: 11px; color: #dc2626; }
.file-btn { position: relative; overflow: hidden; cursor: pointer; }
.file-btn input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
</style>
