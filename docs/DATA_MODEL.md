# Модель данных

Документ описывает каноническую модель проекта на фронтенде, правила её
сериализации и очистки, локальные хранилища браузера, схему PostgreSQL,
DTO сметы/прайс-бука и модель каталога техники. Источник истины — код:
`apps/web/src/engine/model/project.ts`, `apps/web/src/stores/project/index.ts`,
`backend/migrations/*.sql`,
`backend/src/models.rs`, `apps/web/src/engine/pricing/quote.ts`.

Единицы измерения: линейные размеры — **миллиметры (мм)**, цены — в валюте
проекта/поставщика (база пересчёта — BYN), углы поворота — градусы, время —
миллисекунды Unix (`createdAt`/`updatedAt`) на фронтенде и `TIMESTAMPTZ` в БД.

## 1. Локальная модель проекта (TypeScript)

Определения находятся в `apps/web/src/engine/model/project.ts` (чистые типы,
дефолты и `sanitizeProject`); Pinia-стор `apps/web/src/stores/project/index.ts`
реэкспортирует их и хранит состояние/историю (срезы `history.ts`, `modules.ts`,
`selection.ts`).

### 1.1 `Project`

```ts
interface Project {
  id: string // crypto.randomUUID()
  name: string // по умолчанию «Новый проект»
  createdAt: number
  updatedAt: number
  currency: CurrencyCode // 'BYN' | 'RUB' | 'USD' | 'EUR', по умолчанию 'BYN'
  exchangeRates: ExchangeRates // единиц валюты за 1 BYN; BYN всегда 1
  modules: Module[]
  materials: Material[]
  /** Помещение: габариты, отделка, проёмы, светильники (`engine/room/room.ts`). */
  room: RoomConfig
  /** Декор сцены — визуальный слой, в BOM/смету не попадает (`engine/decor/catalog.ts`). */
  decor: DecorItem[]
  hardware: HardwareItem[]
  parts: Part[]
  settings: {
    defaultMaterialId: string // пусто — первый материал корпуса/фасадов (не столешница/кромка)
    countertopMaterialId: string // выбранная столешница; пусто — первый countertop проекта
    edgeBandingThickness: number // по умолчанию 0.8 мм
    sawKerf: number // по умолчанию 3 мм
    grainDirection: 'horizontal' | 'vertical' // по умолчанию 'vertical'
    serviceRates: ServiceRates // ставки для локальной сметы, BYN
  }
  purchaseVariants: PurchaseVariants
  cloudId?: string // id копии на сервере после ручного сохранения
}
```

- `currency` и `exchangeRates` нормализуются `sanitizeCurrency` /
  `sanitizeExchangeRates` (`engine/pricing/currency.ts`). По умолчанию курсы:
  `{ BYN: 1, RUB: 27, USD: 0.33, EUR: 0.3 }`. `BYN` принудительно равен 1.
  Курсы в проекте выражены как «единиц валюты за 1 BYN»; для бэкенда они
  переводятся в множители «BYN за 1 единицу» (`ratesToBynMultipliers`, см. API.md).
- `ServiceRates`: `{ cutting: number; edgeBanding: number; boring: number }`,
  по умолчанию `{ cutting: 0.9, edgeBanding: 1.5, boring: 0.5 }` BYN.
  Синхронизированы с seed-ставками `proraspil` (`003_pricing.sql`).
- `PurchaseVariants`: `{ materials: Record<string,string>; hardware: Record<string,string>; services: Record<string,string> }`.
  Ключи строк: материал — `article?.trim() || name.trim()`, фурнитура —
  `category`, услуга — `service` (`cutting`/`edge_banding`/`boring`).
  Пустая запись означает «использовать лучший (дешёвый) вариант».
- `RoomConfig` (`engine/room/room.ts`): `{ enabled, width, depth, height, wallColor,
  floorColor, floorStyle: 'parquet'|'tile'|'concrete', lighting: 'day'|'evening',
  showCeiling, windows: RoomOpening[], doors: RoomOpening[], lights: RoomLight[] }`.
  Габариты ограничены `ROOM_LIMITS` (ширина/глубина 1500–20000 мм, высота 2200–6000 мм), проёмы — стеной
  `back|front|left|right`, смещением/шириной/высотой/подоконником, светильники —
  типом `ceiling|spot|led` и координатами. `defaultRoom()` даёт комнату 5000×4000×2700
  со светом `day`; `sanitizeRoom` терпимо восстанавливает старые/битые проекты.
  `fitRoomToModules` подгоняет габариты под расставленные модули,
  `placeModuleAtWall` ставит модуль вплотную к выбранной стене (поворот вокруг Y).
