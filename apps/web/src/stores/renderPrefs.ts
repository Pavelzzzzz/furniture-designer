import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type ToneMappingOption = 'aces' | 'reinhard' | 'linear' | 'none'
export type ResolutionOption = 'auto' | '1x' | '2x'

export interface RenderPrefs {
  /** Тон-маппинг HDR-сцены (ACES по умолчанию). */
  toneMapping: ToneMappingOption
  /** Свечение (bloom) ярких источников — только в фоторежиме. */
  bloom: boolean
  /** Каркасный режим (wireframe) для панелей мебели. */
  wireframe: boolean
  /** Показывать сетку пола в схематичном режиме. */
  showGrid: boolean
  /** Слои сцены. */
  showRoom: boolean
  showAppliances: boolean
  showDecor: boolean
  /** Масштаб рендера: авто (по DPR), 1x или 2x. */
  resolution: ResolutionOption
}

const STORAGE_KEY = 'furniture-render-prefs'

export function defaultRenderPrefs(): RenderPrefs {
  return {
    toneMapping: 'aces',
    bloom: false,
    wireframe: false,
    showGrid: true,
    showRoom: true,
    showAppliances: true,
    showDecor: true,
    resolution: 'auto',
  }
}

function loadPrefs(): RenderPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw)
      return defaultRenderPrefs()
    const p = JSON.parse(raw) as Partial<RenderPrefs>
    const base = defaultRenderPrefs()
    return {
      toneMapping:
        p.toneMapping === 'reinhard'
        || p.toneMapping === 'linear'
        || p.toneMapping === 'none'
          ? p.toneMapping
          : base.toneMapping,
      bloom: p.bloom === true,
      wireframe: p.wireframe === true,
      showGrid: p.showGrid !== false,
      showRoom: p.showRoom !== false,
      showAppliances: p.showAppliances !== false,
      showDecor: p.showDecor !== false,
      resolution:
        p.resolution === '1x' || p.resolution === '2x'
          ? p.resolution
          : 'auto',
    }
  } catch {
    return defaultRenderPrefs()
  }
}

export const useRenderPrefsStore = defineStore('renderPrefs', () => {
  const prefs = ref<RenderPrefs>(loadPrefs())

  watch(prefs, (value) => {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(value))
    } catch {
      // storage unavailable
    }
  }, { deep: true })

  function setPref<K extends keyof RenderPrefs>(key: K, value: RenderPrefs[K]) {
    prefs.value = { ...prefs.value, [key]: value }
  }

  function reset() {
    prefs.value = defaultRenderPrefs()
  }

  return { prefs, setPref, reset }
})
