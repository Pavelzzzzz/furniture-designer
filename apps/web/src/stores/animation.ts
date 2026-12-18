import type { OpeningSpec } from '@/engine/animation/openings'
import { defineStore } from 'pinia'
import { reactive, ref } from 'vue'

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0
}

/**
 * Состояние анимации открытия: цели задаёт UI (слайдеры), живые значения
 * ведёт пружинная физика в Canvas3D, а панель эргономики читает их для
 * проверки коллизий.
 */
export const useAnimationStore = defineStore('animation', () => {
  /** Зарегистрированные подвижные элементы (обновляет Canvas3D при синхронизации). */
  const specs = ref<OpeningSpec[]>([])
  /** Целевые доли открытия 0..1 (пользовательские). */
  const targets = reactive<Record<string, number>>({})
  /** Текущие анимированные доли 0..1. */
  const values = reactive<Record<string, number>>({})

  /** Синхронизировать список элементов: новые получают 0, удалённые забываются. */
  function register(next: OpeningSpec[]) {
    const keys = new Set(next.map(s => s.key))
    for (const key of Object.keys(targets)) {
      if (!keys.has(key)) {
        delete targets[key]
        delete values[key]
      }
    }
    for (const spec of next) {
      if (!(spec.key in targets)) {
        targets[spec.key] = 0
        values[spec.key] = 0
      }
    }
    specs.value = next
  }

  function setTarget(key: string, value: number) {
    targets[key] = clamp01(value)
  }

  /** Открыть (1) или закрыть (0) все подвижные элементы. */
  function setAll(value: number) {
    const v = clamp01(value)
    for (const spec of specs.value)
      targets[spec.key] = v
  }

  function setValue(key: string, value: number) {
    values[key] = clamp01(value)
  }

  function reset() {
    specs.value = []
    for (const key of Object.keys(targets)) delete targets[key]
    for (const key of Object.keys(values)) delete values[key]
  }

  return { specs, targets, values, register, setTarget, setAll, setValue, reset }
})
