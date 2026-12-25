<script setup lang="ts">
import type { RenderPrefs } from '@/stores/renderPrefs'
import { computed, ref } from 'vue'
import Canvas3D from '@/components/layout/Canvas3D.vue'
import Sidebar from '@/components/layout/Sidebar.vue'
import Toolbar from '@/components/layout/Toolbar.vue'
import {
  buildPresentationDocument,
  exportPresentationPdf,
} from '@/engine/export/presentationPdf'
import { t } from '@/i18n'
import { usePricingStore } from '@/stores/pricing'
import { useProjectStore } from '@/stores/project'
import { useRenderPrefsStore } from '@/stores/renderPrefs'
import { useUIStore } from '@/stores/ui'

const uiStore = useUIStore()
const projectStore = useProjectStore()
const pricingStore = usePricingStore()
const renderPrefs = useRenderPrefsStore()
const canvasRef = ref<InstanceType<typeof Canvas3D> | null>(null)
const photoreal = ref(true)
const walkMode = ref(false)
const rulerActive = ref(false)
const showSettings = ref(false)
const busy = ref(false)

const prefs = computed(() => renderPrefs.prefs)

function toggleMode() {
  photoreal.value = !photoreal.value
}

function downloadUrl(url: string, filename: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
}

function downloadScreenshot() {
  const url = canvasRef.value?.screenshot()
  if (!url)
    return
  downloadUrl(url, 'kitchen-render.png')
}

function toggleWalk() {
  walkMode.value = !walkMode.value
  canvasRef.value?.setNavigation(walkMode.value ? 'walk' : 'orbit')
  if (walkMode.value) {
    rulerActive.value = false
    canvasRef.value?.setRulerActive(false)
  }
}

function walkMove(forward: number, strafe: number) {
  canvasRef.value?.setWalkMove(forward, strafe)
}

function stopWalkMove() {
  canvasRef.value?.setWalkMove(0, 0)
}

function toggleRuler() {
  rulerActive.value = !rulerActive.value
  canvasRef.value?.setRulerActive(rulerActive.value)
}

function downloadPanorama() {
  const url = canvasRef.value?.panorama()
  if (!url) {
    uiStore.addToast('error', t('editor.panoramaFailed'))
    return
  }
  downloadUrl(url, 'panorama-360.png')
  uiStore.addToast('success', t('editor.panoramaSaved'))
}

async function downloadVideo() {
  if (busy.value || !canvasRef.value)
    return
  busy.value = true
  uiStore.addToast('info', t('editor.videoRecording'))
  try {
    const url = await canvasRef.value.recordVideo(5)
    if (!url) {
      uiStore.addToast('error', t('editor.videoUnsupported'))
      return
    }
    downloadUrl(url, 'flythrough.webm')
    uiStore.addToast('success', t('editor.videoSaved'))
  } finally {
    busy.value = false
  }
}

async function exportPresentation() {
  if (busy.value)
    return
  busy.value = true
  try {
    const screenshot = canvasRef.value?.screenshot() ?? null
    const doc = buildPresentationDocument({
      project: projectStore.project,
      quote: pricingStore.quote,
      totals: pricingStore.totals,
      screenshots: screenshot ? [screenshot] : [],
    })
    await exportPresentationPdf(doc)
    uiStore.addToast('success', t('editor.presentationSaved'))
  } catch (e) {
    console.error('Presentation PDF failed:', e)
    uiStore.addToast('error', t('editor.presentationFailed'))
  } finally {
    busy.value = false
  }
}

const TONE_LABELS = computed<Record<RenderPrefs['toneMapping'], string>>(() => ({
  aces: t('editor.toneAces'),
  reinhard: t('editor.toneReinhard'),
  linear: t('editor.toneLinear'),
  none: t('editor.toneNone'),
}))

const RES_LABELS = computed<Record<RenderPrefs['resolution'], string>>(() => ({
  'auto': t('editor.resAuto'),
  '1x': t('editor.res1x'),
  '2x': t('editor.res2x'),
}))
</script>