- `DecorItem` (`engine/decor/catalog.ts`): `{ id, kind, x, z, rotY?, scale? }`,
  где `kind` — один из `DECOR_CATALOG` (растения, посуда, ковёр и т. п.);
  `sanitizeDecor` отбрасывает неизвестные виды. Декор не участвует в генерации
  деталей, присадке, раскрое и смете.

### 1.2 `Module`

```ts
type ModuleType =
  | 'cabinet' | 'wall_cabinet' | 'base_cabinet' | 'corner_cabinet'
  | 'corner_angled' | 'drawer' | 'drawer_unit' | 'cargo'
  | 'shelf' | 'door_swing' | 'door_sliding'
  | 'appliance' | 'custom'

interface Module {
  id: string
  number: number // 1-based номер в проекте; показывается в дереве как «М{n}»
  type: ModuleType
  name: string
  position: { x: number, y: number, z: number } // x/z — центр в плане, y — низ (элевация)
  rotation: { x: number, y: number, z: number } // градусы; значим поворот вокруг Y
  dimensions: { width: number, height: number, depth: number } // мм
  parameters: Record<string, number | string | boolean>
  panels?: PanelDef[] // только для type === 'custom'
  children: string[] // id дочерних модулей
  parentId?: string
}
```

**Система координат модуля.** `position.x` и `position.z` — центр габарита в
плане, `position.y` — высота низа модуля над полом (элевация). Оси: X — вправо,
Y — вверх, Z — к зрителю (фронт модуля при `rotation.y = 0` смотрит в `+Z`).

**Типы модулей.** Пресеты — `MODULE_PRESETS` (`engine/cabinet/presets.ts`);
типы `drawer`, `door_swing`, `door_sliding` остаются в union и поддерживаются
визуалами/фурнитурой для обратной совместимости и legacy-проектов, но в
палитре пресетов их нет (их роль выполняют `drawer_unit` и `doorType` у шкафов).

| Тип | Название в UI | Габарит по умолчанию (Ш×В×Г) | Элевация | Параметры по умолчанию | Примечание |
|---|---|---|---|---|---|
| `cabinet` | Шкаф | 800×2400×600 | 0 | `thickness:16, backThickness:3, shelfCount:4, doorCount:2` | Корпусный; `doorType` (hinged/sliding) для типов из `DOOR_TYPE_CABINET_TYPES`. |
| `base_cabinet` | Напольный | 800×850×600 | 0 | `thickness:16, backThickness:3, shelfCount:1, doorCount:2` | Напольный корпус. |
| `wall_cabinet` | Навесной | 800×700×300 | 1400 | `thickness:16, backThickness:3, shelfCount:2, doorCount:2` | Подвесной; структурный движок считает кронштейны. |
| `corner_cabinet` | Угловой | 800×850×800 | 0 | `thickness:16, backThickness:3, shelfCount:1, doorCount:1` | Угловой корпус. |
| `corner_angled` | Угловой скошенный | 900×850×900 | 0 | `thickness:16, backThickness:3, shelfCount:1, doorCount:1, chamfer:500` | Диагональный фасад 45°. |
| `drawer_unit` | Тумба с ящиками | 600×850×600 | 0 | `thickness:16, backThickness:3, shelfCount:0, doorCount:0, drawerCount:3` | Фасады и короба ящиков. |
| `cargo` | Карго | 250×2100×600 | 0 | `thickness:16, backThickness:3, shelfCount:4, doorCount:1` | Узкая колонна, полки -> «Корзина N». |
| `shelf` | Полка | 800×18×300 | 0 | `thickness:18, backThickness:0, shelfCount:0, doorCount:0` | Одиночная плита; детали не генерируются. |
| `custom` | Свой модуль | 700×900×600 | 0 | `thickness:16, backThickness:3, shelfCount:0, doorCount:0` | Панели `PanelDef[]`; стартовый набор `defaultCustomPanels` (5 панелей: 2 боковины, дно, крышка, задняя стенка). |
| `appliance` | Техника | 594×595×570 | 750 | `category:'oven', applianceId:'bosch-hbf014br0m', finish:'black', thickness:0, backThickness:0, shelfCount:0, doorCount:0` | Создаётся из каталога (`applianceToModule`), несёт `brand`, `modelCode`, `price`, `currency`, `powerW`. |

Свойства фасадов:

- `DOOR_TYPE_CABINET_TYPES = { cabinet, base_cabinet, wall_cabinet, corner_cabinet }`.
- `doorTypeOf(parameters)`: `'sliding'` только при `parameters.doorType === 'sliding'`,
  иначе `'hinged'`.
- `hingeAngle` (если задан) ограничивается 0..170°; по умолчанию 110°.
- `shelfLoadKgPerMeter` (опционально) переопределяет нормативную нагрузку на
  полку для модуля (вкладка «Конструктор»).

### 1.3 `PanelDef` (конструктор `custom`)

