<script setup lang="ts">
import type { KbApplianceOffer, KbMaterialSection, KbMaterialType } from '@/engine/cloud/kbApi'
import { onMounted, reactive, ref } from 'vue'
import { useCloudStore } from '@/stores/cloud'
import { useKbStore } from '@/stores/kb'

/**
 * Админ-страница базы знаний: каталоги материалов, техники, фурнитуры
 * и пресетов модулей. Доступна только администраторам (users.is_admin);
 * запись идёт через /api/kb/* с токеном.
 */

const cloudStore = useCloudStore()
const kbStore = useKbStore()

type Tab = 'materials' | 'appliances' | 'hardware' | 'presets'
const tab = ref<Tab>('materials')
const tabs: Array<{ id: Tab, label: string }> = [
  { id: 'materials', label: 'Материалы' },
  { id: 'appliances', label: 'Техника' },
  { id: 'hardware', label: 'Фурнитура' },
  { id: 'presets', label: 'Пресеты модулей' },
]

const busy = ref(false)
const actionError = ref<string | null>(null)

function runAction(fn: () => Promise<void>) {
  return async (): Promise<void> => {
    busy.value = true
    actionError.value = null
    try {
      await fn()
    } catch (e) {
      actionError.value = e instanceof Error ? e.message : 'Ошибка записи'
    } finally {
      busy.value = false
    }
  }
}

// --- Материалы ---

const matEditing = ref(false)
const matForm = reactive({
  id: '',
  section: 'ldsp' as KbMaterialSection,
  name: '',
  type: 'ldsp' as KbMaterialType,
  thickness_mm: 16,
  color: '',
  price_per_sheet: '',
  currency: '' as '' | 'BYN' | 'RUB' | 'USD' | 'EUR',
  sheet_width_mm: '',
  sheet_height_mm: '',
  vendor: '',
  supplier_id: '',
  decor_code: '',
  sort_order: 0,
})

function numField(value: string): number | null {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : null
}

const materialEdit = runAction(async () => {
  await kbStore.saveMaterial(matForm.id.trim(), {
    section: matForm.section,
    name: matForm.name.trim(),
    type: matForm.type,
    thickness_mm: matForm.thickness_mm || 16,
    color: matForm.color.trim() || null,
    price_per_sheet: numField(matForm.price_per_sheet),
    currency: matForm.currency || null,
    sheet_width_mm: numField(matForm.sheet_width_mm),
    sheet_height_mm: numField(matForm.sheet_height_mm),
    vendor: matForm.vendor.trim() || null,
    supplier_id: matForm.supplier_id.trim() || null,
    decor_code: matForm.decor_code.trim() || null,
    sort_order: matForm.sort_order,
  })
  matEditing.value = false
})

const materialNew = runAction(async () => {
  await kbStore.saveMaterial(`custom-${Date.now()}`, {
    section: 'ldsp',
    name: 'Новый материал',
    type: 'ldsp',
    thickness_mm: 16,
    color: null,
    price_per_sheet: null,
    currency: null,
    sheet_width_mm: 2800,
    sheet_height_mm: 2070,
    vendor: null,
    supplier_id: null,
    decor_code: null,
    sort_order: kbStore.materials.length * 10,
  })
})

function materialRowEdit(id: string) {
  const m = kbStore.materials.find(x => x.id === id)!
  matForm.id = m.id
  matForm.section = m.section
  matForm.name = m.name
  matForm.type = m.type
  matForm.thickness_mm = m.thickness_mm
  matForm.color = m.color ?? ''
  matForm.price_per_sheet = m.price_per_sheet?.toString() ?? ''
  matForm.currency = m.currency ?? ''
  matForm.sheet_width_mm = m.sheet_width_mm?.toString() ?? ''
  matForm.sheet_height_mm = m.sheet_height_mm?.toString() ?? ''
  matForm.vendor = m.vendor ?? ''
  matForm.supplier_id = m.supplier_id ?? ''
  matForm.decor_code = m.decor_code ?? ''
  matForm.sort_order = m.sort_order
  matEditing.value = true
}

function materialRemove(id: string): Promise<void> {
  return runAction(() => kbStore.removeMaterial(id))()
}

// --- Техника ---

