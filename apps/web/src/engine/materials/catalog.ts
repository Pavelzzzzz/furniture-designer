import type { Material } from '@/engine/model/project'
import type { CurrencyCode } from '@/engine/pricing/currency'
import { supplierCurrency } from '@/engine/pricing/suppliers'

/** Catalog section (SPEC.md 3.5: ЛДСП / МДФ / фасады / кромка / столешницы). */
export type MaterialSection = 'ldsp' | 'mdf' | 'facade' | 'edge' | 'countertop'

export interface CatalogEntry {
  section: MaterialSection
  material: Material
}

const SHEET = { width: 2800, height: 2070 }

function ldsp(
  id: string,
  name: string,
  thickness: number,
  color: string,
  vendor: 'EGGER' | 'Kronospan' | 'Lamarty' | 'Swisspan',
  decorCode: string,
  priceByVendor: number,
): CatalogEntry {
  const supplierId = vendor.toLowerCase()
  return {
    section: 'ldsp',
    material: {
      id,
      name,
      type: 'ldsp',
      thickness,
      color,
      pricePerSheet: priceByVendor,
      priceCurrency: supplierCurrency(supplierId) as CurrencyCode,
      sheetSize: SHEET,
      vendor,
      supplierId,
      decorCode,
    },
  }
}

/**
 * Material library per SPEC.md 3.5: ЛДСП (EGGER/Kronospan/Lamarty — декоры,
 * толщины 10/16/18/22/25), МДФ, фасады (акрил/PET/стекло), кромка
 * (ABS/ПВХ/меламин/акрил), столешницы (постформинг/керамика/кварц).
 * Prices are stored in the supplier's currency (see priceCurrency).
 */