```ts
interface PanelDef {
  id: string
  name: string
  x: number
  y: number
  z: number // минимальный угол панели в локальных координатах
  sx: number
  sy: number
  sz: number // габариты вдоль осей X/Y/Z; один из них — толщина
}
```

Начало координат модуля — левый нижний задний угол габаритного короба; ось Z
направлена к зрителю. Толщина плиты — наименьший из `sx/sy/sz`.

### 1.4 `Part` (деталь раскроя)

```ts
interface Part {
  id: string
  number: number // 1-based сквозной номер детали в проекте, показывается как «№{n}»
  moduleId: string // id модуля-владельца ('' для legacy-импорта без привязки)
  name: string
  width: number // мм, размер по длине/ширине листа
  height: number // мм
  depth: number // толщина плиты, мм
  materialId: string
  quantity: number
  edgeBanding: { top: boolean, right: boolean, bottom: boolean, left: boolean }
  grainDirection: 'horizontal' | 'vertical' | 'none'
  metadata?: Record<string, unknown>
}
```

Имена деталей задаёт генератор (`engine/cabinet/generator.ts`,
`engine/cabinet/custom.ts`) и на них опирается ряд эвристик:
- `Боковина` — роль `side` в присадке (колонна 32-й системы);
- `Дверь ...` без слова «раздвиж» — роль `door` (чашки петель Ø35);
- `Полка N`, `Корзина N`, `Фасад ящика N`, `Боковина ящика N`,
  `Задняя стенка ящика N`, `Дно ящика N`, `Верх/Низ`, `Задняя стенка` — `plain`
  (без присадки).

**Нумерация.** Номера модулей — последовательность 1..N в порядке массива
(`addModule` присваивает `modules.length + 1`, после удаления массив
перенумеровывается `renumberModules`); номера деталей — сквозная
последовательность 1..N внутри проекта, выдаётся при генерации деталей
(`generateAllParts`) и нормализуется при импорте проекта
(`sanitizeProject` переписывает номера по порядку массива). Так как
`generateParts()` полностью перегенерирует детали (новые `id`/`number`),
стабильной идентичностью проекта является номер модуля, а не детали.

### 1.5 `Material`

```ts
interface Material {
  id: string
  name: string
  type: 'ldsp' | 'mdf' | 'acrylic' | 'glass' | 'edge' | 'countertop'
  thickness: number
  textureUrl?: string
  color?: string
  pricePerSheet?: number
  priceCurrency?: CurrencyCode // валюта поставщика; по умолчанию валюта проекта
  sheetSize?: { width: number, height: number } // мм; по умолчанию 2800×2070
  vendor?: string
  supplierId?: string
  decorCode?: string
}
```

Стартовый набор проекта (`defaultProjectMaterials`) включает ЛДСП 16 мм «Белый»
(EGGER W980), ЛДСП 18 мм «Дуб натуральный» (Kronospan D01), МДФ 16 мм под
покраску, две кромки ПВХ 0.8 мм и столешницу постформинг 38 мм белую
(`cat-top-postform-white-38`, плита 3000×600, EGGER, артикул `TOP-PF-WHITE-38`).
Библиотека материалов `engine/materials/catalog.ts` — `MATERIAL_CATALOG` и
разделы `MATERIAL_SECTIONS`: `ldsp`, `mdf`, `facade`, `edge`, `countertop`;
каталог не смешивается со списком материалов проекта автоматически.

### 1.6 `HardwareItem`

```ts
interface HardwareItem {
  id: string
  name: string
  category: 'hinge' | 'drawer_slide' | 'lift_system' | 'sliding_door'
    | 'leg' | 'connector' | 'handle'
  brand: 'blum' | 'hettich' | 'gtv' | 'boyard' | 'generic'
  article: string
  specs: Record<string, string | number | boolean>
  price?: number
  priceCurrency?: CurrencyCode // по умолчанию валюта бренда-поставщика
  compatibleWith: string[] // типы модулей
}
```

Стартовый каталог проекта (`getDefaultHardware`): петли Blum CLIP top 110°/170°
(`compatibleWith: ['door_swing']`), направляющие Blum TANDEM 500/450 и
Hettich Quadro V6 (`['drawer']`), конфирмат `CONF-7x50` и эксцентрик `ECC-15`
(`['cabinet','base_cabinet','wall_cabinet']`), ножка `LEG-100` (`['base_cabinet']`).
Автоподбор фурнитуры описан в ENGINE_SPEC.md.

## 2. Хранение в браузере

| Ключ `localStorage` | Что хранится | Владелец |
|---|---|---|
| `furniture-draft` | JSON `Project` — гостевой черновик без авторизации | `stores/project/index.ts` |
| `furniture-cloud` | `{ apiBase, token, user }` | `stores/cloud.ts` |
| `furniture-render-prefs` | JSON `RenderPrefs` (тон-маппинг, bloom, wireframe, слои, разрешение) | `stores/renderPrefs.ts` |
| `furniture-imported-appliances` | JSON-массив импортированных `ApplianceModel` | `engine/appliances/imported.ts` |
| `theme` | `'light'` / `'dark'` | `stores/ui.ts` |

