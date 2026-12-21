import { describe, expect, it } from 'vitest'
import {
  getRenderModeStrategy,
  RenderModeRegistry,
  renderModeRegistry,
} from './mode'
import {
  PostprocessorRegistry,
  postprocessorRegistry,
} from './postprocessing'
import { resolvePostprocessorsForMode } from './postprocessors'

describe('render mode strategies', () => {
  it('defines solid and photoreal strategies matching the previous behavior', () => {
    expect(renderModeRegistry.ids().sort()).toEqual(['photoreal', 'solid'])

    expect(getRenderModeStrategy('solid')).toEqual({
      id: 'solid',
      background: 0xF8FAFC,
      useEnvironment: false,
      environmentIntensity: 0,
      toneMappingExposure: 1.0,
      usePostprocessing: false,
      usePhysicalMaterials: false,
      useRoundedPanels: false,
      showEdges: true,
      showGrid: true,
      showAxes: true,
      showInterior: false,
      showGround: true,
    })

    expect(getRenderModeStrategy('photoreal')).toEqual({
      id: 'photoreal',
      background: 0xEEE8DD,
      useEnvironment: true,
      environmentIntensity: 0.65,
      toneMappingExposure: 1.0,
      usePostprocessing: true,
      usePhysicalMaterials: true,
      useRoundedPanels: true,
      showEdges: false,
      showGrid: false,
      showAxes: false,
      showInterior: true,
      showGround: false,
    })
  })

  it('falls back to photoreal for an unknown mode', () => {
    expect(getRenderModeStrategy('unknown').id).toBe('photoreal')
  })

  it('a custom registry supports registering and overriding strategies', () => {
    const registry = new RenderModeRegistry()
    expect(registry.get('solid')).toBeUndefined()
    registry.register(getRenderModeStrategy('solid'))
    expect(registry.has('solid')).toBe(true)
    expect(registry.get('photoreal')).toBeUndefined()
    registry.register({ ...getRenderModeStrategy('solid'), background: 0x000000 })
    expect(registry.get('solid')?.background).toBe(0x000000)
  })
})

describe('postprocessor registry', () => {
  it('registers GTAO only for photoreal mode', () => {
    expect(postprocessorRegistry.has('gtao')).toBe(true)
    expect(postprocessorRegistry.idsForMode('solid')).toEqual([])
    expect(postprocessorRegistry.idsForMode('photoreal')).toEqual(['gtao'])
    expect(resolvePostprocessorsForMode('solid')).toEqual([])
    const [gtao] = resolvePostprocessorsForMode('photoreal')
    expect(gtao?.id).toBe('gtao')
    expect(gtao?.modes).toEqual(['photoreal'])
    expect(typeof gtao?.create).toBe('function')
  })

  it('filters by mode and sorts definitions by order then id', () => {
    const registry = new PostprocessorRegistry()
    const noop = () => null
    registry.register({ id: 'b', label: 'B', modes: ['photoreal'], order: 2, create: noop })
    registry.register({ id: 'a', label: 'A', modes: ['photoreal'], order: 2, create: noop })
    registry.register({ id: 'first', label: 'First', modes: ['photoreal', 'solid'], order: 1, create: noop })
    registry.register({ id: 'solo', label: 'Solo', modes: ['solid'], order: 0, create: noop })

    expect(registry.idsForMode('photoreal')).toEqual(['first', 'a', 'b'])
    expect(registry.idsForMode('solid')).toEqual(['solo', 'first'])
    expect(registry.has('missing')).toBe(false)
  })
})