export const MATERIAL_CATALOG: CatalogEntry[] = [
  // --- ЛДСП: EGGER (EUR) ---
  ldsp(
    'cat-egger-w980-16',
    'ЛДСП EGGER W980 Snow White 16мм',
    16,
    '#F5F5F2',
    'EGGER',
    'W980',
    62,
  ),
  ldsp(
    'cat-egger-w980-18',
    'ЛДСП EGGER W980 Snow White 18мм',
    18,
    '#F5F5F2',
    'EGGER',
    'W980',
    68,
  ),
  ldsp(
    'cat-egger-h1180-16',
    'ЛДСП EGGER H1180 Oak Natural 16мм',
    16,
    '#C89F6F',
    'EGGER',
    'H1180',
    65,
  ),
  ldsp(
    'cat-egger-h1180-22',
    'ЛДСП EGGER H1180 Oak Natural 22мм',
    22,
    '#C89F6F',
    'EGGER',
    'H1180',
    84,
  ),
  ldsp(
    'cat-egger-u961-16',
    'ЛДСП EGGER U961 Silver Grey 16мм',
    16,
    '#B8BCBE',
    'EGGER',
    'U961',
    65,
  ),

  // --- ЛДСП: Kronospan (EUR) ---
  ldsp(
    'cat-kronospan-9682-16',
    'ЛДСП Kronospan 9682 Snow White 16мм',
    16,
    '#F5F5F2',
    'Kronospan',
    '9682',
    55,
  ),
  ldsp(
    'cat-kronospan-8683-16',
    'ЛДСП Kronospan 8683 Silver Grey 16мм',
    16,
    '#B8BCBE',
    'Kronospan',
    '8683',
    57,
  ),
  ldsp(
    'cat-kronospan-h3734-18',
    'ЛДСП Kronospan H3734 Rustic Oak 18мм',
    18,
    '#A97B4F',
    'Kronospan',
    'H3734',
    63,
  ),
  ldsp(
    'cat-kronospan-k021-25',
    'ЛДСП Kronospan K021 White 25мм',
    25,
    '#FFFFFF',
    'Kronospan',
    'K021',
    78,
  ),

  // --- ЛДСП: Lamarty / Swisspan (BYN) ---
  ldsp(
    'cat-lamarty-b01-16',
    'ЛДСП Lamarty Белый 16мм',
    16,
    '#FFFFFF',
    'Lamarty',
    'B01',
    118,
  ),
  ldsp(
    'cat-lamarty-d04-16',
    'ЛДСП Lamarty Дуб Сонома 16мм',
    16,
    '#D9B88C',
    'Lamarty',
    'D04',
    124,
  ),
  ldsp(
    'cat-lamarty-d04-18',
    'ЛДСП Lamarty Дуб Сонома 18мм',
    18,
    '#D9B88C',
    'Lamarty',
    'D04',
    137,
  ),
  ldsp(
    'cat-lamarty-w01-10',
    'ЛДСП Lamarty Белый 10мм (задняя стенка)',
    10,
    '#FFFFFF',
    'Lamarty',
    'W01',
    76,
  ),
  ldsp(
    'cat-swisspan-p01-16',
    'ЛДСП Swisspan Перламутр 16мм',
    16,
    '#EDEAE4',
    'Swisspan',
    'P01',
    112,
  ),
  ldsp(
    'cat-swisspan-d12-22',
    'ЛДСП Swisspan Дуб Табак 22мм',
    22,
    '#7A5236',
    'Swisspan',
    'D12',
    156,
  ),

  // --- МДФ ---
  {
    section: 'mdf',
    material: {
      id: 'cat-mdf-paint-16',
      name: 'МДФ 16мм под покраску',
      type: 'mdf',
      thickness: 16,
      color: '#F0EAD8',
      pricePerSheet: 89,
      priceCurrency: 'BYN',
      sheetSize: SHEET,
      vendor: 'Lamarty',
      supplierId: 'lamarty',
    },
  },
  {
    section: 'mdf',
    material: {
      id: 'cat-mdf-lam-16',
      name: 'МДФ ламинированный 16мм белый',
      type: 'mdf',
      thickness: 16,
      color: '#FFFFFF',
      pricePerSheet: 104,
      priceCurrency: 'BYN',
      sheetSize: SHEET,
      vendor: 'Swisspan',
      supplierId: 'swisspan',
    },
  },

  // --- Фасады: акрил / PET / стекло ---
  {
    section: 'facade',
    material: {
      id: 'cat-acrylic-white-18',
      name: 'Акрил глянец белый 18мм',
      type: 'acrylic',
      thickness: 18,
      color: '#FFFFFF',
      pricePerSheet: 312,
      priceCurrency: 'BYN',
      sheetSize: { width: 2800, height: 1300 },
      vendor: 'Гардена',
    },
  },
  {
    section: 'facade',
    material: {
      id: 'cat-acrylic-black-18',
      name: 'Акрил глянец чёрный 18мм',
      type: 'acrylic',
      thickness: 18,
      color: '#1A1A1A',
      pricePerSheet: 329,
      priceCurrency: 'BYN',
      sheetSize: { width: 2800, height: 1300 },
      vendor: 'Гардена',
    },
  },
  {
    section: 'facade',
    material: {
      id: 'cat-pet-grey-18',
      name: 'PET сатин серый 18мм',
      type: 'acrylic',
      thickness: 18,
      color: '#8E9295',
      pricePerSheet: 268,
      priceCurrency: 'BYN',
      sheetSize: { width: 2800, height: 1300 },
      vendor: 'Swisspan',
      supplierId: 'swisspan',
    },
  },
  {
    section: 'facade',
    material: {
      id: 'cat-glass-clear-4',
      name: 'Стекло float прозрачное 4мм',
      type: 'glass',
      thickness: 4,
      color: '#DFF3F5',
      pricePerSheet: 96,
      priceCurrency: 'BYN',
      sheetSize: { width: 1600, height: 2200 },
      vendor: 'Салаватстекло',
    },
  },

  // --- Кромка (рулón 100 м; цена за рулон) ---
  {
    section: 'edge',
    material: {
      id: 'cat-edge-pvh-white-2',
      name: 'Кромка ПВХ 2мм белая (рулон 100м)',
      type: 'edge',
      thickness: 2,
      color: '#FFFFFF',
      pricePerSheet: 74,
      priceCurrency: 'BYN',
      vendor: 'ÖkoNorm',
    },
  },
  {
    section: 'edge',
    material: {
      id: 'cat-edge-pvh-oak-2',
      name: 'Кромка ПВХ 2мм дуб (рулон 100м)',
      type: 'edge',
      thickness: 2,
      color: '#C89F6F',
      pricePerSheet: 79,
      priceCurrency: 'BYN',
      vendor: 'ÖkoNorm',
    },
  },
  {
    section: 'edge',
    material: {
      id: 'cat-edge-abs-white-1',
      name: 'Кромка ABS 1мм белая (рулон 100м)',
      type: 'edge',
      thickness: 1,
      color: '#FFFFFF',
      pricePerSheet: 61,
      priceCurrency: 'BYN',
      vendor: 'REHAU',
    },
  },
  {
    section: 'edge',
    material: {
      id: 'cat-edge-mel-white-08',
      name: 'Кромка меламиновая 0.8мм белая (рулон 100м)',
      type: 'edge',
      thickness: 0.8,
      color: '#FFFFFF',
      pricePerSheet: 34,
      priceCurrency: 'BYN',
      vendor: 'Papco',
    },
  },

  // --- Столешницы ---
  {
    section: 'countertop',
    material: {
      id: 'cat-top-postform-white-38',
      name: 'Столешница постформинг 38мм белая',
      type: 'countertop',
      thickness: 38,
      color: '#FAFAF8',
      pricePerSheet: 70,
      priceCurrency: 'EUR',
      sheetSize: { width: 3000, height: 600 },
      vendor: 'Egger',
      supplierId: 'egger',
      decorCode: 'TOP-PF-WHITE-38',
    },
  },
  {
    section: 'countertop',
    material: {
      id: 'cat-top-quartz-grey-20',
      name: 'Столешница кварц 20мм серая',
      type: 'countertop',
      thickness: 20,
      color: '#9DA3A6',
      pricePerSheet: 740,
      priceCurrency: 'BYN',
      sheetSize: { width: 3200, height: 600 },
      vendor: 'Caesarstone',
      supplierId: 'caesarstone',
      decorCode: 'TOP-QZ-GREY-20',
    },
  },
  {
    section: 'countertop',
    material: {
      id: 'cat-top-ceramic-12',
      name: 'Керамическая столешница 12мм',
      type: 'countertop',
      thickness: 12,
      color: '#E8E6E1',
      pricePerSheet: 590,
      priceCurrency: 'BYN',
      sheetSize: { width: 3200, height: 600 },
      vendor: 'Laplamell',
      supplierId: 'laplamell',
      decorCode: 'TOP-CER-12',
    },
  },
]

export const MATERIAL_SECTIONS: Array<{ id: MaterialSection, label: string }>
  = [
    { id: 'ldsp', label: 'ЛДСП' },
    { id: 'mdf', label: 'МДФ' },
    { id: 'facade', label: 'Фасады' },
    { id: 'edge', label: 'Кромка' },
    { id: 'countertop', label: 'Столешницы' },
  ]

export function catalogBySection(section: MaterialSection): Material[] {
  return MATERIAL_CATALOG.filter(e => e.section === section).map(
    e => e.material,
  )
}