const appEditing = ref(false)
const appForm = reactive({
  id: '',
  category: 'fridge' as 'fridge' | 'microwave' | 'hob' | 'oven' | 'sink',
  brand: '',
  model: '',
  name: '',
  width_mm: 600,
  height_mm: 850,
  depth_mm: 600,
  finish: 'white' as 'white' | 'steel' | 'black',
  energy_class: '',
  power_w: '',
  featuresText: '',
  elevation_mm: 0,
  offersJson: '[]',
  sort_order: 0,
})

const applianceEdit = runAction(async () => {
  const parsed = JSON.parse(appForm.offersJson) as KbApplianceOffer[]
  if (!Array.isArray(parsed))
    throw new Error('Предложения — это массив JSON')
  await kbStore.saveAppliance(appForm.id.trim(), {
    category: appForm.category,
    brand: appForm.brand.trim(),
    model: appForm.model.trim(),
    name: appForm.name.trim(),
    width_mm: appForm.width_mm,
    height_mm: appForm.height_mm,
    depth_mm: appForm.depth_mm,
    finish: appForm.finish,
    energy_class: appForm.energy_class.trim() || null,
    power_w: numField(appForm.power_w),
    features: appForm.featuresText.split(',').map(s => s.trim()).filter(Boolean),
    elevation_mm: appForm.elevation_mm,
    offers: parsed,
    sort_order: appForm.sort_order,
  })
  appEditing.value = false
})

const applianceNew = runAction(async () => {
  await kbStore.saveAppliance(`custom-${Date.now()}`, {
    category: 'fridge',
    brand: '',
    model: '',
    name: 'Новая техника',
    width_mm: 600,
    height_mm: 850,
    depth_mm: 600,
    finish: 'white',
    energy_class: null,
    power_w: null,
    features: [],
    elevation_mm: 0,
    offers: [],
    sort_order: (kbStore.appliances.length + 1) * 10,
  })
})

function applianceRowEdit(id: string) {
  const a = kbStore.appliances.find(x => x.id === id)!
  appForm.id = a.id
  appForm.category = a.category
  appForm.brand = a.brand
  appForm.model = a.model
  appForm.name = a.name
  appForm.width_mm = a.width_mm
  appForm.height_mm = a.height_mm
  appForm.depth_mm = a.depth_mm
  appForm.finish = a.finish
  appForm.energy_class = a.energy_class ?? ''
  appForm.power_w = a.power_w?.toString() ?? ''
  appForm.featuresText = a.features.join(', ')
  appForm.elevation_mm = a.elevation_mm
  appForm.offersJson = JSON.stringify(a.offers, null, 2)
  appForm.sort_order = a.sort_order
  appEditing.value = true
}

function applianceRemove(id: string): Promise<void> {
  return runAction(() => kbStore.removeAppliance(id))()
}

// --- Фурнитура ---

const hwEditing = ref(false)
const hwForm = reactive({
  id: '',
  name: '',
  category: 'hinge' as 'hinge' | 'drawer_slide' | 'lift_system' | 'sliding_door' | 'leg' | 'connector' | 'handle',
  brand: 'generic' as 'blum' | 'hettich' | 'gtv' | 'boyard' | 'generic',
  article: '',
  specsJson: '{}',
  price: '',
  currency: '' as '' | 'BYN' | 'RUB' | 'USD' | 'EUR',
  compatText: '',
  sort_order: 0,
})

const hardwareEdit = runAction(async () => {
  const parsed = JSON.parse(hwForm.specsJson) as Record<string, unknown>
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new Error('Спецификации — это объект JSON')
  await kbStore.saveHardware(hwForm.id.trim(), {
    name: hwForm.name.trim(),
    category: hwForm.category,
    brand: hwForm.brand,
    article: hwForm.article.trim(),
    specs: parsed,
    price: numField(hwForm.price),
    currency: hwForm.currency || null,
    compatible_with: hwForm.compatText.split(',').map(s => s.trim()).filter(Boolean),
    sort_order: hwForm.sort_order,
  })
  hwEditing.value = false
})

const hardwareNew = runAction(async () => {
  await kbStore.saveHardware(`custom-${Date.now()}`, {
    name: 'Новая фурнитура',
    category: 'hinge',
    brand: 'generic',
    article: '',
    specs: {},
    price: null,
    currency: null,
    compatible_with: [],
    sort_order: (kbStore.hardware.length + 1) * 10,
  })
})

