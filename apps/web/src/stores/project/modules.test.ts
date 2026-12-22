import type { Module, Project } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { createEmptyProject } from '@/engine/model/project'
import {
  appendModule,
  cloneModules,
  deleteModuleRecursiveFrom,
  renumberModules,
  updateModuleIn,
} from './modules'

function makeModule(id: string, overrides: Partial<Module> = {}): Module {
  return {
    id,
    number: 1,
    type: 'cabinet',
    name: `Модуль ${id}`,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    dimensions: { width: 800, height: 720, depth: 400 },
    parameters: { shelfCount: 1 },
    children: [],
    ...overrides,
  }
}

describe('project store module slice', () => {
  it('cloneModules deep-copies mutable fields', () => {
    const original = [
      makeModule('a', {
        position: { x: 10, y: 20, z: 30 },
        rotation: { x: 1, y: 2, z: 3 },
        parameters: { nested: 'value' },
        children: ['b'],
      }),
    ]
    const copy = cloneModules(original)
    expect(copy).not.toBe(original)
    expect(copy[0]).not.toBe(original[0])
    expect(copy[0]!.position).not.toBe(original[0]!.position)

    copy[0]!.position.x = 999
    copy[0]!.dimensions.width = 1
    copy[0]!.parameters.nested = 'changed'
    copy[0]!.children.push('c')

    expect(original[0]!.position.x).toBe(10)
    expect(original[0]!.dimensions.width).toBe(800)
    expect(original[0]!.parameters.nested).toBe('value')
    expect(original[0]!.children).toEqual(['b'])
  })

  it('appendModule replaces the modules array reference', () => {
    const project: Project = createEmptyProject()
    const before = project.modules
    const mod = makeModule('a')
    appendModule(project, mod)
    expect(project.modules).not.toBe(before)
    expect(project.modules).toEqual([mod])
  })

  it('updateModuleIn replaces the array and updates only the target', () => {
    const project = createEmptyProject()
    appendModule(project, makeModule('a'))
    appendModule(project, makeModule('b'))
    const before = project.modules

    expect(updateModuleIn(project, 'a', { name: 'Новое' })).toBe(true)
    expect(project.modules).not.toBe(before)
    expect(project.modules[0]!.name).toBe('Новое')
    expect(project.modules[1]!.name).toBe('Модуль b')
    expect(before[0]!.name).toBe('Модуль a')

    expect(updateModuleIn(project, 'missing', { name: 'x' })).toBe(false)
    expect(project.modules).not.toBe(before)
  })

  it('deleteModuleRecursiveFrom removes children recursively by parentId', () => {
    const project = createEmptyProject()
    appendModule(project, makeModule('root'))
    appendModule(project, makeModule('child', { parentId: 'root' }))
    appendModule(project, makeModule('grandchild', { parentId: 'child' }))
    appendModule(project, makeModule('other'))

    deleteModuleRecursiveFrom(project, 'root')
    expect(project.modules.map(m => m.id)).toEqual(['other'])
  })

  it('deleteModuleRecursiveFrom is a no-op for unknown ids', () => {
    const project = createEmptyProject()
    appendModule(project, makeModule('root'))
    const before = project.modules
    deleteModuleRecursiveFrom(project, 'missing')
    expect(project.modules).toBe(before)
  })

  it('renumberModules перенумеровывает модули 1..N в порядке массива', () => {
    const project = createEmptyProject()
    for (const id of ['a', 'b', 'c'])
      appendModule(project, makeModule(id, { number: 0 }))
    renumberModules(project)
    expect(project.modules.map(m => m.number)).toEqual([1, 2, 3])
    // Источник истины — порядок массива: после удаления среднего модуля
    // номера остаются непрерывными 1..N-1
    project.modules = project.modules.filter(m => m.id !== 'b')
    renumberModules(project)
    expect(project.modules.map(m => m.number)).toEqual([1, 2])
  })
})
