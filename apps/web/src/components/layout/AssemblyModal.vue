<script setup lang="ts">
import { computed } from 'vue'
import { assemblySvg } from '@/engine/assembly'
import { t } from '@/i18n'
import { useProjectStore } from '@/stores/project'
import { useUIStore } from '@/stores/ui'
import { downloadSvg, downloadSvgAsPng } from '@/utils/svgExport'

const projectStore = useProjectStore()
const uiStore = useUIStore()

const mod = computed(() =>
  projectStore.modules.find(m => m.id === uiStore.assemblyModuleId) ?? null,
)

const svg = computed(() => (mod.value ? assemblySvg(mod.value) : ''))

function slug(name: string): string {
  return name.replace(/[^\p{L}\p{N}_\s-]+/gu, '').trim().replace(/\s+/g, '_') || 'module'
}

function exportSvgFile() {
  if (!mod.value)
    return
  downloadSvg(svg.value, `assembly-${slug(mod.value.name)}.svg`)
  uiStore.addToast('success', t('assembly.svgExported'))
}

async function exportPngFile() {
  if (!mod.value)
    return
  try {
    await downloadSvgAsPng(svg.value, `assembly-${slug(mod.value.name)}.png`)
    uiStore.addToast('success', t('assembly.pngExported'))
  } catch (e) {
    console.error('PNG export failed:', e)
    uiStore.addToast('error', t('assembly.pngFailed'))
  }
}
</script>

<template>
  <div v-if="mod" class="modal-backdrop" data-testid="assembly-modal" @click.self="uiStore.openAssembly(null)">
    <div class="modal panel">
      <div class="modal-head">
        <h3 class="modal-title">
          {{ t('assembly.title', { name: mod.name }) }}
        </h3>
        <button
          class="modal-close"
          :title="t('assembly.close')"
          data-testid="assembly-close"
          @click="uiStore.openAssembly(null)"
        >
          ✕
        </button>
      </div>

      <div class="modal-body" v-html="svg" />

      <div class="modal-actions">
        <button
          class="btn btn-primary btn-sm"
          data-testid="assembly-export-svg"
          @click="exportSvgFile"
        >
          {{ t('assembly.downloadSvg') }}
        </button>
        <button
          class="btn btn-secondary btn-sm"
          data-testid="assembly-export-png"
          @click="exportPngFile"
        >
          {{ t('assembly.downloadPng') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-backdrop {
  position: absolute;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 60;
}
.modal {
  width: min(720px, 92%);
  max-height: 88%;
  display: flex;
  flex-direction: column;
  padding: 14px;
  gap: 10px;
}
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.modal-title {
  margin: 0;
  font-size: 15px;
}
.modal-close {
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--color-text-muted);
  font-size: 14px;
}
.modal-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #ffffff;
  border-radius: var(--radius-sm);
  padding: 8px;
}
.modal-body :deep(svg) {
  max-width: 100%;
  height: auto;
}
.modal-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
</style>