function hardwareRowEdit(id: string) {
  const h = kbStore.hardware.find(x => x.id === id)!
  hwForm.id = h.id
  hwForm.name = h.name
  hwForm.category = h.category
  hwForm.brand = h.brand
  hwForm.article = h.article
  hwForm.specsJson = JSON.stringify(h.specs, null, 2)
  hwForm.price = h.price?.toString() ?? ''
  hwForm.currency = h.currency ?? ''
  hwForm.compatText = h.compatible_with.join(', ')
  hwForm.sort_order = h.sort_order
  hwEditing.value = true
}

function hardwareRemove(id: string): Promise<void> {
  return runAction(() => kbStore.removeHardware(id))()
}

// --- Пресеты модулей ---

const presetEditing = ref(false)
const presetForm = reactive({
  type: '',
  label: '',
  icon: '▢',
  width_mm: 600,
  height_mm: 720,
  depth_mm: 560,
  elevation_mm: 100,
  paramsJson: '{}',
  sort_order: 0,
})

const presetEdit = runAction(async () => {
  const parsed = JSON.parse(presetForm.paramsJson) as Record<string, unknown>
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new Error('Параметры — это объект JSON')
  await kbStore.savePreset(presetForm.type.trim(), {
    label: presetForm.label.trim(),
    icon: presetForm.icon,
    width_mm: presetForm.width_mm,
    height_mm: presetForm.height_mm,
    depth_mm: presetForm.depth_mm,
    elevation_mm: presetForm.elevation_mm,
    parameters: parsed,
    sort_order: presetForm.sort_order,
  })
  presetEditing.value = false
})

const presetNew = runAction(async () => {
  await kbStore.savePreset(`custom-${Date.now()}`, {
    label: 'Новый пресет',
    icon: '▢',
    width_mm: 600,
    height_mm: 720,
    depth_mm: 560,
    elevation_mm: 100,
    parameters: {},
    sort_order: (kbStore.presets.length + 1) * 10,
  })
})

function presetRowEdit(type: string) {
  const p = kbStore.presets.find(x => x.type === type)!
  presetForm.type = p.type
  presetForm.label = p.label
  presetForm.icon = p.icon
  presetForm.width_mm = p.width_mm
  presetForm.height_mm = p.height_mm
  presetForm.depth_mm = p.depth_mm
  presetForm.elevation_mm = p.elevation_mm
  presetForm.paramsJson = JSON.stringify(p.parameters, null, 2)
  presetForm.sort_order = p.sort_order
  presetEditing.value = true
}

function presetRemove(type: string): Promise<void> {
  return runAction(() => kbStore.removePreset(type))()
}

onMounted(() => {
  if (cloudStore.isAdmin && !kbStore.loaded)
    void kbStore.load()
})
</script>

