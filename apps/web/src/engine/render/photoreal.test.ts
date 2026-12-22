import type { Material } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import {
  defaultInteriorTheme,
  facadeRoughness,
  materialForRole,
  pbrParamsForRole,
} from './photoreal'

function mat(partial: Partial<Material> & Pick<Material, 'id' | 'type'>): Material {
  return { name: partial.id, thickness: 16, ...partial }
}

describe('pbrParamsForRole', () => {
  it('ручки — металл без текстуры', () => {
    const p = pbrParamsForRole('handle')
    expect(p.metalness).toBe(1)
    expect(p.roughness).toBeGreaterThan(0)
    expect(p.roughness).toBeLessThan(0.4)
    expect(p.textured).toBe(false)
  })

  it('фасад из акрила — глянец, цвет материала', () => {
    const p = pbrParamsForRole(
      'front',
      mat({ id: 'a', type: 'acrylic', color: '#112233' }),
    )
    expect(p.roughness).toBeLessThanOrEqual(0.1)
    expect(p.color).toBe(0x112233)
    expect(p.textured).toBe(true)
  })

  it('мДФ-фасад матовее акрила, ЛДСП-фасад матовее МДФ', () => {
    const acrylic = facadeRoughness(mat({ id: 'a', type: 'acrylic' }))
    const mdf = facadeRoughness(mat({ id: 'm', type: 'mdf' }))
    const ldsp = facadeRoughness(mat({ id: 'l', type: 'ldsp' }))
    expect(acrylic).toBeLessThan(mdf)
    expect(mdf).toBeLessThan(ldsp)
  })

  it('корпус textured, задняя стенка без текстуры', () => {
    expect(pbrParamsForRole('body').textured).toBe(true)
    expect(pbrParamsForRole('back').textured).toBe(false)
  })

  it('битый цвет материала не ломает рендер', () => {
    const p = pbrParamsForRole(
      'body',
      mat({ id: 'x', type: 'ldsp', color: 'not-a-color' }),
    )
    expect(Number.isFinite(p.color)).toBe(true)
  })

  it('техника использует собственные материалы: сталь, стекло, эмаль', () => {
    const steel = pbrParamsForRole('steel', mat({ id: 'a', type: 'acrylic', color: '#112233' }))
    expect(steel.metalness).toBe(1)
    expect(steel.textured).toBe(false)
    const glass = pbrParamsForRole('glass')
    expect(glass.roughness).toBeLessThanOrEqual(0.1)
    expect(glass.textured).toBe(false)
    const enamel = pbrParamsForRole('enamel')
    expect(enamel.metalness).toBeLessThan(0.2)
    expect(enamel.textured).toBe(false)
  })
})

describe('materialForRole', () => {
  const materials: Material[] = [
    mat({ id: 'ldsp-white', type: 'ldsp', color: '#ffffff' }),
    mat({ id: 'facade-gloss', type: 'acrylic', color: '#334455' }),
    mat({ id: 'facade-mdf', type: 'mdf' }),
    mat({ id: 'top-postform', type: 'countertop', color: '#fafaf8' }),
    mat({ id: 'top-quartz', type: 'countertop', color: '#9da3a6' }),
  ]

  it('фасад берёт акриковый/МДФ-материал', () => {
    expect(materialForRole(materials, 'front', '')?.id).toBe('facade-gloss')
  })

  it('корпус берёт defaultMaterialId если он ЛДСП', () => {
    expect(
      materialForRole(materials, 'body', 'ldsp-white')?.id,
    ).toBe('ldsp-white')
  })

  it('ручки и корпуса техники не требуют материала проекта', () => {
    expect(materialForRole(materials, 'handle', '')).toBeUndefined()
    expect(materialForRole(materials, 'steel', '')).toBeUndefined()
    expect(materialForRole(materials, 'glass', '')).toBeUndefined()
    expect(materialForRole(materials, 'enamel', '')).toBeUndefined()
  })

  it('столешница берёт выбранный countertopMaterialId, иначе первый countertop', () => {
    expect(materialForRole(materials, 'counter', '', 'top-quartz')?.id).toBe('top-quartz')
    expect(materialForRole(materials, 'counter', '')?.id).toBe('top-postform')
    expect(materialForRole(materials, 'counter', 'ldsp-white', 'top-quartz')?.id).toBe('top-quartz')
    // Неверный id столешницы не ломает выбор.
    expect(materialForRole(materials, 'counter', '', 'missing')?.id).toBe('top-postform')
  })

  it('корпус не выбирает материал столешницы', () => {
    expect(materialForRole(materials, 'body', 'top-quartz')?.id).toBe('ldsp-white')
    expect(materialForRole(materials, 'front', 'top-quartz')?.id).toBe('facade-gloss')
  })

  it('пустой каталог не бросает исключение', () => {
    expect(() => materialForRole([], 'front', 'missing')).not.toThrow()
  })
})

describe('defaultInteriorTheme', () => {
  it('задаёт валидную палитру', () => {
    const t = defaultInteriorTheme()
    expect(t.sunIntensity).toBeGreaterThan(0)
    expect(Number.isFinite(t.wall)).toBe(true)
    expect(Number.isFinite(t.floor)).toBe(true)
  })
})