Ключ `furniture-project` больше не пишется: при авторизации проект сохраняется
в облако, без авторизации — в гостевой черновик `furniture-draft`.

Правила:

- **Запись**: `persist()` при авторизации вызывает `cloud.scheduleAutosave()`
  (debounce в `stores/cloud.ts`); без входа — пишет гостевой черновик
  `furniture-draft` с debounce 300 мс (`GUEST_DRAFT_DEBOUNCE_MS`), чтобы серия
  перетаскиваний склеивалась. Ошибки записи (квота/приватный режим) игнорируются
  и не роняют UI.
- **Чтение**: `loadGuestDraft()` при старте без авторизации читает
  `furniture-draft` и прогоняет через `sanitizeProject`; `newProject()`
  очищает черновик. При входе `cloud` вызывает `migrateGuestDraft()`: черновик
  переносится в проект, `furniture-draft` удаляется, запускается облачный
  автосейв.
- **Настройки рендера** (`stores/renderPrefs.ts`): `defaultRenderPrefs()` и
  загрузка `furniture-render-prefs` с валидацией каждого поля; неизвестные
  значения откатываются к дефолтам.
- **`sanitizeProject(raw)`**:
  - требует объект и массивы `modules`, `materials`, `hardware`, `parts`
    (иначе `null`);
  - подставляет дефолты для `id`, `name`, `createdAt`, `updatedAt`, `currency`,
    `exchangeRates`, `settings.*`, `purchaseVariants`; для legacy-проектов
    добавляет `room: defaultRoom()` и `decor: []`, иначе чистит их через
    `sanitizeRoom`/`sanitizeDecor`;
  - сохраняет `cloudId`, только если это непустая строка;
  - содержимое массивов модулей/материалов/фурнитуры/деталей не валидируется
    поэлементно — считается доверенным после проверки формы (генератор и
    параметры используют `paramNum`, что переносит и строковые параметры
    импортированных проектов).
- **Undo/redo**: история хранит только снимки `modules` (до 100 шагов,
  склейка одинаковых тегов в окне 800 мс). Изменения материалов, фурнитуры,
  настроек, валюты и деталей в историю не входят. `importProject`,
  `loadCloudProject`, `newProject` сбрасывают историю.
- **Импорт/экспорт проекта**: `exportProject()` — `JSON.stringify(project, null, 2)`;
  `importProject(json)` прогоняет `sanitizeProject`, обновляет `updatedAt`,
  сохраняет и сбрасывает историю.
- **Облачная синхронизация**: `data` в облаке — полный JSON `Project` (включая
  `cloudId`). При загрузке `loadCloudProject(data, cloudId)` повторно валидирует
  данные и проставляет `cloudId` из ответа сервера.

### Реестр импортированных моделей техники

`engine/appliances/imported.ts` держит module-level массив в
`localStorage['furniture-imported-appliances']` (JSON-массив; при чтении
элементы фильтруются предикатом `isModel`, при повреждённом JSON кэш считается
пустым). API: `getImportedModels()`, `registerImportedModel(model)`,
`removeImportedModel(id)`, `clearImportedModels()`. Запись заменяет модель с
тем же `id` (дедупликация). Стор `appliances` синхронизирует реактивное
представление после каждой операции.

## 3. Каталог техники

`engine/appliances/catalog.ts` — чистые данные без DOM/Three.js.

- Категории (`APPLIANCE_CATEGORIES`, 5): `fridge` «Холодильники», `oven`
  «Духовые шкафы», `hob` «Варочные панели», `microwave` «Микроволновки»,
  `sink` «Мойки».
- Элевации (`APPLIANCE_ELEVATION`, мм): `fridge: 0`, `oven: 750`, `hob: 850`,
  `microwave: 1350`, `sink: 650`.
- `APPLIANCE_CATALOG` — 15 моделей (по 3 в каждой категории): холодильники
  Samsung/LG/Bosch, духовки Bosch/Electrolux/Hansa, варочные панели
  Bosch/Electrolux/Hansa, микроволновки Bosch/Samsung/LG, мойки
  Franke/Omo/Elba. У модели: `id`, `category`, `brand`, `model`, `name`,
  `dimensions { width, height, depth }`, `finish: 'white' | 'steel' | 'black'`,
  `powerW?`, `features: string[]`, `offers: ApplianceOffer[]`.
- `ApplianceOffer`: `{ storeId: '5element' | '21vek', storeName, price, currency: 'BYN', url }`.
  У встроенных моделей — по два предложения (5element.by и 21vek.by).
