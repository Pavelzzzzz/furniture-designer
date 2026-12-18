/**
 * Пружинная физика для анимации открытия дверей и выдвижения ящиков.
 *
 * Значение — доля открытия 0..1. Интегратор полунеявный Эйлера: устойчив
 * при крупных шагах времени и даёт естественный «доводчик» (overshoot при
 * недодемпфировании), который ограничивается упором 0/1 с малым отскоком.
 */

export interface SpringState {
  value: number
  velocity: number
}

export interface SpringConfig {
  /** Жёсткость пружины (1/с²): больше — быстрее реакция. */
  stiffness: number
  /** Коэффициент демпфирования (1/с): больше — меньше колебаний. */
  damping: number
  /** Порог «остановились»: ниже него значение прилипает к цели. */
  precision: number
  /** Доля скорости, сохраняемая при ударе об упор (0..1). */
  restitution: number
}

/**
 * Настройки по умолчанию: критическое демпфирование для stiffness=140 —
 * около 23.7, поэтому 18 даёт лёгкий физичный «доводчик» без раскачки.
 */
export const DEFAULT_SPRING: SpringConfig = {
  stiffness: 140,
  damping: 18,
  precision: 0.0008,
  restitution: 0.2,
}

/** Максимальный шаг интегрирования (с): защита от скачков после сворачивания вкладки. */
const MAX_DT = 0.05

export function createSpring(value = 0): SpringState {
  const v = Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0
  return { value: v, velocity: 0 }
}

/**
 * Один шаг пружины к цели. Мутирует состояние и возвращает `true`, если
 * положение изменилось (нужно перерисовать сцену).
 */
export function stepSpring(
  state: SpringState,
  target: number,
  dtSeconds: number,
  config: SpringConfig = DEFAULT_SPRING,
): boolean {
  const dt = Math.min(Math.max(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0), MAX_DT)
  const goal = Number.isFinite(target) ? Math.min(Math.max(target, 0), 1) : 0

  const dx = goal - state.value
  if (Math.abs(dx) < config.precision && Math.abs(state.velocity) < config.precision) {
    const settled = state.value !== goal || state.velocity !== 0
    state.value = goal
    state.velocity = 0
    return settled
  }

  if (dt === 0)
    return false

  const accel = config.stiffness * dx - config.damping * state.velocity
  state.velocity += accel * dt
  state.value += state.velocity * dt

  // Упор 0/1: пружина не выходит за пределы хода, при ударе — малый отскок.
  if (state.value > 1) {
    state.value = 1
    if (state.velocity > 0)
      state.velocity = -state.velocity * config.restitution
  } else if (state.value < 0) {
    state.value = 0
    if (state.velocity < 0)
      state.velocity = -state.velocity * config.restitution
  }

  return true
}

/**
 * Шаг для набора пружин: цель берётся из `targets` по ключу, отсутствующая
 * цель означает закрытие (0). Возвращает `true`, если что-то двигалось.
 */
export function stepSprings(
  states: Map<string, SpringState>,
  targets: Record<string, number>,
  dtSeconds: number,
  config: SpringConfig = DEFAULT_SPRING,
): boolean {
  let moved = false
  for (const [key, state] of states) {
    const target = targets[key] ?? 0
    if (stepSpring(state, target, dtSeconds, config))
      moved = true
  }
  return moved
}
