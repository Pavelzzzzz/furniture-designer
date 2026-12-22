import type { Module } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { buildInstructionPages } from './instructionPdf'

function makeModule(id: string, overrides: Partial<Module> = {}): Module {
  return {
    id,
    number: 1,
    type: 'base_cabinet',
    name: `Модуль ${id}`,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 600, height: 720, depth: 600 },
    parameters: { thickness: 16, backThickness: 3 },
    children: [],
    ...overrides,
  }
}

describe('buildInstructionPages', () => {
  it('produces one page per module with an assembly svg', () => {
    const pages = buildInstructionPages([makeModule('a'), makeModule('b')])
    expect(pages).toHaveLength(2)
    expect(pages[0]!.module.id).toBe('a')
    expect(pages[0]!.svg).toContain('<svg')
    expect(pages[0]!.svg).toContain('Боковина ×2')
  })

  it('returns an empty list for an empty project', () => {
    expect(buildInstructionPages([])).toEqual([])
  })
})