- Идентификаторы импортированных моделей — `import:<store>:<sku|model|slug>`
  (санитизированный slug), чтобы не пересекаться со встроенными `id`.
- Строка сметы для техники — категория `appliance:<modelId>`
  (`applianceCategoryKey`, префикс `appliance:`; обратные функции
  `applianceIdFromCategory`, `applianceLabelFromCategory`, `applianceCategoryMeta`).
  Если модель удалена из реестра, строка сметы остаётся с сырой категорией —
  контракт не ломается.
- `applianceToModule(model, existing)` создаёт модуль `type: 'appliance'`,
  ставит его справа от самого правого существующего модуля
  (`rightEdge + width/2`, `z = 0`), с элевацией по категории.

### Импорт по ссылке (`import.ts`)

Парсер на фронтенде разбирает HTML, полученный через бэкенд-прокси:
- определяет магазин по URL (`detectStoreId`; поддерживаются только
  `5element.by` и `21vek.by`);
- находит блоки `<script type="application/ld+json">` (`extractJsonLdBlocks`),
  разбирает JSON (`parseJsonLdBlocks`), ищет узел `Product` (объект, массив
  или `@graph`, `findProductNode`);
- извлекает `name`, `brand` (строка или объект), `sku`/`productID`/`mpn`,
  `model`, `description`, `offers` (цена строкой/числом, в т. ч. вложенные
  `AggregateOffer`/массивы; предложение магазина формируется с ценой в BYN),
  `additionalProperty` (габариты, энергокласс, мощность — `parsePlainWatts`);
- габариты: `additionalProperty` → HTML-таблица (`dimensionsFromHtmlTable`) →
  дефолт по категории (`defaultDimensions`); категория и отделка выводятся по
  тексту (`inferCategory`, `inferFinish`);
- `id = import:<store>:<sku|model|slug>`; `metaFallback` (meta/og) и
  `parsePriceValue`/`parseDimensionValue` экспортируются как вспомогательные
  чистые функции;
- при неподдерживаемом магазине, отсутствии `Product`, пустом названии или
  неопределимости артикула бросается `ImportError`.

## 4. Схема PostgreSQL

Миграции лежат в `backend/migrations/` и применяются при старте бэкенда
(`sqlx::migrate!()`). Миграции append-only: изменения схемы — только новой
миграцией.

### 4.1 `001_create_projects.sql` + `002_users_and_ownership.sql`

**`users`**

| Колонка | Тип | Ограничения |
|---|---|---|
| `id` | `UUID` | PK, `DEFAULT gen_random_uuid()` |
| `email` | `TEXT` | NOT NULL; уникальный индекс `idx_users_email_lower` по `lower(email)` |
| `password_hash` | `TEXT` | в 002 NOT NULL; в 005 снят NOT NULL (OAuth-аккаунты без пароля) |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, `DEFAULT NOW()` |

**`projects`**

| Колонка | Тип | Ограничения |
|---|---|---|
| `id` | `UUID` | PK, `DEFAULT gen_random_uuid()` |
| `name` | `TEXT` | NOT NULL |
| `data` | `JSONB` | NOT NULL, `DEFAULT '{}'` — произвольный JSON проекта |
| `created_at` | `TIMESTAMPTZ` | NOT NULL, `DEFAULT NOW()` |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL, `DEFAULT NOW()` (обновляется запросом `PUT`) |
| `user_id` | `UUID` | NOT NULL, `REFERENCES users(id) ON DELETE CASCADE` |

Индексы: `idx_projects_updated_at` из 001 удалён в 002;
`idx_projects_user_updated (user_id, updated_at DESC)`.

### 4.2 `003_pricing.sql`

**`suppliers`**: `id TEXT PK`, `name TEXT NOT NULL`, `kind TEXT CHECK IN ('material','hardware','service')`, `currency currency_code NOT NULL` (до 007 — `TEXT CHECK IN ('BYN','RUB','USD','EUR')`), `contact TEXT`, `note TEXT`.

**`material_prices`**: `id BIGSERIAL PK`, `supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE`, `article TEXT`, `name TEXT NOT NULL`, `type TEXT NOT NULL CHECK IN ('ldsp','mdf','acrylic','glass','edge','countertop')` (добавлен 007), `thickness_mm DOUBLE PRECISION NOT NULL DEFAULT 16`, `price DOUBLE PRECISION NOT NULL CHECK (price >= 0)`, `currency currency_code NOT NULL`, `unit TEXT NOT NULL DEFAULT 'sheet'` (`sheet | m2`), `note TEXT`, `kb_material_id TEXT REFERENCES kb_materials(id) ON DELETE SET NULL` (007). Индексы: `supplier_id`, `article`, `(supplier_id, type, article)`, частичный уникальный `material_prices_kb_material_uidx (kb_material_id) WHERE kb_material_id IS NOT NULL`.

