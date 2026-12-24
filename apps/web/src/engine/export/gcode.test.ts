import type { BoredPart } from '@/engine/boring'
import type { Part } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import { gcodeFilename, generateGcode, simulateGcode } from './gcode'

function part(overrides: Partial<Part> = {}): Part {
  return {
    id: 'p1',
    number: 1,
    moduleId: 'm1',
    name: 'Боковина',
    width: 600,
    height: 720,
    depth: 16,
    materialId: 'ldsp',
    quantity: 1,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    grainDirection: 'vertical',
    ...overrides,
  }
}

const bored: BoredPart = {
  partId: 'p1',
  name: 'Боковина',
  numbers: [1],
  width: 600,
  height: 720,
  quantity: 1,
  holes: [{ x: 37, y: 32, diameter: 5, kind: 'system32' }],
}

describe('generateGcode', () => {
  it('emits a closed contour and returns to safe height', () => {
    const gcode = generateGcode([part()], [], { post: 'grbl' })
    expect(gcode).toContain('G21')
    expect(gcode).toContain('G90')
    expect(gcode).toContain('M3 S18000')
    expect(gcode).toContain('G0 X0 Y0')
    expect(gcode).toContain('G1 X600 Y0 F3200')
    expect(gcode).toContain('G1 X600 Y720')
    expect(gcode).toContain('G1 X0 Y720')
    expect(gcode).toContain('M30')
    expect(gcode).toContain('parts=1 contours=1 holes=0')
  })

  it('lays out copies with gap and drills boring holes with flipped Y', () => {
    const gcode = generateGcode([part({ quantity: 2 })], [bored], {
      post: 'grbl',
      gap: 10,
      includeHoles: true,
    })
    expect(gcode).toContain('copy 1/2')
    expect(gcode).toContain('copy 2/2')
    // Второй экземпляр сдвинут на ширину + зазор.
    expect(gcode).toContain('G0 X610 Y0')
    // Отверстие из присадки: y сверху 32 → от низа 720 - 32 = 688.
    expect(gcode).toContain('G0 X37 Y688')
    expect(gcode).toContain('contours=2 holes=2')
  })

  it('can omit holes', () => {
    const gcode = generateGcode([part()], [bored], { includeHoles: false })
    expect(gcode).not.toContain('G0 X37 Y688')
    expect(gcode).toContain('holes=0')
  })

  it('applies postprocessor markers', () => {
    const grbl = generateGcode([part()], [])
    expect(grbl).not.toMatch(/^%\s*$/m)
    const mach3 = generateGcode([part()], [], { post: 'mach3' })
    expect(mach3.startsWith('%')).toBe(true)
    expect(mach3.trimEnd().endsWith('%')).toBe(true)
    const linux = generateGcode([part()], [], { post: 'linuxcnc' })
    expect(linux).toContain('M2')
    expect(linux).not.toContain('M30')
  })
})

describe('simulateGcode', () => {
  it('parses moves, counts rapid/cut segments and estimates time', () => {
    const gcode = generateGcode([part()], [bored])
    const sim = simulateGcode(gcode)
    expect(sim.cutMoves).toBeGreaterThanOrEqual(4)
    expect(sim.rapidMoves).toBeGreaterThan(0)
    expect(sim.durationSec).toBeGreaterThan(0)
    expect(sim.bounds.maxX).toBe(600)
    expect(sim.bounds.maxY).toBe(720)
    expect(sim.bounds.minZ).toBeLessThan(0)
  })

  it('ignores comments and handles empty code', () => {
    const sim = simulateGcode('; only comment\n(another)\n')
    expect(sim.segments).toHaveLength(0)
    expect(sim.durationSec).toBe(0)
  })
})

describe('gcodeFilename', () => {
  it('transliterates a project name into a safe file name', () => {
    expect(gcodeFilename('Кухня «Уют» 2026')).toBe('кухня-уют-2026.nc')
    expect(gcodeFilename('   ')).toBe('project.nc')
  })
})