<template>
  <div class="admin-view page">
    <h2>База знаний — администрирование</h2>

    <p v-if="!cloudStore.user" class="notice">
      Требуется вход аккаунта с правами администратора (вкладка «Настройки»).
    </p>
    <div v-else-if="!cloudStore.isAdmin" class="notice notice-warn" data-testid="admin-denied">
      У вашего аккаунта нет прав администратора.
    </div>

    <template v-else>
      <div
        v-if="kbStore.error && !kbStore.loaded"
        class="notice notice-error"
        data-testid="kb-admin-error"
      >
        {{ kbStore.error }}
        <button class="btn btn-secondary btn-sm" @click="kbStore.load()">
          Повторить
        </button>
      </div>

      <nav class="admin-tabs">
        <button
          v-for="t in tabs"
          :key="t.id"
          class="tab-btn"
          :class="{ active: tab === t.id }"
          data-testid="kb-tab"
          @click="tab = t.id"
        >
          {{ t.label }} ({{ kbStore[t.id].length }})
        </button>
      </nav>

      <p v-if="actionError" class="notice notice-error">
        {{ actionError }}
      </p>
      <p v-else-if="kbStore.error" class="notice notice-warn">
        Обновление не загрузилось: {{ kbStore.error }}
      </p>

      <!-- Материалы -->
      <section v-show="tab === 'materials'" data-testid="kb-materials">
        <table class="admin-table">
          <thead>
            <tr><th>ID</th><th>Секция</th><th>Название</th><th>Толщина</th><th>Цена/лист</th><th /></tr>
          </thead>
          <tbody>
            <tr v-for="m in kbStore.materials" :key="m.id">
              <td class="mono">
                {{ m.id }}
              </td>
              <td>{{ m.section }}</td>
              <td>{{ m.name }}{{ m.color ? ` (${m.color})` : '' }}</td>
              <td>{{ m.thickness_mm }} мм</td>
              <td>{{ m.price_per_sheet ?? '—' }}</td>
              <td class="row-actions">
                <button class="btn btn-ghost btn-sm" @click="materialRowEdit(m.id)">
                  ✎
                </button>
                <button
                  class="btn btn-ghost btn-sm danger"
                  :disabled="busy"
                  title="Удалить"
                  @click="materialRemove(m.id)"
                >
                  ✕
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <button class="btn btn-secondary btn-sm" :disabled="busy" data-testid="kb-material-new" @click="materialNew">
          ＋ Добавить материал
        </button>

        <form v-if="matEditing" class="editor" @submit.prevent="materialEdit()">
          <h4>Материал: {{ matForm.id || 'новый' }}</h4>
          <div class="grid">
            <label>ID<input :value="matForm.id" disabled></label>
            <label>Секция
              <select v-model="matForm.section">
                <option value="ldsp">ЛДСП</option><option value="mdf">МДФ</option>
                <option value="facade">Фасад</option><option value="edge">Кромка</option>
                <option value="countertop">Столешница</option>
              </select>
            </label>
            <label>Название<input v-model="matForm.name" required></label>
            <label>Тип
              <select v-model="matForm.type">
                <option value="ldsp">ЛДСП</option><option value="mdf">МДФ</option>
                <option value="acrylic">Акрил</option><option value="glass">Стекло</option>
                <option value="edge">Кромка</option><option value="countertop">Столешница</option>
              </select>
            </label>
            <label>Толщина, мм<input v-model.number="matForm.thickness_mm" type="number"></label>
            <label>Цвет<input v-model="matForm.color"></label>
            <label>Цена за лист<input v-model="matForm.price_per_sheet" type="number" step="0.01"></label>
            <label>Валюта
              <select v-model="matForm.currency">
                <option value="">—</option><option>BYN</option><option>RUB</option>
                <option>USD</option><option>EUR</option>
              </select>
            </label>
            <label>Ширина листа<input v-model="matForm.sheet_width_mm" type="number"></label>
            <label>Высота листа<input v-model="matForm.sheet_height_mm" type="number"></label>
            <label>Поставщик<input v-model="matForm.vendor"></label>
            <label>Supplier ID<input v-model="matForm.supplier_id"></label>
            <label>Код декора<input v-model="matForm.decor_code"></label>
            <label>Порядок<input v-model.number="matForm.sort_order" type="number"></label>
          </div>
          <button class="btn btn-primary btn-sm" :disabled="busy">
            Сохранить
          </button>
          <button class="btn btn-ghost btn-sm" type="button" @click="matEditing = false">
            Отмена
          </button>
        </form>
      </section>

      <!-- Техника -->
      <section v-show="tab === 'appliances'" data-testid="kb-appliances">
        <table class="admin-table">
          <thead>
            <tr><th>ID</th><th>Категория</th><th>Название</th><th>Габариты</th><th>Предложений</th><th /></tr>
          </thead>
          <tbody>
            <tr v-for="a in kbStore.appliances" :key="a.id">
              <td class="mono">
                {{ a.id }}
              </td>
              <td>{{ a.category }}</td>
              <td>{{ a.brand }} {{ a.model }} — {{ a.name }}</td>
              <td>{{ a.width_mm }}×{{ a.height_mm }}×{{ a.depth_mm }} мм</td>
              <td>{{ a.offers.length }}</td>
              <td class="row-actions">
                <button class="btn btn-ghost btn-sm" @click="applianceRowEdit(a.id)">
                  ✎
                </button>
                <button class="btn btn-ghost btn-sm danger" :disabled="busy" title="Удалить" @click="applianceRemove(a.id)">
                  ✕
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <button class="btn btn-secondary btn-sm" :disabled="busy" data-testid="kb-appliance-new" @click="applianceNew">
          ＋ Добавить технику
        </button>

        <form v-if="appEditing" class="editor" @submit.prevent="applianceEdit()">
          <h4>Техника: {{ appForm.id }}</h4>
          <div class="grid">
            <label>ID<input :value="appForm.id" disabled></label>
            <label>Категория
              <select v-model="appForm.category">
                <option value="fridge">Холодильник</option><option value="microwave">Микроволновка</option>
                <option value="hob">Варочная панель</option><option value="oven">Духовой шкаф</option>
                <option value="sink">Мойка</option>
              </select>
            </label>
            <label>Бренд<input v-model="appForm.brand"></label>
            <label>Модель<input v-model="appForm.model"></label>
            <label>Название<input v-model="appForm.name" required></label>
            <label>Ширина<input v-model.number="appForm.width_mm" type="number"></label>
            <label>Высота<input v-model.number="appForm.height_mm" type="number"></label>
            <label>Глубина<input v-model.number="appForm.depth_mm" type="number"></label>
            <label>Отделка
              <select v-model="appForm.finish">
                <option value="white">Белый</option><option value="steel">Нержавейка</option><option value="black">Чёрный</option>
              </select>
            </label>
            <label>Класс энергии<input v-model="appForm.energy_class"></label>
            <label>Мощность, Вт<input v-model="appForm.power_w" type="number"></label>
            <label>Высота ниши<input v-model.number="appForm.elevation_mm" type="number"></label>
            <label>Порядок<input v-model.number="appForm.sort_order" type="number"></label>
          </div>
          <label class="block-label">Особенности (через запятую)
            <input v-model="appForm.featuresText">
          </label>
          <label class="block-label">Предложения магазинов (JSON-массив)
            <textarea v-model="appForm.offersJson" rows="5" spellcheck="false" />
          </label>
          <button class="btn btn-primary btn-sm" :disabled="busy">
            Сохранить
          </button>
          <button class="btn btn-ghost btn-sm" type="button" @click="appEditing = false">
            Отмена
          </button>
        </form>
      </section>

      <!-- Фурнитура -->
      <section v-show="tab === 'hardware'" data-testid="kb-hardware">
        <table class="admin-table">
          <thead>
            <tr><th>ID</th><th>Категория</th><th>Название</th><th>Бренд</th><th>Цена</th><th /></tr>
          </thead>
          <tbody>
            <tr v-for="h in kbStore.hardware" :key="h.id">
              <td class="mono">
                {{ h.id }}
              </td>
              <td>{{ h.category }}</td>
              <td>{{ h.name }} ({{ h.article || '—' }})</td>
              <td>{{ h.brand }}</td>
              <td>{{ h.price ?? '—' }}</td>
              <td class="row-actions">
                <button class="btn btn-ghost btn-sm" @click="hardwareRowEdit(h.id)">
                  ✎
                </button>
                <button class="btn btn-ghost btn-sm danger" :disabled="busy" title="Удалить" @click="hardwareRemove(h.id)">
                  ✕
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <button class="btn btn-secondary btn-sm" :disabled="busy" data-testid="kb-hardware-new" @click="hardwareNew">
          ＋ Добавить фурнитуру
        </button>

        <form v-if="hwEditing" class="editor" @submit.prevent="hardwareEdit()">
          <h4>Фурнитура: {{ hwForm.id }}</h4>
          <div class="grid">
            <label>ID<input :value="hwForm.id" disabled></label>
            <label>Категория
              <select v-model="hwForm.category">
                <option value="hinge">Петля</option><option value="drawer_slide">Направляющая</option>
                <option value="lift_system">Подъёмник</option><option value="sliding_door">Купе</option>
                <option value="leg">Ножка</option><option value="connector">Коннектор</option>
                <option value="handle">Ручка</option>
              </select>
            </label>
            <label>Название<input v-model="hwForm.name" required></label>
            <label>Бренд
              <select v-model="hwForm.brand">
                <option value="blum">Blum</option><option value="hettich">Hettich</option>
                <option value="gtv">GTV</option><option value="boyard">Boyard</option>
                <option value="generic">Прочее</option>
              </select>
            </label>
            <label>Артикул<input v-model="hwForm.article"></label>
            <label>Цена<input v-model="hwForm.price" type="number" step="0.01"></label>
            <label>Валюта
              <select v-model="hwForm.currency">
                <option value="">—</option><option>BYN</option><option>RUB</option>
                <option>USD</option><option>EUR</option>
              </select>
            </label>
            <label>Порядок<input v-model.number="hwForm.sort_order" type="number"></label>
          </div>
          <label class="block-label">Совместимость (ID модулей через запятую)
            <input v-model="hwForm.compatText">
          </label>
          <label class="block-label">Характеристики (JSON-объект)
            <textarea v-model="hwForm.specsJson" rows="5" spellcheck="false" />
          </label>
          <button class="btn btn-primary btn-sm" :disabled="busy">
            Сохранить
          </button>
          <button class="btn btn-ghost btn-sm" type="button" @click="hwEditing = false">
            Отмена
          </button>
        </form>
      </section>

      <!-- Пресеты -->
      <section v-show="tab === 'presets'" data-testid="kb-presets">
        <table class="admin-table">
          <thead>
            <tr><th>Тип</th><th>Метка</th><th>Габариты</th><th /></tr>
          </thead>
          <tbody>
            <tr v-for="p in kbStore.presets" :key="p.type">
              <td class="mono">
                {{ p.icon }} {{ p.type }}
              </td>
              <td>{{ p.label }}</td>
              <td>{{ p.width_mm }}×{{ p.height_mm }}×{{ p.depth_mm }} мм</td>
              <td class="row-actions">
                <button class="btn btn-ghost btn-sm" @click="presetRowEdit(p.type)">
                  ✎
                </button>
                <button class="btn btn-ghost btn-sm danger" :disabled="busy" title="Удалить" @click="presetRemove(p.type)">
                  ✕
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <button class="btn btn-secondary btn-sm" :disabled="busy" data-testid="kb-preset-new" @click="presetNew">
          ＋ Добавить пресет
        </button>

        <form v-if="presetEditing" class="editor" @submit.prevent="presetEdit()">
          <h4>Пресет: {{ presetForm.type }}</h4>
          <div class="grid">
            <label>Тип<input :value="presetForm.type" disabled></label>
            <label>Метка<input v-model="presetForm.label" required></label>
            <label>Иконка<input v-model="presetForm.icon"></label>
            <label>Ширина<input v-model.number="presetForm.width_mm" type="number"></label>
            <label>Высота<input v-model.number="presetForm.height_mm" type="number"></label>
            <label>Глубина<input v-model.number="presetForm.depth_mm" type="number"></label>
            <label>Высота ниши<input v-model.number="presetForm.elevation_mm" type="number"></label>
            <label>Порядок<input v-model.number="presetForm.sort_order" type="number"></label>
          </div>
          <label class="block-label">Параметры (JSON-объект)
            <textarea v-model="presetForm.paramsJson" rows="5" spellcheck="false" />
          </label>
          <button class="btn btn-primary btn-sm" :disabled="busy">
            Сохранить
          </button>
          <button class="btn btn-ghost btn-sm" type="button" @click="presetEditing = false">
            Отмена
          </button>
        </form>
      </section>
    </template>
  </div>