**`hardware_prices`**: `id BIGSERIAL PK`, `supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE`, `article TEXT`, `name TEXT NOT NULL`, `category TEXT NOT NULL` (`hinge | drawer_slide | lift_system | ... | appliance:<id>`), `price >= 0`, `currency currency_code NOT NULL`, `unit TEXT NOT NULL DEFAULT 'piece'`, `note TEXT`. Индексы по `supplier_id`, `article`. В 004 добавлен уникальный индекс `hardware_prices_supplier_article_category (supplier_id, article, category)` для идемпотентного сидирования.

**`service_rates`**: `id BIGSERIAL PK`, `supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE`, `service TEXT NOT NULL CHECK IN ('cutting','edge_banding','boring')`, `unit TEXT NOT NULL` (`m2 | m | hole`), `price >= 0`, `currency currency_code NOT NULL`, `note TEXT`. Индекс по `supplier_id`.

Seed (стартовые редактируемые оценки):
- поставщики материалов: `egger`, `kronospan`, `lamarty`, `swisspan`;
- услуги: `proraspil`, `mebelkoff`, `skupe`, `hlz`, `raspil-dsp`, `ldsp`, `mile`;
- фурнитура: `blum`, `hettich`, `gtv`, `boyard`;
- 6 материалов (EGGER W980/U104/МДФ, Kronospan D01, Lamarty, Swisspan);
- 6 позиций фурнитуры (петли Blum 110/170, направляющие Blum Tandem, Hettich Quadro, GTV, Boyard);
- 10 ставок услуг (распил, кромка, присадка).

### 4.3 `004_appliances.sql`

Идемпотентная миграция (уникальный индекс + `ON CONFLICT DO NOTHING`):
- поставщики `5element` (5element.by) и `21vek` (21vek.by) с `kind='hardware'`, валютой `BYN`;
- 24 строки `hardware_prices` (по 2 предложения на модель) для 12 встроенных
  моделей четырёх категорий: холодильники, духовые шкафы, варочные панели,
  микроволновки;
- категория строки — `appliance:<modelId>` (`appliance:samsung-rb34t602eww`,
  `appliance:bosch-hbf014br0m` и т. д.).

> **Важно:** мойки (`sink`, 3 модели в `APPLIANCE_CATALOG`) не засеяны в
> `004_appliances.sql`; после 007 каталог техники и её предложения живут в
> `kb_appliances`/`kb_appliance_offers`, а `hardware_prices` остаётся прайс-листом. Для строк `appliance:franke-amf-7845-1b`
> и т. п. бэкенд вернёт пустой `variants` и `best_total = 0`, тогда как
> локальный fallback использует предложения из каталога. Добавление цен —
> отдельной новой миграцией.

### 4.4 `005_auth_email_and_oauth.sql`

Изменения `users`: `password_hash` становится nullable; добавлены
`email_verified BOOLEAN NOT NULL DEFAULT FALSE`, `oauth_provider TEXT`,
`oauth_id TEXT`. Существующие аккаунты помечаются `email_verified = TRUE`.
Уникальный частичный индекс `idx_users_oauth_identity (oauth_provider, oauth_id)
WHERE oauth_provider IS NOT NULL AND oauth_id IS NOT NULL`.

**`auth_codes`** (одноразовые коды подтверждения email / сброса пароля):

| Колонка | Тип | Примечание |
|---|---|---|
| `id` | `UUID` | PK, `DEFAULT gen_random_uuid()` |
| `email` | `TEXT` | NOT NULL |
| `code_hash` | `TEXT` | NOT NULL, Argon2-хеш 6-значного кода |
| `purpose` | `TEXT` | NOT NULL, CHECK IN (`verify_email`, `password_reset`) |
| `attempts` | `INT` | NOT NULL DEFAULT 0; после 5 неверных попыток код удаляется |
| `expires_at` | `TIMESTAMPTZ` | NOT NULL; TTL 15 минут |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT NOW() |

Индекс `idx_auth_codes_email_purpose (email, purpose, created_at DESC)`.
Просроченные записи удаляются при выдаче нового кода. Выдача нового кода
удаляет предыдущий для той же пары `(email, purpose)`.

**`oauth_states`** (CSRF-state OAuth2):

| Колонка | Тип | Примечание |
|---|---|---|
| `state` | `TEXT` | PK (UUIDv4) |
| `provider` | `TEXT` | NOT NULL (`google`) |
| `expires_at` | `TIMESTAMPTZ` | NOT NULL; TTL 10 минут |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT NOW() |

`consume_state` атомарно удаляет запись (`DELETE ... RETURNING`), поэтому
state одноразовый. Просроченные состояния чистятся при создании нового.

