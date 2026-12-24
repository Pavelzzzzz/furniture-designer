<script setup lang="ts">
import type { FloorStyle, LightingMode, RoomLightKind, RoomOpening, WallSide } from '@/engine/room/room'
import { computed } from 'vue'
import {
  DECOR_CATALOG,
  decorModel,
} from '@/engine/decor/catalog'
import {
  FLOOR_STYLE_LABELS,
  LIGHT_KIND_LABELS,
  lightingRig,
  WALL_LABELS,
  WALL_SIDES,
  wallLength,
} from '@/engine/room/room'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'

const projectStore = useProjectStore()
const uiStore = useUIStore()

const room = computed(() => projectStore.project.room)
const decor = computed(() => projectStore.project.decor)

const WALL_PRESETS = [
  { name: 'Светлая', color: '#F1EDE4' },
  { name: 'Белая', color: '#FAFAFA' },
  { name: 'Серая', color: '#D5D8DC' },
  { name: 'Оливковая', color: '#B8C2A8' },
  { name: 'Терракот', color: '#D9A38B' },
]
const FLOOR_PRESETS = [
  { name: 'Дуб', color: '#B08968' },
  { name: 'Орех', color: '#7A5C43' },
  { name: 'Светлый', color: '#D8C3A5' },
  { name: 'Серый', color: '#9CA3AF' },
]

const wallSizes = computed(() => ({
  back: wallLength(room.value, 'back'),
  front: wallLength(room.value, 'front'),
  left: wallLength(room.value, 'left'),
  right: wallLength(room.value, 'right'),
}))

function updateNumber(field: 'width' | 'depth' | 'height', value: number) {
  if (!Number.isFinite(value))
    return
  projectStore.updateRoom({ [field]: value })
}

function updateOpening(kind: 'windows' | 'doors', id: string, patch: Partial<RoomOpening>) {
  const list = room.value[kind].map(o => (o.id === id ? { ...o, ...patch } : o))
  projectStore.updateRoom({ [kind]: list })
}