<template>
  <div class="editor-layout">
    <div class="editor-top">
      <Toolbar v-if="uiStore.showToolbar" />
    </div>
    <div class="editor-body">
      <div class="editor-canvas">
        <Canvas3D ref="canvasRef" :mode="photoreal ? 'photoreal' : 'solid'" />
        <div class="render-controls">
          <button
            data-testid="render-mode-toggle"
            class="render-btn"
            :class="{ active: photoreal }"
            :title="photoreal ? t('editor.toSolid') : t('editor.toPhotoreal')"
            @click="toggleMode"
          >
            {{ photoreal ? t('editor.photoreal') : t('editor.scheme') }}
          </button>
          <button
            data-testid="render-screenshot"
            class="render-btn"
            :title="t('editor.snapshot')"
            @click="downloadScreenshot"
          >
            📷 PNG
          </button>
          <button
            data-testid="render-walk"
            class="render-btn"
            :class="{ active: walkMode }"
            :title="t('editor.walkTitle')"
            @click="toggleWalk"
          >
            {{ t('editor.walk') }}
          </button>
          <button
            data-testid="render-ruler"
            class="render-btn"
            :class="{ active: rulerActive }"
            :title="t('editor.rulerTitle')"
            @click="toggleRuler"
          >
            {{ t('editor.ruler') }}
          </button>
          <button
            data-testid="render-panorama"
            class="render-btn"
            :title="t('editor.panoramaTitle')"
            @click="downloadPanorama"
          >
            🌐 360°
          </button>
          <button
            data-testid="render-video"
            class="render-btn"
            :disabled="busy"
            :title="t('editor.videoTitle')"
            @click="downloadVideo"
          >
            {{ t('editor.video') }}
          </button>
          <button
            data-testid="render-presentation"
            class="render-btn"
            :disabled="busy"
            :title="t('editor.presentationTitle')"
            @click="exportPresentation"
          >
            {{ t('editor.presentation') }}
          </button>
          <button
            data-testid="render-settings-toggle"
            class="render-btn"
            :class="{ active: showSettings }"
            :title="t('editor.renderSettings')"
            @click="showSettings = !showSettings"
          >
            ⚙
          </button>
        </div>

        <div
          v-if="walkMode"
          class="walk-pad"
          data-testid="walk-pad"
        >
          <button
            class="walk-btn walk-up"
            :aria-label="t('editor.walkForward')"
            @pointerdown.prevent="walkMove(1, 0)"
            @pointerup="stopWalkMove"
            @pointerleave="stopWalkMove"
            @pointercancel="stopWalkMove"
          >
            ▲
          </button>
          <button
            class="walk-btn walk-left"
            :aria-label="t('editor.walkLeft')"
            @pointerdown.prevent="walkMove(0, -1)"
            @pointerup="stopWalkMove"
            @pointerleave="stopWalkMove"
            @pointercancel="stopWalkMove"
          >
            ◀
          </button>
          <button
            class="walk-btn walk-down"
            :aria-label="t('editor.walkBack')"
            @pointerdown.prevent="walkMove(-1, 0)"
            @pointerup="stopWalkMove"
            @pointerleave="stopWalkMove"
            @pointercancel="stopWalkMove"
          >
            ▼
          </button>
          <button
            class="walk-btn walk-right"
            :aria-label="t('editor.walkRight')"
            @pointerdown.prevent="walkMove(0, 1)"
            @pointerup="stopWalkMove"
            @pointerleave="stopWalkMove"
            @pointercancel="stopWalkMove"
          >
            ▶
          </button>
          <button
            class="walk-btn walk-boost"
            :aria-label="t('editor.walkBoost')"
            @pointerdown.prevent="walkMove(1.8, 0)"
            @pointerup="stopWalkMove"
            @pointerleave="stopWalkMove"
            @pointercancel="stopWalkMove"
          >
            ⚡
          </button>
        </div>

        <div
          v-if="showSettings"
          class="render-settings"
          data-testid="render-settings"
        >
          <div class="settings-title">
            {{ t('editor.renderPanel') }}
          </div>
          <label class="settings-row">
            <span>{{ t('editor.toneMapping') }}</span>
            <select
              class="settings-select"
              data-testid="render-tone-mapping"
              :value="prefs.toneMapping"
              @change="renderPrefs.setPref('toneMapping', ($event.target as HTMLSelectElement).value as RenderPrefs['toneMapping'])"
            >
              <option v-for="(label, value) in TONE_LABELS" :key="value" :value="value">
                {{ label }}
              </option>
            </select>
          </label>
          <label class="settings-row">
            <span>{{ t('editor.resolution') }}</span>
            <select
              class="settings-select"
              data-testid="render-resolution"
              :value="prefs.resolution"
              @change="renderPrefs.setPref('resolution', ($event.target as HTMLSelectElement).value as RenderPrefs['resolution'])"
            >
              <option v-for="(label, value) in RES_LABELS" :key="value" :value="value">
                {{ label }}
              </option>
            </select>
          </label>
          <label class="settings-check">
            <input
              type="checkbox"
              :checked="prefs.bloom"
              data-testid="render-bloom"
              @change="renderPrefs.setPref('bloom', ($event.target as HTMLInputElement).checked)"
            >
            {{ t('editor.bloom') }}
          </label>
          <label class="settings-check">
            <input
              type="checkbox"
              :checked="prefs.wireframe"
              data-testid="render-wireframe"
              @change="renderPrefs.setPref('wireframe', ($event.target as HTMLInputElement).checked)"
            >
            {{ t('editor.wireframe') }}
          </label>
          <label class="settings-check">
            <input
              type="checkbox"
              :checked="prefs.showGrid"
              @change="renderPrefs.setPref('showGrid', ($event.target as HTMLInputElement).checked)"
            >
            {{ t('editor.grid') }}
          </label>
          <div class="settings-sep">
            {{ t('editor.layers') }}
          </div>
          <label class="settings-check">
            <input
              type="checkbox"
              :checked="prefs.showRoom"
              data-testid="layer-room"
              @change="renderPrefs.setPref('showRoom', ($event.target as HTMLInputElement).checked)"
            >
            {{ t('editor.roomLayer') }}
          </label>
          <label class="settings-check">
            <input
              type="checkbox"
              :checked="prefs.showAppliances"
              @change="renderPrefs.setPref('showAppliances', ($event.target as HTMLInputElement).checked)"
            >
            {{ t('editor.appliances') }}
          </label>
          <label class="settings-check">
            <input
              type="checkbox"
              :checked="prefs.showDecor"
              data-testid="layer-decor"
              @change="renderPrefs.setPref('showDecor', ($event.target as HTMLInputElement).checked)"
            >
            {{ t('editor.decor') }}
          </label>
          <button class="settings-reset" @click="renderPrefs.reset()">
            {{ t('editor.reset') }}
          </button>
        </div>
      </div>
      <Sidebar v-if="uiStore.showSidebar" />
    </div>
  </div>
