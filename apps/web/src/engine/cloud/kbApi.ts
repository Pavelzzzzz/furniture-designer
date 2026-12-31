import { request } from './api'

/**
 * Типы и endpoints базы знаний (backend /api/kb/*).
 * Формат полей — snake_case, как сериализует backend.
 */

export type KbMaterialSection = 'ldsp' | 'mdf' | 'facade' | 'edge' | 'countertop'
export type KbMaterialType = 'ldsp' | 'mdf' | 'acrylic' | 'glass' | 'edge' | 'countertop'
export type KbApplianceCategory = 'fridge' | 'microwave' | 'hob' | 'oven' | 'sink'
export type KbFinish = 'white' | 'steel' | 'black'
export type KbHardwareCategory =
  | 'hinge'
  | 'drawer_slide'
  | 'lift_system'
  | 'sliding_door'
  | 'leg'
  | 'connector'
  | 'handle'
/** Расширяемый slug производителя (blum, hettich, salice, …). */
export type KbHardwareBrand = string
export type KbCurrency = 'BYN' | 'RUB' | 'USD' | 'EUR'

/** Предложение магазина для техники (таблица kb_appliance_offers). */
export interface KbApplianceOffer {
  storeId?: string
  storeName?: string
  url?: string
  price?: number
  currency?: KbCurrency
}

export interface KbMaterial {
  id: string
  section: KbMaterialSection
  name: string
  type: KbMaterialType
  thickness_mm: number
  color: string | null
  price_per_sheet: number | null
  currency: KbCurrency | null
  sheet_width_mm: number | null
  sheet_height_mm: number | null
  vendor: string | null
  supplier_id: string | null
  decor_code: string | null
  sort_order: number
}

export interface KbAppliance {
  id: string
  category: KbApplianceCategory
  brand: string
  model: string
  name: string
  width_mm: number
  height_mm: number
  depth_mm: number
  finish: KbFinish
  energy_class: string | null
  power_w: number | null
  features: string[]
  elevation_mm: number
  offers: KbApplianceOffer[]
  sort_order: number
}

export interface KbHardware {
  id: string
  name: string
  category: KbHardwareCategory
  brand: KbHardwareBrand
  article: string
  specs: Record<string, unknown>
  price: number | null
  currency: KbCurrency | null
  compatible_with: string[]
  sort_order: number
}

export interface KbModulePreset {
  type: string
  label: string
  icon: string
  width_mm: number
  height_mm: number
  depth_mm: number
  elevation_mm: number
  parameters: Record<string, unknown>
  sort_order: number
}

/** Тело upsert-запроса (id передаётся в пути). */
export type KbMaterialInput = Omit<KbMaterial, 'id'>
export type KbApplianceInput = Omit<KbAppliance, 'id'>
export type KbHardwareInput = Omit<KbHardware, 'id'>
export type KbPresetInput = Omit<KbModulePreset, 'type'>

/** CRUD базы знаний: чтение публичное, запись — только для администратора. */
export const kbApi = {
  listMaterials: (base: string) => request<KbMaterial[]>(base, '/kb/materials'),
  listAppliances: (base: string) => request<KbAppliance[]>(base, '/kb/appliances'),
  listHardware: (base: string) => request<KbHardware[]>(base, '/kb/hardware'),
  listPresets: (base: string) => request<KbModulePreset[]>(base, '/kb/presets'),

  upsertMaterial: (base: string, token: string, id: string, body: KbMaterialInput) =>
    request<KbMaterial>(base, `/kb/materials/${encodeURIComponent(id)}`, {
      method: 'PUT',
      token,
      body,
    }),
  deleteMaterial: (base: string, token: string, id: string) =>
    request<void>(base, `/kb/materials/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    }),

  upsertAppliance: (base: string, token: string, id: string, body: KbApplianceInput) =>
    request<KbAppliance>(base, `/kb/appliances/${encodeURIComponent(id)}`, {
      method: 'PUT',
      token,
      body,
    }),
  deleteAppliance: (base: string, token: string, id: string) =>
    request<void>(base, `/kb/appliances/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    }),

  upsertHardware: (base: string, token: string, id: string, body: KbHardwareInput) =>
    request<KbHardware>(base, `/kb/hardware/${encodeURIComponent(id)}`, {
      method: 'PUT',
      token,
      body,
    }),
  deleteHardware: (base: string, token: string, id: string) =>
    request<void>(base, `/kb/hardware/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    }),

  upsertPreset: (base: string, token: string, type: string, body: KbPresetInput) =>
    request<KbModulePreset>(base, `/kb/presets/${encodeURIComponent(type)}`, {
      method: 'PUT',
      token,
      body,
    }),
  deletePreset: (base: string, token: string, type: string) =>
    request<void>(base, `/kb/presets/${encodeURIComponent(type)}`, {
      method: 'DELETE',
      token,
    }),
}
