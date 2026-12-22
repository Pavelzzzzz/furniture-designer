import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUndoHistory } from './history'

afterEach(() => {
  vi.useRealTimers()
})

describe('createUndoHistory', () => {
  it('undo and redo move snapshots between stacks', () => {
    const history = createUndoHistory<number>({ limit: 10, coalesceMs: 800 })
    expect(history.canUndo.value).toBe(false)
    expect(history.canRedo.value).toBe(false)
    expect(history.undo(0, () => {})).toBe(false)
    expect(history.redo(0, () => {})).toBe(false)

    history.record(0)
    history.record(1)

    let state = 2
    expect(history.undo(state, (snapshot) => {
      state = snapshot
    })).toBe(true)
    expect(state).toBe(1)
    expect(history.canRedo.value).toBe(true)

    expect(history.undo(state, (snapshot) => {
      state = snapshot
    })).toBe(true)
    expect(state).toBe(0)
    expect(history.canUndo.value).toBe(false)

    expect(history.redo(state, (snapshot) => {
      state = snapshot
    })).toBe(true)
    expect(state).toBe(1)
    expect(history.canRedo.value).toBe(true)
  })

  it('coalesces rapid calls with the same non-empty tag', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const history = createUndoHistory<number>({ limit: 10, coalesceMs: 800 })

    history.record(0, 'move-a')
    vi.advanceTimersByTime(200)
    history.record(1, 'move-a') // skipped
    vi.advanceTimersByTime(200)
    history.record(2, 'move-a') // skipped
    expect(history.undo(3, () => {})).toBe(true)
    // Первый снимок 0 остался единственным шагом жеста.
    expect(history.undo(0, () => {})).toBe(false)
  })

  it('keeps a new step for a different tag or no tag, and resets the window', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const history = createUndoHistory<number>({ limit: 10, coalesceMs: 800 })

    history.record(0, 'move-a')
    vi.advanceTimersByTime(100)
    history.record(1, 'move-b') // другой тег
    history.record(2) // без тега нельзя склеить
    history.record(3) // без тега нельзя склеить
    let steps = 0
    let state = 4
    while (history.undo(state, (snapshot) => {
      state = snapshot
    })) {
      steps++
      if (steps === 1)
        expect(state).toBe(3)
      if (steps === 2)
        expect(state).toBe(2)
      if (steps === 3)
        expect(state).toBe(1)
      if (steps === 4)
        expect(state).toBe(0)
    }
    expect(steps).toBe(4)
  })

  it('extends the coalesce window on each skipped drag call', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const history = createUndoHistory<number>({ limit: 10, coalesceMs: 800 })

    history.record(0, 'drag')
    vi.advanceTimersByTime(600)
    history.record(1, 'drag') // skipped, окно сдвинулось
    vi.advanceTimersByTime(600)
    history.record(2, 'drag') // всё ещё в окне (600 < 800)
    expect(history.undo(3, () => {})).toBe(true)
    expect(history.undo(0, () => {})).toBe(false)
  })

  it('caps the past stack and clears future on record', () => {
    const history = createUndoHistory<number>({ limit: 3 })
    for (let i = 0; i < 5; i++)
      history.record(i)

    const seen: number[] = []
    while (history.undo(5, snapshot => seen.push(snapshot))) { /* collect */ }
    expect(seen).toEqual([4, 3, 2])

    history.record(99)
    expect(history.canRedo.value).toBe(false)
    expect(history.redo(100, () => {})).toBe(false)
  })

  it('reset clears both stacks and the coalescing tag', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const history = createUndoHistory<number>({ limit: 10, coalesceMs: 800 })

    history.record(0, 'drag')
    history.undo(1, () => {})
    history.reset()
    expect(history.canUndo.value).toBe(false)
    expect(history.canRedo.value).toBe(false)

    history.record(5, 'drag')
    history.record(6, 'drag')
    let steps = 0
    let state = 7
    while (history.undo(state, (snapshot) => {
      state = snapshot
    })) {
      steps++
    }
    expect(steps).toBe(1)
    expect(state).toBe(5)
  })
})