</template>

<style scoped>
.admin-view {
  padding: 16px;
}
.notice {
  margin: 8px 0;
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--color-surface-2, #eee);
}
.notice-warn {
  color: #8a6d00;
}
.notice-error {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #b00020;
}
.admin-tabs {
  display: flex;
  gap: 4px;
  margin: 12px 0;
}
.tab-btn {
  padding: 6px 14px;
  border: 1px solid var(--color-border, #ddd);
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
}
.tab-btn.active {
  background: var(--color-primary-soft, rgba(59, 130, 246, 0.12));
  font-weight: 600;
}
.admin-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin-bottom: 8px;
}
.admin-table th,
.admin-table td {
  text-align: left;
  padding: 6px 8px;
  border-bottom: 1px solid var(--color-border, #ddd);
}
.mono {
  font-family: monospace;
  font-size: 12px;
}
.row-actions {
  white-space: nowrap;
  text-align: right;
}
.btn-ghost.danger {
  color: #b00020;
}
.editor {
  margin-top: 16px;
  padding: 12px;
  border: 1px solid var(--color-border, #ddd);
  border-radius: 8px;
}
.editor .grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 8px;
  margin-bottom: 8px;
}
.editor label,
.block-label {
  display: flex;
  flex-direction: column;
  font-size: 12px;
  gap: 4px;
  color: var(--color-text-muted, #666);
}
.block-label {
  margin-bottom: 8px;
}
.editor input,
.editor select,
.editor textarea {
  padding: 5px 7px;
  border: 1px solid var(--color-border, #ddd);
  border-radius: 4px;
  font: inherit;
  color: var(--color-text, inherit);
}
</style>