### 4.5 `006_knowledge_base.sql` и `007_db_normalization.sql`

**`006_knowledge_base.sql`** добавила каталоги базы знаний и роль администратора:
- `users.is_admin BOOLEAN NOT NULL DEFAULT FALSE`;
- `kb_materials` (`id TEXT PK`, `section`, `name`, `type`, `thickness_mm`, `color`, `sheet_width_mm`, `sheet_height_mm`, `vendor`, `supplier_id`, `decor_code`, `sort_order`) — сиды 28 материалов; в 006 хранила `price_per_sheet`/`currency`, удалённые в 007;
- `kb_appliances` (`id TEXT PK`, `category`, `brand`, `model`, `name`, `width_mm`, `height_mm`, `depth_mm`, `finish`, `energy_class`, `power_w`, `features TEXT[]`, `elevation_mm`, `sort_order`) — сиды 15 моделей; в 006 хранила `offers JSONB`, вынесенные в 007;
- `kb_hardware` (`id TEXT PK`, `name`, `category`, `brand`, `article`, `specs JSONB`, `price`, `currency`, `compatible_with TEXT[]`, `sort_order`);
- `kb_module_presets` (`type TEXT PK`, `label`, `icon`, `width_mm`, `height_mm`, `depth_mm`, `elevation_mm`, `parameters JSONB`, `sort_order`).

**`007_db_normalization.sql`** нормализует цены, валюты и предложения техники:
- **`currency_code`** — PostgreSQL ENUM (`BYN`, `RUB`, `USD`, `EUR`); колонки валют в `suppliers`, `material_prices`, `hardware_prices`, `service_rates`, `kb_hardware` переведены на него (Rust-тип `Currency` в `models.rs`);
- **цены материалов** — единственный источник `material_prices`; `kb_materials.price_per_sheet` и `kb_materials.currency` удалены. Цена каталога проецируется в API через `material_prices.kb_material_id` (`price_per_sheet`, `currency` остаются в JSON-ответе `GET /api/kb/materials`); при upsert материала цена пишется в связанную строку `material_prices` (сопоставление/переиспользование по `supplier_id, type, article, thickness_mm`, `unit = 'sheet'`), `NULL` — отвязывает строку (`ON DELETE SET NULL`, `kb_material_id = NULL`);
- **поставщики каталога**: `material_prices.type` добавлен для сопоставления; в `suppliers` добавлены 7 производителей из `vendor` (`gardena`, `salavatsteklo`, `okonorm`, `rehau`, `papco`, `caesarstone`, `laplamell`), `kb_materials.supplier_id` заполнен и получил FK `REFERENCES suppliers(id) ON DELETE SET NULL`; существующие строки `material_prices` приоритетнее цен каталога при переносе;
- **предложения техники** — таблица `kb_appliance_offers` (`id BIGSERIAL PK`, `appliance_id TEXT NOT NULL REFERENCES kb_appliances(id) ON DELETE CASCADE`, `store_id`, `store_name`, `url`, `price DOUBLE PRECISION CHECK (price IS NULL OR price >= 0)`, `currency currency_code`, `sort_order INTEGER NOT NULL DEFAULT 0`), индекс `(appliance_id, sort_order, id)`; данные перенесены из JSONB `kb_appliances.offers`, колонка `offers` удалена. `GET /api/kb/appliances` собирает `offers` из таблицы, `PUT` заменяет их в транзакции, удаление техники каскадно удаляет предложения.

### 4.6 `009_community.sql`

Сообщество и ссылки-приглашения:

**`projects`** (ALTER TABLE, все поля с дефолтами — существующие строки безопасны):

| Колонка | Тип | Ограничения |
|---|---|---|
| `is_public` | `BOOLEAN` | NOT NULL DEFAULT FALSE |
| `description` | `TEXT` | NOT NULL DEFAULT '' (валидация длины ≤ 2000 — в API) |
| `share_token` | `TEXT` | NULL; уникальный частичный индекс `projects_share_token_uidx (share_token) WHERE share_token IS NOT NULL` |
| `published_at` | `TIMESTAMPTZ` | NULL; частичный индекс `projects_public_published_idx (published_at DESC) WHERE is_public` |

**`project_likes`**:

| Колонка | Тип | Ограничения |
|---|---|---|
| `project_id` | `UUID` | NOT NULL, `REFERENCES projects(id) ON DELETE CASCADE` |
| `user_id` | `UUID` | NOT NULL, `REFERENCES users(id) ON DELETE CASCADE` |
| `created_at` | `TIMESTAMPTZ` | NOT NULL DEFAULT NOW() |

PK `(project_id, user_id)`; индекс по `project_id`. Счётчик лайков не
денормализуется — `COUNT(*)` считается в запросах галереи.

## 5. Контрактные DTO (бэкенд ↔ фронтенд)

