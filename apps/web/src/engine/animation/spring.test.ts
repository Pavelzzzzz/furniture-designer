import { describe, expect, it } from 'vitest'
import { createSpring, DEFAULT_SPRING, stepSpring, stepSprings } from './spring'

describe('spring', () => {
  it('createSpring clamps and sanitises the initial value', () => {
    expect(createSpring(0.5).value).toBe(0.5)
    expect(createSpring(5).value).toBe(1)
    expect(createSpring(-2).value).toBe(0)
    expect(createSpring(Number.NaN).value).toBe(0)
  })

  it('moves towards the target and settles at it', () => {
    const s = createSpring(0)
    let steps = 0
    // Пока пружина «движется» (true) — продолжаем; после остановки — false.
    while (stepSpring(s, 1, 1 / 60) && steps < 1000) {
      steps++
    }
    expect(s.value).toBeCloseTo(1, 3)
    // После остановки возвращает false — цикл анимации можно выключить.
    expect(stepSpring(s, 1, 1 / 60)).toBe(false)
  })

  it('never leaves the 0..1 travel range', () => {
    const s = createSpring(0)
    // Жёсткая пружина и крупные шаги: overshoot упирался бы в 1, но ход ограничен.
    for (let i = 0; i < 10; i++) {
      stepSpring(s, 1, 0.05, { ...DEFAULT_SPRING, stiffness: 1000, damping: 60 })
      expect(s.value).toBeGreaterThanOrEqual(0)
      expect(s.value).toBeLessThanOrEqual(1)
    }
    expect(s.value).toBeCloseTo(1, 2)
  })

  it('clamps the target and ignores non-finite dt', () => {
    const s = createSpring(0.5)
    stepSpring(s, 7, 0.016)
    expect(s.value).toBeGreaterThanOrEqual(0)
    expect(s.value).toBeLessThanOrEqual(1)
    expect(stepSpring(s, Number.NaN, Number.NaN)).toBe(false)
  })

  it('stepSprings drives every key and treats missing targets as closed', () => {
    const states = new Map([
      ['a', createSpring(0)],
      ['b', createSpring(1)],
    ])
    const moved = stepSprings(states, { a: 1 }, 0.016)
    expect(moved).toBe(true)
    for (let i = 0; i < 500; i++)
      stepSprings(states, { a: 1 }, 0.016)
    expect(states.get('a')!.value).toBeCloseTo(1, 3)
    expect(states.get('b')!.value).toBeCloseTo(0, 3)
  })
})
