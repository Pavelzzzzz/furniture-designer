import type { ComputedRef, Ref } from 'vue'
import { computed, ref } from 'vue'

export interface UndoHistoryOptions {
  /** Максимум шагов в прошлом (старые отбрасываются). */
  limit?: number
  /** Окно склейки непрерывных жестов с одинаковым тегом, мс. */
  coalesceMs?: number
}

export interface UndoHistory<T> {
  readonly canUndo: ComputedRef<boolean>
  readonly canRedo: ComputedRef<boolean>
  /**
   * Записать снимок состояния ДО мутации. Вызовы с одинаковым непустым
   * тегом в пределах coalesceMs схлопываются в один шаг undo.
   */
  record: (snapshot: T, tag?: string) => void
  /** Откатить: текущий снимок уходит в future, применяется последний из past. */
  undo: (currentSnapshot: T, apply: (snapshot: T) => void) => boolean
  /** Повторить откат: текущий снимок уходит в past, применяется последний из future. */
  redo: (currentSnapshot: T, apply: (snapshot: T) => void) => boolean
  reset: () => void
}

/** Реактивная история undo/redo для снимков состояния. */
export function createUndoHistory<T>(options: UndoHistoryOptions = {}): UndoHistory<T> {
  const limit = options.limit ?? 100
  const coalesceMs = options.coalesceMs ?? 800
  const past = ref<T[]>([]) as Ref<T[]>
  const future = ref<T[]>([]) as Ref<T[]>
  let lastTag = ''
  let lastTime = 0

  const canUndo = computed(() => past.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)

  function record(snapshot: T, tag = '') {
    const now = Date.now()
    if (
      tag !== ''
      && tag === lastTag
      && now - lastTime < coalesceMs
    ) {
      lastTime = now // скользящее окно: непрерывный жест остаётся одним шагом
      return
    }
    past.value.push(snapshot)
    if (past.value.length > limit)
      past.value.shift()
    future.value = []
    lastTag = tag
    lastTime = now
  }

  function undo(currentSnapshot: T, apply: (snapshot: T) => void): boolean {
    if (past.value.length === 0)
      return false
    future.value.push(currentSnapshot)
    const previous = past.value.pop()!
    apply(previous)
    lastTag = ''
    return true
  }

  function redo(currentSnapshot: T, apply: (snapshot: T) => void): boolean {
    if (future.value.length === 0)
      return false
    past.value.push(currentSnapshot)
    const next = future.value.pop()!
    apply(next)
    lastTag = ''
    return true
  }

  function reset() {
    past.value = []
    future.value = []
    lastTag = ''
    lastTime = 0
  }

  return { canUndo, canRedo, record, undo, redo, reset }
}
