import type { Part } from '@/engine/model/project'
import { describe, expect, it } from 'vitest'
import {
  exportDXF,
  exportHardwareCSV,
  exportPartsCSV,
  exportProjectJSON,
} from './exporters'

function makePart(overrides: Partial<Part> = {}): Part {
  return {
    id: 'p1',
    number: 1,
    moduleId: 'mat-1',
    name: 'Боковина',
    width: 400,
    height: 720,
    depth: 16,
    materialId: 'ldsp-16-white',
    quantity: 2,
    edgeBanding: { top: false, right: false, bottom: false, left: false },
    grainDirection: 'vertical',
    ...overrides,
  }
}

describe('exportPartsCSV', () => {
  it('starts with a BOM for Excel and uses semicolon separators', () => {
    const csv = exportPartsCSV([makePart()], () => 'ЛДСП 16мм Белый')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toBe(
      '№;Наименование;Материал;Длина (мм);Ширина (мм);Толщина (мм);Кол-во;Кромка',
    )
    expect(lines[1]).toBe('1;Боковина;ЛДСП 16мм Белый;400;720;16;2;')
  })

  it('renders edge banding flags as letters', () => {
    const part = makePart({
      edgeBanding: { top: true, right: true, bottom: true, left: true },
    })
    const csv = exportPartsCSV([part], () => 'Материал')
    const lines = csv.slice(1).split('\r\n')
    expect(lines[1]!.endsWith(';ВПНЛ')).toBe(true)
  })

  it('использует порядковый номер детали в колонке №', () => {
    const csv = exportPartsCSV(
      [makePart({ id: 'a', number: 3 }), makePart({ id: 'b', number: 7 })],
      () => 'М',
    )
    const lines = csv.slice(1).split('\r\n')
    expect(lines[1]!.startsWith('3;')).toBe(true)
    expect(lines[2]!.startsWith('7;')).toBe(true)
  })

  it('handles empty parts list', () => {
    const csv = exportPartsCSV([], () => 'М')
    expect(csv.slice(1)).toBe(
      '№;Наименование;Материал;Длина (мм);Ширина (мм);Толщина (мм);Кол-во;Кромка',
    )
  })
})

describe('exportDXF', () => {
  it('emits a closed polyline per part with EOF marker', () => {
    const dxf = exportDXF([makePart({ width: 400, height: 720 })])
    expect(dxf).toContain('POLYLINE')
    expect(dxf).toContain('SEQEND')
    expect(dxf.trimEnd().endsWith('EOF')).toBe(true)
    // 4 vertices per rectangle
    expect(dxf.match(/VERTEX/g)).toHaveLength(4)
  })

  it('lays parts out left-to-right with a gap', () => {
    const dxf = exportDXF([
      makePart({ width: 400, height: 720 }),
      makePart({ width: 100, height: 100 }),
    ])
    // second part starts at 400 + 10 gap
    expect(dxf).toContain('410')
  })
})

describe('exportHardwareCSV', () => {
  it('computes the sum column as price * quantity and labels the currency', () => {
    const csv = exportHardwareCSV(
      [
        {
          name: 'Петля Blum',
          brand: 'blum',
          article: '71T3550',
          quantity: 4,
          price: 120,
        },
        { name: 'Ручка', brand: 'generic', article: 'H-1', quantity: 2 },
      ],
      'BYN',
    )
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toBe(
      '№;Наименование;Бренд;Артикул;Кол-во;Цена (BYN);Сумма (BYN)',
    )
    expect(lines[1]).toContain(';4;120;480.00')
    expect(lines[2]).toContain(';2;;0.00')
  })
})

describe('exportProjectJSON', () => {
  it('round-trips through JSON.parse', () => {
    const project = { id: 'p1', name: 'Тест', modules: [] }
    expect(JSON.parse(exportProjectJSON(project))).toEqual(project)
  })
})