</template>

<style scoped>
.editor-layout {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  overflow: hidden;
}
.editor-top { flex-shrink: 0; }
.editor-body { display: flex; flex: 1; min-height: 0; }
.editor-canvas { flex: 1; min-width: 0; position: relative; }
.render-controls {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: calc(100% - 24px);
  justify-content: flex-end;
  z-index: 6;
}
.render-btn {
  padding: 6px 12px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-bg-elevated);
  color: var(--color-text);
  font-size: 13px;
  cursor: pointer;
  box-shadow: 0 1px 3px rgb(0 0 0 / 10%);
}
.render-btn:disabled { opacity: 0.55; cursor: progress; }
.render-btn.active {
  border-color: var(--color-primary);
  color: var(--color-primary-text);
}
.walk-pad {
  position: absolute;
  left: 14px;
  bottom: 14px;
  width: 156px;
  height: 156px;
  display: grid;
  grid-template-columns: repeat(3, 48px);
  grid-template-rows: repeat(3, 48px);
  gap: 6px;
  z-index: 6;
  touch-action: none;
  user-select: none;
}
.walk-btn {
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: rgb(255 255 255 / 88%);
  color: var(--color-text);
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 2px 6px rgb(0 0 0 / 15%);
  touch-action: none;
}
:global(.dark) .walk-btn {
  background: rgb(30 41 59 / 88%);
}
.walk-up { grid-column: 2; grid-row: 1; }
.walk-left { grid-column: 1; grid-row: 2; }
.walk-down { grid-column: 2; grid-row: 3; }
.walk-right { grid-column: 3; grid-row: 2; }
.walk-boost { grid-column: 3; grid-row: 3; font-size: 14px; }
.render-settings {
  position: absolute;
  top: 58px;
  right: 12px;
  z-index: 7;
  width: 260px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: var(--color-bg-elevated);
  box-shadow: 0 8px 24px rgb(0 0 0 / 18%);
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
}
.settings-title { font-weight: 600; }
.settings-sep { margin-top: 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--color-text-muted); }
.settings-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.settings-select { max-width: 145px; font-size: 12px; padding: 3px 4px; border: 1px solid var(--color-border); border-radius: 6px; background: var(--color-bg); color: var(--color-text); }
.settings-check { display: flex; align-items: center; gap: 6px; cursor: pointer; }
.settings-reset { margin-top: 4px; padding: 5px 8px; font-size: 12px; border: 1px solid var(--color-border); border-radius: 6px; background: var(--color-bg); color: var(--color-text); cursor: pointer; }
@media (max-width: 768px) {
  .render-controls { top: 8px; right: 8px; gap: 5px; }
  .render-btn { padding: 6px 8px; font-size: 12px; }
  .render-settings { top: 52px; right: 8px; width: min(260px, calc(100% - 16px)); max-height: 60vh; overflow-y: auto; }
  .walk-pad { left: 10px; bottom: 10px; }
}
</style>