DTO продублированы в `backend/src/models.rs` (serde, snake_case по умолчанию)
и `apps/web/src/engine/pricing/quote.ts` (TypeScript-интерфейсы).

### 5.1 Проекты

```jsonc
// Project (ответ GET /api/projects, GET/PUT/POST /api/projects/:id)
{
  "id": "uuid",
  "name": "Кухня",
  "data": { /* произвольный JSON, фронтенд кладёт сюда Project */ },
  "created_at": "2026-01-01T00:00:00Z",
  "updated_at": "2026-01-01T00:00:00Z"
}
```

`CreateProject`: `{ name: string, data: unknown }`.
`UpdateProject`: `{ name?: string, data?: unknown }`.

### 5.2 Прайс-бук (`GET /api/prices`)

```ts
interface PriceBookDto {
  suppliers: SupplierDto[] // id, name, kind, currency, contact?, note?
  material_prices: MaterialPriceDto[] // id, supplier_id, article?, name, type, thickness_mm, price, currency, unit, note?
  hardware_prices: HardwarePriceDto[] // id, supplier_id, article?, name, category, price, currency, unit, note?
  service_rates: ServiceRateDto[] // id, supplier_id, service, unit, price, currency, note?
}
```

### 5.3 Смета (`POST /api/quote`)

Запрос `QuoteRequestDto`:

```ts
{
  materials: Array<{
    article?: string | null
    name: string
    thickness_mm?: number | null
    sheets: number
  }>
  hardware: Array<{ category: string, quantity: number }>
  services: {
    cutting_m2: number
    edge_banding_m: number
    boring_holes: number
  }
  rates: Record<string, number> // множители в BYN: BYN за 1 единицу валюты
}
```

Ответ `QuoteResponseDto`:

```ts
{
  currency: 'BYN'
  materials: Array<{ name, article?, sheets, variants: PriceVariantDto[], best_total }>
  hardware: Array<{ category, quantity, variants, best_total }>
  services: Array<{ service, quantity, unit, variants, best_total }>
  best_total: number
}

interface PriceVariantDto {
  supplier_id: string
  supplier_name: string
  price: number // в исходной валюте поставщика
  currency: string
  price_byn: number // округлено до копеек
  total: number // price_byn * quantity, округлено до копеек
  is_best: boolean
  note?: string | null
}
```

Все суммы в ответе — в BYN; округление до 2 знаков, `-0.0` нормализуется в
`0.0`. Фронтенд дополнительно хранит `PurchaseVariants` для выбора варианта
поставщика по строке (итог `quoteTotals`: `best` и `selected`).

### 5.4 Прочие DTO

- `POST /api/nest`: `NestRequest { parts: [{ name, width, height, quantity }], sheet_width, sheet_height, kerf, algorithm, allow_rotation }` →
  `NestResponse { sheets: number, utilization: number, algorithm: string }`
  (`utilization` — в процентах 0..100).
- `POST /api/import/appliance`: `{ url: string }` → `{ url: string, html: string }`.
- Auth DTO — см. [API.md](./API.md).

## 6. Инварианты и правила изменения

1. **Идентификаторы.** На фронтенде новые сущности получают `crypto.randomUUID()`;
   `Module.parameters.applianceId` — `id` модели каталога (встроенный или
   `import:...`); категория сметы техники — `appliance:<applianceId>`.
2. **Совместимость проектов.** При добавлении полей в `Project`/`Module`
   необходимо поддерживать чтение старых JSON (дефолты в `sanitizeProject` и
   `paramNum` в движке). Пример уже реализованной миграции — проекты без
   `currency`/`exchangeRates`/`purchaseVariants` получают значения по умолчанию.
3. **Снимки истории.** Undo/redo клонирует `modules` (объекты `position`,
   `rotation`, `dimensions`, `parameters`, `children`), но не `panels` панелей
   `custom` глубоко — учитывайте это при изменении редактора панелей.
4. **Схема БД.** Новые изменения — только новой миграцией `backend/migrations/00N_*.sql`.
   Сиды должны быть идемпотентными (`ON CONFLICT DO NOTHING` и/или
   `IF NOT EXISTS`). Уникальные индексы — часть контракта.
5. **Прайс-бук.** Категория фурнитуры в `hardware_prices` — свободный текст,
   сопоставление в смете идёт по `lower(trim(category))`, поэтому категории
   техники (`appliance:<id>`) и фурнитуры (`hinge`, `drawer_slide`, …) живут
   в одной таблице без отдельной схемы.
6. **Изоляция данных.** Проекты всегда фильтруются по `user_id`; любой чужой
   или несуществующий проект отдаёт `404`. Пароли и коды хранятся только в
   виде Argon2-хешей; `dev_code` возможен только при `AUTH_DEV_EXPOSE_CODES`.
