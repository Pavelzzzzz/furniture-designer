import { describe, expect, it } from 'vitest'
import { defaultRoom } from '@/engine/room/room'
import { buildScenario, SCENARIOS } from './scenarios'

describe('wizard scenarios', () => {
  it('kitchen-wall builds base and wall cabinets against the back wall', () => {
    const room = defaultRoom(5000, 4000, 2700)
    const mods = buildScenario('kitchen-wall', room, 'back')
    const bases = mods.filter(m => m.type === 'base_cabinet')
    const uppers = mods.filter(m => m.type === 'wall_cabinet')
    expect(SCENARIOS.map(s => s.id)).toContain('kitchen-wall')
    // (5000 - 200) / 800 = 6 → clamped to 5
    expect(bases).toHaveLength(5)
    expect(uppers).toHaveLength(5)
    // Задняя стена: z = -depth/2 + moduleDepth/2; поворот 0.
    expect(bases[0]!.position.z).toBe(-2000 + 300)
    expect(bases[0]!.rotation.y).toBe(0)
    expect(uppers[0]!.position.y).toBe(1400)
    expect(uppers[0]!.position.z).toBe(-2000 + 150)
    // Ряд отцентрирован по стене.
    const xs = bases.map(b => b.position.x)
    expect(Math.min(...xs)).toBe(-1600)
    expect(Math.max(...xs)).toBe(1600)
  })

  it('kitchen-wall respects wall orientation and small rooms', () => {
    const room = defaultRoom(2000, 3000, 2700)
    const mods = buildScenario('kitchen-wall', room, 'left')
    const bases = mods.filter(m => m.type === 'base_cabinet')
    // (3000 - 200) / 800 = 3 → 3 base cabinets
    expect(bases).toHaveLength(3)
    expect(bases[0]!.rotation.y).toBe(90)
    expect(bases[0]!.position.x).toBe(-1000 + 300)
  })

  it('wardrobe-niche fills the wall with tall cabinets clamped to ceiling', () => {
    const room = defaultRoom(3600, 2000, 2500)
    const mods = buildScenario('wardrobe-niche', room, 'back')
    // floor((3600 - 200) / 600) = 5 → clamped to 5
    expect(mods).toHaveLength(5)
    expect(mods[0]!.dimensions.height).toBe(2400)
    expect(mods[0]!.dimensions.width).toBe(600)
    expect(mods[0]!.dimensions.depth).toBe(600)
    expect(mods[0]!.position.z).toBe(-1000 + 300)
    expect(mods[0]!.name).toBe('Шкаф 1')
  })

  it('returns empty list for an unknown id', () => {
    const room = defaultRoom()
    expect(buildScenario('unknown' as never, room)).toEqual([])
  })
})