function addOpening(kind: 'windows' | 'doors') {
  const isDoor = kind === 'doors'
  const wall: WallSide = 'back'
  const length = wallSizes.value[wall]
  const width = isDoor ? 900 : 1200
  const item: RoomOpening = {
    id: crypto.randomUUID(),
    wall,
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
    uiStore.addToast('success', `Добавлен декор: ${decorModel(kind)?.name ?? kind}`)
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
        Комната
      </div>
      <label class="check-row">
        <input
          type="checkbox"
          :checked="room.enabled"
          data-testid="room-enabled"
          @change="projectStore.updateRoom({ enabled: ($event.target as HTMLInputElement).checked })"
        >
        Показывать помещение в 3D
      </label>
      <div class="grid-3">
        <div class="form-group">
          <label class="form-label">Ширина</label>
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
          <label class="form-label">Глубина</label>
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
          <label class="form-label">Высота</label>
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
          Подогнать под мебель
        </button>
        <label class="check-row">
          <input
            type="checkbox"
            :checked="room.showCeiling"
            data-testid="room-ceiling"
            @change="projectStore.updateRoom({ showCeiling: ($event.target as HTMLInputElement).checked })"
          >
          Потолок
        </label>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        Отделка
      </div>
      <div class="form-group">
        <label class="form-label">Стены</label>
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
        <label class="form-label">Пол</label>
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
          <option v-for="(label, style) in FLOOR_STYLE_LABELS" :key="style" :value="style">
            {{ label }}
          </option>
        </select>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        Освещение
      </div>
      <div class="form-group">
        <label class="form-label">Сценарий</label>
        <select
          class="form-input"
          :value="room.lighting"
          data-testid="room-lighting"
          @change="projectStore.updateRoom({ lighting: ($event.target as HTMLSelectElement).value as LightingMode })"
        >
          <option value="day">
            Дневной свет
          </option>
          <option value="evening">
            Вечерний свет (включены светильники)
          </option>
        </select>
        <div class="hint">
          Яркость светильников ×{{ lightingRig(room.lighting).roomLightScale.toFixed(2) }}
        </div>
      </div>

      <div class="list">
        <div v-for="(light, i) in room.lights" :key="light.id" class="list-card">
          <div class="list-head">
            <span>Светильник {{ i + 1 }}</span>
            <button class="btn btn-ghost btn-sm" title="Удалить" @click="removeLight(light.id)">
              ✕
            </button>
          </div>
          <select
            class="form-input"
            :value="light.kind"
            @change="updateLight(light.id, { kind: ($event.target as HTMLSelectElement).value as RoomLightKind, y: ($event.target as HTMLSelectElement).value === 'led' ? 1400 : room.height })"
          >
            <option v-for="(label, kind) in LIGHT_KIND_LABELS" :key="kind" :value="kind">
              {{ label }}
            </option>
          </select>
          <div class="grid-3">
            <input
              class="form-input"
              type="number"
              title="X, мм"
              :value="light.x"
              @change="updateLight(light.id, { x: +($event.target as HTMLInputElement).value })"
            >
            <input
              class="form-input"
              type="number"
              title="Y, мм"
              :value="light.y"
              @change="updateLight(light.id, { y: +($event.target as HTMLInputElement).value })"
            >
            <input
              class="form-input"
              type="number"
              title="Z, мм"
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
            title="Яркость"
            @input="updateLight(light.id, { intensity: +($event.target as HTMLInputElement).value })"
          >
        </div>
      </div>
      <div class="row-actions">
        <button class="btn btn-secondary btn-sm" data-testid="room-add-ceiling" @click="addLight('ceiling')">
          + Потолочный
        </button>
        <button class="btn btn-secondary btn-sm" data-testid="room-add-spot" @click="addLight('spot')">
          + Точечный
        </button>
        <button class="btn btn-secondary btn-sm" data-testid="room-add-led" @click="addLight('led')">
          + LED
        </button>
      </div>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        Окна и двери
      </div>
      <div v-for="(win, i) in room.windows" :key="win.id" class="list-card">
        <div class="list-head">
          <span>Окно {{ i + 1 }}</span>
          <button class="btn btn-ghost btn-sm" title="Удалить" @click="removeOpening('windows', win.id)">
            ✕
          </button>
        </div>
        <select
          class="form-input"
          :value="win.wall"
          data-testid="window-wall"
          @change="updateOpening('windows', win.id, { wall: ($event.target as HTMLSelectElement).value as WallSide })"
        >
          <option v-for="w in WALL_SIDES" :key="w" :value="w">
            {{ WALL_LABELS[w] }}
          </option>
        </select>
        <div class="grid-2">
          <label class="mini">Смещение
            <input class="form-input" type="number" :value="win.offset" @change="updateOpening('windows', win.id, { offset: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">Ширина
            <input class="form-input" type="number" :value="win.width" @change="updateOpening('windows', win.id, { width: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">Высота
            <input class="form-input" type="number" :value="win.height" @change="updateOpening('windows', win.id, { height: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">Подоконник
            <input class="form-input" type="number" :value="win.sill" @change="updateOpening('windows', win.id, { sill: +($event.target as HTMLInputElement).value })">
          </label>
        </div>
      </div>
      <button class="btn btn-secondary btn-sm" data-testid="room-add-window" @click="addOpening('windows')">
        + Окно
      </button>

      <div v-for="(door, i) in room.doors" :key="door.id" class="list-card">
        <div class="list-head">
          <span>Дверь {{ i + 1 }}</span>
          <button class="btn btn-ghost btn-sm" title="Удалить" @click="removeOpening('doors', door.id)">
            ✕
          </button>
        </div>
        <select
          class="form-input"
          :value="door.wall"
          @change="updateOpening('doors', door.id, { wall: ($event.target as HTMLSelectElement).value as WallSide })"
        >
          <option v-for="w in WALL_SIDES" :key="w" :value="w">
            {{ WALL_LABELS[w] }}
          </option>
        </select>
        <div class="grid-2">
          <label class="mini">Смещение
            <input class="form-input" type="number" :value="door.offset" @change="updateOpening('doors', door.id, { offset: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">Ширина
            <input class="form-input" type="number" :value="door.width" @change="updateOpening('doors', door.id, { width: +($event.target as HTMLInputElement).value })">
          </label>
          <label class="mini">Высота
            <input class="form-input" type="number" :value="door.height" @change="updateOpening('doors', door.id, { height: +($event.target as HTMLInputElement).value })">
          </label>
        </div>
      </div>
      <button class="btn btn-secondary btn-sm" data-testid="room-add-door" @click="addOpening('doors')">
        + Дверь
      </button>
    </div>

    <div class="toolbar-section">
      <div class="toolbar-title">
        Декор
      </div>
      <div class="palette-grid">
        <button
          v-for="d in DECOR_CATALOG"
          :key="d.kind"
          class="decor-btn"
          :data-testid="`decor-add-${d.kind}`"
          :title="d.name"
          @click="addDecor(d.kind)"
        >
          <span>{{ d.icon }}</span>
          <span>{{ d.name }}</span>
        </button>
      </div>
      <div v-for="d in decor" :key="d.id" class="list-card">
        <div class="list-head">
          <span>{{ decorModel(d.kind)?.icon }} {{ decorModel(d.kind)?.name }}</span>
          <button class="btn btn-ghost btn-sm" title="Удалить" @click="projectStore.removeDecor(d.id)">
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
</style>
