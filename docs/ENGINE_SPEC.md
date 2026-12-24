# Спецификация движка

Документ фиксирует фактическую логику `apps/web/src/engine/**`, `workers/` и
производственных расчётов бэкенда (`backend/src/pricing.rs`). Контракты API —
в [API.md](./API.md), модель данных — в [DATA_MODEL.md](./DATA_MODEL.md),
архитектура — в [ARCHITECTURE.md](./ARCHITECTURE.md).

Все линейные величины — миллиметры (мм), если не указано иное. Функции
движка по возможности чистые: без Vue/Pinia, без сети и без побочных
эффектов (исключения перечислены в ARCHITECTURE.md, раздел 4).

## 1. Система координат и единицы

- Оси мира: X — вправо, Y — вверх, Z — к зрителю. Пол — плоскость `y = 0`.
- `Module.position`: `x` и `z` — центр габарита модуля в плане, `y` — элевация
  низа модуля над полом. Фронт модуля при `rotation.y = 0` направлен в `+Z`.
- `rotation` — градусы; в расчётах плана/эргономики/визуалов учитывается
  поворот вокруг Y, остальные компоненты хранятся для полноты модели.
- `dimensions` — габарит `{ width, height, depth }` по осям X, Y, Z.
- Внутри `buildModuleVisuals` и `PanelDef` координаты локальные: у визуальных
  боксов начало — центр габаритного короба (X вправо, Y вверх, Z к зрителю), у
  панелей `custom` — левый нижний задний угол короба.
- Параметры модуля читаются через `paramNum(value, fallback)` (`utils/params.ts`),
  который принимает числа и числовые строки и отбрасывает нечисловые значения.

## 2. Пресеты и типы модулей

`engine/cabinet/presets.ts`:

- `MODULE_PRESETS` — 10 типов палитры: `cabinet`, `base_cabinet`,
  `wall_cabinet`, `corner_cabinet`, `corner_angled`, `drawer_unit`, `cargo`,
  `shelf`, `custom`, `appliance`. Габариты/элевации/параметры по умолчанию — в
  таблице [DATA_MODEL.md](./DATA_MODEL.md#12-module).
- Legacy-типы `drawer`, `door_swing`, `door_sliding` входят в `ModuleType`,
  поддерживаются визуалами, структурой/фурнитурой и анимацией, но не входят в
  `MODULE_PRESETS` (для неизвестного типа `modulePreset()` возвращает нейтральный
  fallback `cabinet` 800×2400×600).
- `DOOR_TYPE_CABINET_TYPES = { cabinet, base_cabinet, wall_cabinet, corner_cabinet }`.
- `doorTypeOf(parameters)` → `'sliding'` только при `parameters.doorType === 'sliding'`,
  иначе `'hinged'`.
- `hingeAngle` ограничивается диапазоном 0..170° (по умолчанию 110°).

## 3. Генерация деталей раскроя

### 3.1 Корпусные модули — `generateCabinetParts(module, materialId)`

`engine/cabinet/generator.ts`. Вход: модуль и `materialId` по умолчанию.
Толщина `t = paramNum(parameters.thickness, 16)`, задняя стенка
`backT = paramNum(parameters.backThickness, 3)`, `w/h/d` — габариты модуля;
`innerW = w - 2t`, `innerD = d - backT`.

| Деталь | Ширина × Высота (мм) | Толщина (depth) | Кол-во | Кромка | Волокно |
|---|---|---|---|---|---|
| `Боковина` | `d × h` | `t` | 2 | нет | vertical |
| `Верх/Низ` | `innerW × d` | `t` | 2 | нет | horizontal |
| `Задняя стенка` | `w × h` | `backT` | 1 | нет | none |
| `Полка i` (по `shelfCount`) | `innerW × innerD` | `t` | 1 каждая | нет | horizontal |
| `Дверь i` (по `doorCount`) | `((w + 2) / doorCount) × (h + 2)` | 18 | 1 каждая | все 4 стороны | vertical |

Особенности:

- `doorType` в деталях **не учитывается**: при `doorType: 'sliding'` двери всё
  равно генерируются по формуле распашных. Раздвижные фасады корректно видны в
  визуалах, структурном движке (без петель) и анимации.
- Толщина двери фиксирована 18 мм независимо от `parameters.thickness`.
- `id` каждой детали — `crypto.randomUUID()`; все детали получают переданный
  `materialId` (без выбора материала по типу детали).
- `qty` у полок/дверей равна 1 на запись; общее количество учитывается при
  агрегации раскроя/сметы.

### 3.2 Диспетчер `generateAllParts(modules, defaultMaterialId, options?)`

Обрабатывает типы:

- `cabinet`, `base_cabinet`, `wall_cabinet`, `corner_cabinet` →
  `generateCabinetParts`;
- `corner_angled` → `generateCabinetParts`, затем ширина всех деталей с именем
  `Дверь*` заменяется на `c · √2 − 6`, где `c = cornerChamfer(mod)`:
  `chamfer = clamp(paramNum(chamfer, minSide·0.55), minSide·0.25, minSide·0.8)`,
  `minSide = min(width, depth)`;
- `drawer_unit` → `generateDrawerUnitParts` (см. 3.3);
- `cargo` → `generateCabinetParts` с переименованием `Полка*` → `Корзина*`;
- `custom` → `generateCustomParts` (см. 3.4).

Типы `appliance`, `shelf`, `drawer`, `door_swing`, `door_sliding` **не дают
деталей** (их `case` отсутствует).

Опция `options.countertopMaterial` (формат `CountertopMaterialSpec`:
`id`, `thickness`, `sheetSize`) добавляет детали столешниц — см. 3.5; без неё
столешницы не генерируются (совместимость прямых вызовов). Стор проекта
передаёт материал из `settings.countertopMaterialId` (или первый `countertop`).

### 3.3 Тумба с ящиками — `generateDrawerUnitParts`

Внутренняя функция (не экспортируется). Вызывает `generateCabinetParts` с
`doorCount: 0`, `shelfCount: 0` (корпус: 2 боковины, верх/низ, задняя стенка),
затем для каждого ящика `i = 1..count` (`count = max(1, round(drawerCount))`):

- `gap = 3`, `innerH = max(h − 2t, 1)`, `usableH = max(innerH − gap·(count−1), count)`,
  `frontH = usableH / count`;
- `boxW = max(innerW − 26, 50)`, `boxD = max(min(d − 50, 500), 50)`,
  `boxH = max(min(frontH − 30, 140), 40)`, `innerW = max(w − 2t, 1)`;
- `Фасад ящика i`: `max(w − 2, 1) × frontH`, толщина 18, кромка со всех сторон,
  horizontal;
- `Боковина ящика i`: `boxD × boxH`, толщина `t`, кол-во 2, кромка top, horizontal;
- `Задняя стенка ящика i`: `boxW × boxH`, толщина `t`, кол-во 1, кромка top;
- `Дно ящика i`: `boxW × boxD`, толщина
  `backT > 0 ? max(min(backT, 8), 3) : 6`, кол-во 1, horizontal.

### 3.4 Свободный конструктор — `custom.ts`

- `defaultCustomPanels(w, h, d, t = 16, backT = 3)` создаёт 5 панелей:
  `Боковина левая` (`x:0, z:backT, sx:t, sy:h, sz:max(d−backT,1)`),
  `Боковина правая` (`x:max(w−t,0), …`), `Дно` (`x:t, y:0, z:backT,
  sx:max(w−2t,1), sy:t, sz:max(d−backT,1)`), `Крышка` (`y:max(h−t,0), …`),
  `Задняя стенка` (`x:0, y:0, z:0, sx:w, sy:h, sz:backT`).
- `panelToPart(p, materialId)`: ось толщины — наименьший из `sx/sy/sz`
  (`sx ≤ sy && sx ≤ sz` → `x`; иначе `sy ≤ sz` → `y`; иначе `z`). Плоскость:
  - `x` (боковина): `width = sz, height = sy`;
  - `y` (полка): `width = sx, height = sz`;
  - `z` (задняя стенка/фасад): `width = sx, height = sy`;
  `depth = max(thickness, 1)`, `quantity = 1`, кромка выключена,
  `grainDirection = axis === 'y' ? 'horizontal' : 'vertical'`,
  `name = p.name || 'Панель'`.
- `generateCustomParts(mod, materialId)` — `map` панелей `mod.panels ?? []`;
  отсутствие панелей → пустой список.

### 3.5 Столешницы — `countertop.ts`

`engine/cabinet/countertop.ts` строит детали столешниц из той же геометрии,
что и 3D-плиты (`counterRuns.ts` + `COUNTER_TYPES`):

- `splitCountertopLength(length, maxLength)` — равномерно делит длину на
  части, помещающиеся в плиту (`4000/3000 → [2000, 2000]`); неположительные
  длины → `[]`.
- `buildCountertopSlabs(modules, material)`:
  - для каждого ряда `buildCounterRuns` — одна плита `run.width × run.depth`;
  - повёрнутые на 90°/270° модули `COUNTER_TYPES` вне рядов — отдельная плита
    по габариту модуля;
  - длина/глубина режутся до `material.sheetSize` (fallback 3000×600);
  - толщина плиты — `material.thickness`, если положительная, иначе визуальная
    `counterSlabThickness(height)`.
- `generateCountertopParts(modules, material)` → `Part[]` с именами
  `Столешница N`, `width = длина`, `height = глубина`, `depth = толщина`,
  `materialId = material.id`, `quantity = 1`, без кромки, `grainDirection:
  'none'`, `metadata = { kind: 'countertop', moduleIds }`.

`engine/materials/countertop.ts`: `resolveBaseMaterial` / `resolveCountertopMaterial`,
`countertopSlabSizes(materials, selected?)` (уникальные размеры плит каталога и
проекта), `materialIdentity` / `materialMatchesPrice` (совпадение с прайс-буком
по `decorCode`/`name` и толщине), `supplierOptionsForMaterial` (варианты
поставщиков из `/api/prices` + вендор каталога), `supplierPriceFor`.
Материал столешницы никогда не назначается деталям корпуса.

## 4. Визуальные боксы

`engine/cabinet/visuals.ts` — `buildModuleVisuals(mod): VisualBox[]`.

`VisualBox = { x, y, z, width, height, depth, role, rotationY? }` — локальные
координаты (центр габарита), роли: `body` (корпус), `back`, `front`, `handle`,
`steel`, `glass`, `enamel` (техника), `counter` (столешница).

Покрытие по типам (`moduleCoreBoxes` + `counterSlabBox`):

| Тип | Боксы |
|---|---|
| `cabinet`, `base_cabinet`, `wall_cabinet`, `corner_cabinet` | `cabinetBoxes`: боковины, верх/низ, задняя стенка, полки равномерно по внутренней высоте, фасады с ручками. Для `sliding` — два трека с перекрытием `min(40, w/8)`, листья поочерёдно спереди/сзади; для `hinged` — один слой фасадов с зазором 2 мм и ручками у стыка/края. Толщина `t` ограничена `min(param, w/4, h/4, d/4)`. |
| `corner_angled` | `cornerAngledBoxes`: корпус + диагональное полотно с `rotationY` (поворот вокруг Y). |
| `drawer` | `drawerBoxes`: фасад, открытый короб (дно, боковины, зад), ручка сверху. |
| `drawer_unit` | `drawerUnitBoxes`: корпус + стопка фасадов сверху вниз с зазором 3 мм, у каждого ручка сразу за фасадом (важно для анимации). |
| `cargo` | `cargoBoxes`: корпус, фасад с ручкой, корзины. |
| `shelf` | один `body`-бокс по габаритам. |
| `door_swing` | тонкое полотно `front` в габарите + ручка. |
| `door_sliding` | два перекрывающихся полотна на переднем/заднем треке, нижний трек (`handle`), две ручки. |
| `appliance` | `applianceBoxes`: корпус с ролью по `finish` (`white → enamel`, `steel → steel`, `black → glass`), вариации по категории (дверца/панель/мойка и т. п.). |
| `custom` | `customBoxes`: по одному `body`-боксу на каждую `PanelDef` (перевод из локальных координат панели в центр габарита). |
| прочее | один `body`-бокс по габаритам (fallback). |

Столешница: `COUNTER_TYPES = { base_cabinet, corner_cabinet, drawer_unit,
corner_angled }`; `counterSlabBox(mod)` добавляет сверху плиту роли `counter`
(толщина плиты фиксированная, выступ учитывается в габарите модуля).

`visualKey(mod)` — дешёвый ключ инвалидации для `Canvas3D`: конкатенация
`type`, `width x height x depth`, `thickness`, `backThickness`, `shelfCount`,
`doorCount`, `doorType`, `drawerCount`, `chamfer`, `category`, `finish` и
геометрии всех панелей `custom`. По изменению ключа пересобираются меши.

## 5. Структурный движок

`engine/structural.ts`.

- `CARCASS_TYPES = { cabinet, base_cabinet, wall_cabinet, corner_cabinet,
  corner_angled, drawer_unit, cargo }`. `custom` исключён (крепёж нулевой, пока
  соединения панелей не описаны явно).
- `DEFAULT_SHELF_LOAD` (кг/м): `cabinet/base_cabinet/corner_cabinet/corner_angled: 30`,
  `wall_cabinet: 25`, `cargo: 15`; `SHELF_BASE_LOAD = 30`.
- `maxShelfSpan(t)`: `t ≥ 25 → 1100`, `t ≥ 18 → 1000`, иначе `900` мм.
- `maxShelfSpanForLoad(t, q) = round(maxShelfSpan(t) · (30 / max(q, 1))^0.25)`.
- `confirmatsPerJoint(d) = clamp(round(d / 150), 2, 4)`;
  `moduleFastenerPlan.confirmats = 4 · confirmatsPerJoint(depth)` (четыре угла).
- `eccentrics = 4` только для `cabinet` и `cargo`.
- `shelfPins = shelfCount · 4`.
- `wallAnchors` для `wall_cabinet`: `max(4, min(3, max(1, ceil(width / 500))) · 2)`.
- `hinges = doorLeaves · (height > 2000 ? 3 : 2)`, где `doorLeaves = doorCount`
  (для `door_swing` — `max(doorCount, 1)`); для `sliding` — 0.
- `slides`: `drawer_unit` → `max(1, round(drawerCount))`; `cargo` →
  `max(1, round(shelfCount))` (корзина на направляющих).
- Двери/техника/полки без корпуса получают нулевой план (кроме `door_swing` —
  только петли).

Проверки (`structuralIssuesForProject(modules)` → `StructuralIssue[]`):

- `shelf_span`: для корпусных модулей с `shelfCount > 0` и
  `span = width − 2·thickness`; если `span > limit`, где
  `limit = maxShelfSpanForLoad(thickness, load)` (нагрузка —
  `parameters.shelfLoadKgPerMeter` или норматив типа). `severity = 'error'`,
  если `span > limit · 1.3`, иначе `'warning'`.
- `wide_wall_cabinet`: `wall_cabinet` с `width ≥ 1000` — предупреждение о числе
  точек подвеса (`wallAnchorsFor(width)`).

`ShelfCheck` (`shelfCheckForModule`) возвращает `spanMm`, `thicknessMm`,
`loadKgPerMeter`, `limitMm` или `null`.

## 6. Автоподбор фурнитуры

`engine/hardware/selector.ts`:

- `selectHardwareForModule(module, catalog)`:
  - петли: если тип фасадов не `sliding` и (`type === 'door_swing'` или
    `doorCount > 0`) — первая позиция каталога с `category === 'hinge'` и
    `compatibleWith.includes('door_swing')`; `quantity = doorCount ×
    (height > 2000 ? 3 : 2)` (`doorCount` по умолчанию 1 для `door_swing`);
  - направляющие: `drawer`/`cargo` — 1 пара (первая `drawer_slide` с
    `compatibleWith: 'drawer'`); `drawer_unit` — первая подходящая
    `drawer_slide` (с fallback на любую `drawer_slide`), количество
    `max(1, round(drawerCount))`;
  - ножки: `base_cabinet`, `corner_cabinet`, `corner_angled`, `drawer_unit` —
    первая `leg` с `compatibleWith: 'base_cabinet'`, 4 шт.;
  - крепёж: из `moduleFastenerPlan` (`confirmats`/`eccentrics`); для каждой
    позиции каталога `category === 'connector'` с `compatibleWith: module.type`
    количество равно `confirmats`, если артикул содержит `CONF`, иначе
    `eccentrics` (только если > 0).
- `selectAllHardware(modules, catalog)` агрегирует по `article`, сохраняя
  `moduleId`/`moduleName` первой встретившейся позиции.

## 7. Присадка

`engine/boring.ts`.

Константы:

- `SYSTEM_32 = { pitch: 32, firstHole: 37, diameter: 5 }`;
- `HINGE_CUP = { diameter: 35, depth: 12.5, edgeDistance: 20.5, endOffset: 100 }`.

Функции:

- `system32Positions(len, pitch = 32, first = 37)` — позиции `37, 69, …` пока
  `v ≤ len − 37`; при `len < 74` — пусто. Округление до 0.1 мм.
- `hingeCupPositions(doorHeight, n)` — одна петля в середине (`doorHeight / 2`);
  при `n ≥ 2` крайние на `100` мм от верха/низа, остальные равномерно между
  ними, `x = 20.5`, `y` ограничен `[0, doorHeight]`, диаметр 35.
- `classifyPartRole(name)`: содержит «боковин» → `side`; содержит «двер» и не
  содержит «раздвиж» → `door`; иначе `plain`.
- `hingesPerDoorForHeight(h) = h > 2000 ? 3 : 2`.
- `holesForPart(width, height, name)`:
  - `side` — `system32Positions(height)` с `x = 37`, `y = позиция`;
  - `door` — `hingeCupPositions(height, hingesPerDoorForHeight(height))`;
  - `plain` — `[]`.
- `boringMapsForParts(parts)` — одна карта `BoredPart` на имя детали
  (одинаковые имена объединяются, `quantity` суммируется; `partId` — от первой).
- `countBoringHoles(parts) = Σ holesForPart(p).length · p.quantity`.

## 8. Раскрой (nesting)

`engine/nesting/algorithms.ts` содержит `NESTING_ALGORITHMS` — 10 описаний
(`AlgorithmInfo`: id, label, description, bestFor и т. п.) для UI, и
`getAlgorithmInfo(id)`.

Раскрой построен на паттернах Strategy + Registry (`nesting/strategy.ts`,
`nesting/registry.ts`): интерфейс `NestingStrategy { id, nest(input) }`, реестр
`NestingRegistry` (регистрация/поиск/вызов по id) и глобальный
`nestingRegistry` в `nesting/index.ts`. Каждый идентификатор из
`NESTING_ALGORITHMS` зарегистрирован своей стратегией; `nestParts(parts,
sheetWidth, sheetHeight, kerf, algorithm, allowRotation = true)` выбирает
стратегию по id и делегирует `nest` (неизвестный id → ошибка). Новый алгоритм
добавляется `registerNestingStrategy(strategy)` без правок UI и диспетчера.

`finalizeNesting(sheets, totalParts, algorithm)` (`nesting/result.ts`) считает
`utilization` листа = `Σ(w·h) / (sheetWidth·sheetHeight)` (доля 0..1) и
`averageUtilization = Σплощадей деталей / Σплощадей листов · 100` (%); результат
имеет форму `{ sheets: SheetLayout[], totalParts, totalSheets,
averageUtilization, algorithm }`.

**Guillotine (shelf, по умолчанию).** `guillotineNest(parts, sheetWidth,
sheetHeight, kerf = 3, algorithm = 'guillotine', allowRotation = false, sort =
'max-side')` (стратегия `guillotineStrategy` и варианты
`guillotine-bssf-sas`/`guillotine-baf-sas` — сортировка по площади,
`guillotine-bssf-las` — по ширине):

1. Детали разворачиваются по `quantity` (`quantity` копий).
2. Сортировка: `max-side` — по `max(height, width)` по убыванию, `area` — по
   площади, `width` — по ширине (устойчивая).
3. Для каждой детали:
   - поворот применяется только если `allowRotation` и деталь в исходной
     ориентации не помещается на лист (`w > sheetWidth || h > sheetHeight`), а в
     повёрнутой помещается; в остальных случаях ориентация исходная;
   - при переполнении текущей полки по ширине (`x + w > sheetWidth`) — новая
     полка: `x = 0`, `y += shelfHeight + kerf`, `shelfHeight = 0`;
   - при переполнении листа по высоте (`y + h > sheetHeight`) — новый лист
     (предыдущий сохраняется, даже если пуст);
   - деталь ставится в `(x, y)`; `x += w + kerf`;
     `shelfHeight = max(shelfHeight, h)`.
4. `utilization`/`averageUtilization` считаются `finalizeNesting`.

**MaxRects.** `maxRectsNest(input, algorithm, heuristic)` (`nesting/maxRects.ts`;
id `maxrects-bssf`/`maxrects-bl`/`maxrects-baf`/`maxrects-bl sf` → эвристики
`bssf`/`bl`/`baf`/`blsf`): свободные прямоугольники листа расширяются на kerf
(`sheetWidth+kerf × sheetHeight+kerf`); на каждом шаге перебираются оставшиеся
детали, обе ориентации (если `allowRotation`) и свободные прямоугольники,
выбирается лучший кандидат по эвристике (короткая/длинная сторона остатка,
площадь остатка, комбинация), затем из всех пересекающихся свободных зон
вырезается занятый прямоугольник с kerf и вложенные зоны удаляются.
Негабаритная деталь единственная на пустом листе всё равно размещается в (0,0),
чтобы не зациклиться.

**Skyline.** `skylineNest(input, algorithm, heuristic)` (`nesting/skyline.ts`;
id `skyline-bl` — сортировка по площади, `skyline-mwf` — по `max(width,height)`):
лист описывается ступенчатым профилем сегментов `{ x, y, w }`; кандидаты —
левый край каждого сегмента, покрывающий нужную ширину с `y = max` по
сегментам; выбирается минимальный `y`, затем минимальный `x`; после установки
профиль поднимается на высоту детали + kerf (соседние сегменты на одной высоте
сливаются).

Замечания:

- `allowRotation` по умолчанию в `guillotineNest` — `false`, в `nestParts` —
  `true`.
- `kerf` учитывается между деталями по X и между полками по Y в guillotine; в
  MaxRects/Skyline деталь занимает `w+kerf × h+kerf` (крайняя деталь может
  касаться кромки листа).
- Если деталь физически больше листа в обеих ориентациях, она всё равно
  размещается (алгоритмы не отбраковывают негабарит).

`workers/nesting.worker.ts` — отдельная точка входа (сборка
`vite.worker.config.ts`): принимает `{ id, parts, sheetWidth, sheetHeight, kerf,
algorithm?, allowRotation? }`, вызывает `nestParts` (тот же реестр стратегий) и
отвечает `{ id, result }` либо `{ id, error }`. В рантайме UI воркер не
используется.

Серверный `POST /api/nest` (`backend/src/routes/nesting.rs`) решает ту же задачу
упрощённо: сортировка по `height` убыв., при `allow_rotation && w > h` стороны
меняются, shelf-раскладка с `kerf`, `utilization` — процент площади деталей
от площади листов.

## 9. Анимация открытий, коллизии и эргономика

### 9.1 Спецификации открытия — `animation/openings.ts`

- `collectModuleOpenings(mod)` строит `OpeningSpec[]` по визуальным боксам
  (`role === 'front'`):
  - `drawer` — один `drawer`, все боксы модуля, `travel = clamp(depth − 40,
    0, 500)`;
  - `drawer_unit` — по одному `drawer` на фасад: полотно + следующая за ним
    ручка; `key = <moduleId>#<index>`; тот же ход;
  - `cargo` — один `drawer` («Карго»): все боксы начиная с первого фасада;
  - `door_sliding` — `sliding`: наиболее удалённое по Z полотно + ручки на его
    стороне; `travel = w/2 − overlap/2`, `overlap = clamp(min(40, w/8), 0)` (как
    минимум 0);
  - `door_swing` — `hinge`, `hingeSide = -1`, `maxAngleDeg = hingeAngle`;
  - `cabinet/base_cabinet/wall_cabinet/corner_cabinet/corner_angled`:
    - `doorTypeOf === 'sliding'` → один `sliding` (передняя створка + ручка),
      `key = <id>#0`;
    - иначе — по одному `hinge` на каждый фасад; для парных дверей сторона
      чередуется (`i % 2 === 1` → `+1`, иначе `-1`), подпись «Дверь N»;
  - прочие типы (техника, полки, `custom`) — `[]`.
- `collectOpenings(modules)` — объединение по всем модулям.
- `applyOpening(boxes, spec, open)` — чистая функция; `open` зажимается в
  `[0, 1]`, при `0` возвращает копии исходных боксов:
  - `hinge`: поворот вокруг вертикальной оси на ребре панели (`side * angle *
    open`, радианы), ось петли — `x = panel.x + side·(width/2)·cos(baseRot)`,
    `z = panel.z − side·(width/2)·sin(baseRot)`; всем `boxIndexes` добавляется
    `rotationY = baseRot + theta` и поворачиваются `x/z` вокруг оси;
  - `sliding`: `x += travel`; `drawer`: `z += travel` (для всех `boxIndexes`).

### 9.2 Пружина — `animation/spring.ts`

- Состояние `{ value, velocity }`, доля 0..1.
- `DEFAULT_SPRING = { stiffness: 140, damping: 18, precision: 0.0008,
  restitution: 0.2 }`.
- `stepSpring(state, target, dt, config)`: полунеявный Эйлер,
  `dt = clamp(dt, 0, 0.05)`, `target` зажимается в `[0, 1]`. При
  `|dx| < precision && |velocity| < precision` — прилипание к цели. При выходе
  за 0/1 — клэмп и отскок `velocity = -velocity · restitution`. Возвращает
  `true`, если что-то изменилось.
- `stepSprings(states, targets, dt, config)` — шаг для всех ключей; отсутствующая
  цель = 0 (закрытие).

В `Canvas3D.vue` интеграция идёт подшагами не более 1/60 с при общем
ограничении кадра `dt ≤ 0.1 с`.

### 9.3 Коллизии — `animation/collision.ts`

- В плане элементы — OBB (`Box2D { cx, cz, hw, hd, angle }`), пересечение
  проверяется SAT-тестом (`obbOverlapDepth` возвращает глубину
  взаимопроникновения в мм или 0).
- По высоте проверяется пересечение интервалов `[minY, maxY]`
  (`elementOverlapDepth`).
- `collectStaticElements(modules)` — элементы всех модулей в закрытом состоянии;
  `collectMovedElements(modules, openValues)` — открытые подвижные элементы
  (с учётом `openValues` по ключам `OpeningSpec`).
- `findCollisions(moved, statics)` возвращает пары `{ aKey, bKey, aLabel,
  bLabel, depthMm }`; коллизии между двумя движущимися элементами не ищутся
  (только moved ↔ static).

### 9.4 Эргономика — `ergonomics.ts`

`checkErgonomics(modules, openValues = {})` возвращает `ErgonomicsIssue[]`:

- **Рабочая поверхность:** для `base_cabinet`, `corner_cabinet`, `drawer_unit`,
  `corner_angled`: `top = position.y + height`, норма `WORKTOP_MIN_MM = 850` ..
  `WORKTOP_MAX_MM = 910` мм; отклонение → `warning` (`worktop:<id>`).
- **Проходы:** только ряды с `position.y ≤ 150` из `ROW_TYPES` (`cabinet`,
  `base_cabinet`, `wall_cabinet`, `corner_cabinet`, `corner_angled`, `drawer`,
  `drawer_unit`, `cargo`). Фронт — `round(sin(ry)), round(cos(ry))`.
  Проверяются только пары встречных фронтов (скалярное произведение < −0.99)
  и только ортогональные оси (повороты, кратные 90°); при перекрытии по
  перпендикулярной оси и положительном зазоре `< PASSAGE_MIN_MM = 900` →
  `warning` (`passage:<id1>:<id2>`).
- **Коллизии:** через `findCollisions` при текущих `openValues`; уровень
  `error`, id `collision:<aKey>|<bKey>`.

## 10. Смета и цены

### 10.1 Сборка запроса — `pricing/quote.ts`

`buildQuoteRequest(project)`:

- **Материалы:** детали группируются по `materialId`; для каждой группы:
  - `article = material.decorCode ?? null`, `name = material.name ?? materialId`,
    `thickness_mm = material.thickness ?? null`;
  - `sheets = sheetsNeeded(list, material, settings.sawKerf)` — число листов из
    `guillotineNest(..., allowRotation` по умолчанию `false)`;
    размер листа — `material.sheetSize` либо `DEFAULT_SHEET_SIZE = 2800×2070`.
- **Фурнитура:** `selectAllHardware(modules, hardware)` агрегируется по
  категории (`category → Σ quantity`).
- **Техника:** `collectProjectAppliances(modules)` считает модули
  `type === 'appliance'` с непустым `parameters.applianceId`; каждая модель
  добавляется строкой hardware с `category = "appliance:<modelId>"`.
- **Услуги:**
  - `cutting_m2 = round2(Σ(width·height·quantity) / 1e6)`;
  - `edge_banding_m = round2(Σ((top?width:0)+(bottom?width:0)+(left?height:0)+
    (right?height:0))·quantity / 1000)`;
  - `boring_holes = countBoringHoles(parts)` (целое).
- **Курсы:** `ratesToBynMultipliers(exchangeRates)`: `{ BYN: 1 }` и
  `1 / exchangeRates[code]` для остальных положительных конечных курсов.

`ratesToBynMultipliers` — ключевой инвариант: в `Project.exchangeRates` курсы
хранятся как «единиц валюты за 1 BYN», а бэкенд ожидает множители «BYN за 1
единицу валюты», поэтому фронт передаёт обратные величины.

### 10.2 Бэкенд — `backend/src/pricing.rs`

`calculate_quote(req, book)` — чистая функция:

- `round2`: округление до 2 знаков; `-0.0` → `0.0`;
- `normalize(s) = s.trim().to_lowercase()`;
- `rate_to_byn(rates, currency)`: ищет валюту как есть (без нормализации
  регистра); отсутствующая или `≤ 0` → `1.0`;
- материалы: `identity_ok`: при заданном `article` — совпадение `article`
  (case-insensitive/trim); иначе точное совпадение `name`; если задан
  `thickness_mm` — `|p.thickness_mm − t| < 0.01`;
- фурнитура и техника: `normalize(category) == normalize(line.category)`;
- услуги: строки `cutting` (`m2`, `cutting_m2`), `edge_banding` (`m`, `m`),
  `boring` (`hole`, `boring_holes`); `quantity ≤ 0` отбрасываются;
- `price_byn = round2(price · rate_to_byn)`, `total = round2(price_byn · qty)`;
- в каждой строке `is_best = true` у варианта с минимальным `price_byn`
  (при равенстве — первый); `best_total` строки — сумма `total` лучших
  вариантов (0 при отсутствии совпадений); общий `best_total` — сумма всех
  строк; валюта ответа всегда `BYN`.

### 10.3 Локальный fallback — `localQuote(project, serviceRates)`

Возвращает `QuoteResponseDto` той же формы:

- материалы: цена `material.pricePerSheet` в `material.priceCurrency`
  пересчитывается в BYN через `ratesToBynMultipliers`; один вариант с
  `supplier_id = material.supplierId ?? 'project'`, `is_best: true`;
- фурнитура: по категориям из `selectAllHardware`; варианты по `supplier_id =
  item.brand || item.id`; дубликаты поставщика схлопываются до минимального
  `total`; лучший отмечается;
- техника: для каждой `applianceId` ищется `applianceById` (встроенная или
  импортированная модель); варианты — предложения магазинов (`storeId`/`storeName`/
  `price` BYN); если модели нет в реестре — строка пропускается;
- услуги: `cutting`, `edge_banding`, `boring` со ставками `serviceRates`
  (`supplier_id: 'local'`, валюта BYN), строки с `quantity ≤ 0` отбрасываются.

Стор `pricing` вызывает `pricingApi.quote`; при любой ошибке (сеть/5xx/4xx)
переходит на `localQuote` и выставляет `usingLocalFallback = true`.

### 10.4 Выбор поставщика и итоги

- `materialSelectionKey(article, name) = article?.trim() || name.trim()` и
  `materialRowKey(row)` — ключ выбора в `PurchaseVariants.materials`; для
  фурнитуры ключ — `category`, для услуг — `service`. Выбор поставщика
  столешницы в панели материалов пишется тем же ключом (`decorCode`/`name`).
- `rowTotalWithSelection(variants, bestTotal, selectedSupplierId)` — сумма
  выбранного поставщика или `bestTotal`, если выбор пуст/не найден.
- `quoteTotals(quote, selection)` → `{ best, selected }` (сумма по всем строкам).
- `currency.ts`: `CURRENCIES`, `DEFAULT_EXCHANGE_RATES = { BYN: 1, RUB: 27,
  USD: 0.33, EUR: 0.3 }`, `sanitizeCurrency`, `sanitizeExchangeRates`,
  `convertAmount(amount, from, to)` (через BYN: `amount / rate[from] *
  rate[to]`), `formatPrice`.
- `suppliers.ts`: `DEFAULT_SUPPLIERS`, `getSupplier(id)`,
  `supplierCurrency(supplierId)` — валюта по умолчанию для поставщика.

## 11. Каталог техники и импорт

### 11.1 Каталог — `appliances/catalog.ts`

- 5 категорий (`APPLIANCE_CATEGORIES`): `fridge`, `oven`, `hob`, `microwave`,
  `sink`; элевации `APPLIANCE_ELEVATION`: `0`, `750`, `850`, `1350`, `650` мм.
- `APPLIANCE_CATALOG` — 15 моделей (по 3 на категорию), у каждой два
  предложения магазинов (`5element`, `21vek`) в BYN.
- Lookup-хелперы (`applianceById`, `appliancesByCategory`) подмешивают
  импортированные модели из `imported.ts`; `applianceBestOffer` — минимальная
  цена, `appliancePrice` — её значение или 0.
- `applianceCategoryKey(id) = "appliance:" + id`, `applianceIdFromCategory`,
  `applianceCategoryMeta`, `applianceLabelFromCategory`.
- `applianceToModule(model, existing)`: позиция `x = rightEdge + width/2`
  (`rightEdge = max(x + width/2)` по существующим модулям, 0 если нет), `y =
  APPLIANCE_ELEVATION[category]`, `z = 0`; параметры `category`, `applianceId`,
  `brand`, `modelCode`, `finish`, `price` (лучшее предложение или 0),
  `currency: 'BYN'`, `powerW` (или 0).

### 11.2 Импорт — `appliances/import.ts`

Чистый парсер HTML (без DOM):

1. `detectStoreId(url)` — хост из `STORE_HOSTS` (`5element.by`,
   `www.5element.by`, `21vek.by`, `www.21vek.by`); иначе `ImportError`.
2. `extractJsonLdBlocks(html)` — regex по `<script type="application/ld+json">`;
   `parseJsonLdBlocks` пропускает битый JSON; `findProductNode` рекурсивно ищет
   узел с `@type`, содержащим `Product` (объект, массив, `@graph`).
3. Извлекает `name`, `brand` (строка/объект/массив), `sku`/`productID`/`mpn`,
   `model`, `description`; `idKey = sanitize(sku || modelCode || slugFromUrl)`,
   `id = "import:<store>:<idKey>"`. Пустое название или отсутствие `idKey` →
   `ImportError`.
4. Категория и отделка — по тексту `name + description (+ url)`:
   `inferCategory` (fridge/oven/hob/microwave/sink, по ключевым словам) и
   `inferFinish` (white/steel/black); по умолчанию — `oven` / `steel`
   (см. функции).
5. Габариты: `additionalProperty` → HTML-таблица (`dimensionsFromHtmlTable`) →
   `defaultDimensions(category)`. `parseDimensionValue` понимает см/мм/м;
   `parsePriceValue` — числа и строки с пробелами/запятой, невалидное → 0.
6. `offersFromProduct`: предложение текущего магазина с ценой из `offers`
   (`price`, `lowPrice`, массивы, `AggregateOffer`); при отсутствии цены
   список предложений может быть пустым.
7. `metaFallback(html)` — `og:title`/`og:description` и `<title>` как
   вспомогательные чистые функции.

## 12. Экспорт и представление

### 12.1 Файлы — `engine/export/*`

- `exportPartsCSV(parts, materialName)`: разделитель `;`, строки через `\r\n`,
  UTF-8 BOM. Колонки: `№;Наименование;Материал;Длина (мм);Ширина (мм);Толщина
  (мм);Кол-во;Кромка`; кромка — буквы `В/П/Н/Л` по флагам top/right/bottom/left.
- `exportDXF(parts)`: DXF R12 (`HEADER` + `ENTITIES`), каждая деталь —
  замкнутая `POLYLINE` из 4 `VERTEX` в слое `PARTS`, прямоугольник
  `[offsetX, 0]..[offsetX+width, height]`, шаг между деталями 10 мм, `\r\n`.
- `exportHardwareCSV(hardware, currency)`: BOM, `;`, `\r\n`; колонки `№,
  Наименование, Бренд, Артикул, Кол-во, Цена (<currency>), Сумма (<currency>)`;
  сумма — `price · quantity` с `toFixed(2)`; пустая цена выводится пустой.
- `exportProjectJSON(project)` — `JSON.stringify(project, null, 2)`.
- `buildExportScene(modules)` — Three.js-сцена из `BoxGeometry(width/1000,
  height/1000, depth/1000)` в метрах, цвет `#D4A574`, `roughness 0.6`,
  `metalness 0.1`; позиция Y — `height/2000 + y/1000`; `rotation.y` из
  градусов. `exportGLB(modules)` — `GLTFExporter.parseAsync({ binary: true })`
  с освобождением геометрий/материалов в `finally`.
- `buildInstructionPages(modules)` — по странице `{ module, svg: assemblySvg(m) }`
  на модуль. `exportInstructionPdf(modules, projectName)` — canvas 1240×1754
  (A4 @ ~150 dpi), шапка (имя модуля, проект, габариты), SVG растеризуется
  через `Image`/`data:` URL, PNG → jsPDF A4; имя файла
  `instruction-<очищенное имя>.pdf`.

### 12.2 Схемы сборки и SVG-карты

- `assembly.ts` — `assemblySvg(mod, { explode = 140, margin = 90 })`:
  изометрическая разнесённая схема (углы 30°), панели как три видимые грани
  короба; для `custom` панели берутся из `PanelDef`, для прочих корпусных
  строятся из габаритов (`Боковина ×2`, `Дно`, `Крышка`, `Задняя стенка`,
  `Полка N`); порядок отрисовки — по возрастанию `x0+y0+z0`; значки крепежа
  по `moduleFastenerPlan`; экспорт в SVG/PNG — `utils/svgExport.ts`.
- `viz/svg.ts`:
  - `sheetMapSvg(sheets, opts)` — карта раскроя: листы с деталями (координаты
    `x,y` из `SheetLayout`), подписи/легенда, настраиваемые цвета/масштаб
    (`SvgMapOptions`);
  - `boringMapSvg(parts, opts)` — карты присадки по `BoredPart[]` с точками
    отверстий Ø5/Ø35.
  Обе функции возвращают SVG-строку (чистые).

### 12.3 2D-проекции и снап

- `plan/projection.ts`: `PlanViewMode = 'plan' | 'facade' | 'section'`;
  `projectModule(m, mode)` → `ProjectedRect { cx, cy, width, height, angle }`:
  - `plan`: X → вправо, Z → вниз, сохраняется `rotation.y` (угол в градусах);
  - `facade`: X → вправо, Y (элевация) → вверх (экранный Y инвертирован);
    для повёрнутого вокруг Y модуля ширина силуэта — `w·|cos| + d·|sin|`,
    высота — `height`;
  - `section`: Z → вправо, Y → вверх.
  Дополнительно: `unprojectPosition`, `viewBounds` для обратного перевода и
  границ вида.
- `snap.ts`: `MAGNET_THRESHOLD = 50` мм; `magnetSnap(dragged, others, { axes,
  threshold })` по осям X/Y/Z ищет минимальный сдвиг среди якорей (края +
  центр) к целям (края/центр других модулей + плоскости `x=0`, `y=0`, `z=0` —
  стена/пол). Для оси X цели соседей: `x ± width/2`, `x`; для Y: `y`,
  `y + height`, `y + height/2`; для Z: `z ± depth/2`, `z`. Возвращает новые
  координаты и флаги `snapped{x,y,z}`; если магнит не сработал, вызывающий код
  применяет сетку.

### 12.4 Рендер

- `render/photoreal.ts`: `pbrParamsForRole(role, material?) → PbrParams
  { color, roughness, metalness, textured }`:
  - `handle`: `0xC6CBD1`, roughness 0.18, metalness 1.0, без текстуры;
  - `steel`: цвет материала/`0xB8BEC4`, roughness 0.22, metalness 1.0;
  - `glass`: `0x1A1D21`, roughness 0.04, metalness 0.1;
  - `enamel`: `0xF2F1EC`, roughness 0.28, metalness 0.04;
  - `counter`: `0x7E8590`, roughness 0.25, metalness 0.05;
  - `front`: цвет материала/`0xE3BE96`, roughness `min(0.55,
    facadeRoughness(material))`, metalness 0.02, `textured: true`;
  - `back`: `0xBC8F5E`, roughness 0.82, metalness 0, без текстуры;
  - `body`: `0xD4A574`, roughness 0.72, metalness 0.02, `textured: true`.
  - `facadeRoughness`: `acrylic 0.08`, `glass 0.05`, `mdf 0.45`, иначе `0.6`.
  - `materialForRole(materials, role, defaultMaterialId, countertopMaterialId?)`
    выбирает материал: фасад — выбранный фасадный (`acrylic`/`glass`/`mdf`)
    либо первый фасадный, иначе листовой; корпус/спинка — выбранный ЛДСП либо
    первый ЛДСП; столешница — `countertopMaterialId`/первый `countertop`;
    `handle/steel/glass/enamel` — `undefined` (собственные материалы).
  - `defaultInteriorTheme()`: `wall 0xF1EDE4`, `floor 0xB08968`,
    `windowLight 0xFFF6E0`, `sunIntensity 1.6`.
- `render/textures.ts` — процедурные canvas-текстуры (ЛДСП, паркет, плитка);
- `render/mode.ts` — `RenderModeStrategy` и `RenderModeRegistry`: `solid`
  (фон `0xF8FAFC`, без окружения/постобработки/закруглений, видны сетка/оси/
  рёбра/пол) и `photoreal` (фон `0xEEE8DD`, окружение `RoomEnvironment` через
  PMREM с интенсивностью 0.65, физические материалы, закруглённые панели,
  интерьер); `getRenderModeStrategy(unknown)` трактует неизвестный режим как
  `photoreal`.
- `render/postprocessing.ts`, `render/postprocessors.ts` — `PostprocessorDefinition`
  и `PostprocessorRegistry` (порядок `order`, фильтр по `modes`); зарегистрирован
  `gtao` (`GTAOPass`, только `photoreal`, blend 0.55, MSAA-таргет `samples: 4`,
  fallback на прямой рендер при недоступности контекста).
- `Canvas3D.vue` — рендер по требованию, режимы `solid`/`photoreal` выбираются
  стратегией, постобработка — реестром; ACES-тонмаппинг, `EffectComposer` +
  `GTAOPass` с MSAA-таргетом и fallback на прямой рендер при недоступности,
  закруглённые панели `RoundedBoxGeometry`.

### 12.5 Помещение, свет и декор — `room/room.ts`, `decor/catalog.ts`

- `RoomConfig` и `ROOM_LIMITS` (ширина/глубина 1500–20000 мм, высота 2200–6000 мм):
  стены, пол (`parquet|tile|concrete`), освещение (`day|evening`), потолок,
  проёмы `RoomOpening { wall, offset, width, height, sill }`, светильники
  `RoomLight { kind: 'ceiling'|'spot'|'led', x, z, y?, intensity? }`.
- `lightingRig(mode)` возвращает параметры окружения/солнца/искусственного
  света для рендера; `fitRoomToModules(modules, room)` расширяет габариты под
  мебель с запасом; `placeModuleAtWall(module, room, wall)` ставит модуль
  вплотную к стене с нужным поворотом вокруг Y; `wallLength(room, wall)`.
- `DECOR_CATALOG` — визуальные предметы (растения, посуда, ковёр и т. п.);
  `decorModel(kind)`/`isDecorKind` используются санитайзером и `Canvas3D`.
  Декор не попадает в детали, присадку, раскрой и смету.

### 12.6 Мастера-сценарии — `wizards/scenarios.ts`

- `SCENARIOS`: `kitchen-wall` («Кухня по стене» — ряд напольных и навесных
  модулей) и `wardrobe-niche` («Гардероб в нишу» — шкафы во всю высоту).
- `buildScenario(id, { wall, room, presetOf })` возвращает список
  `ScenarioModule` (тип, позиция, габариты, параметры) с центрированием по
  стене и ограничением по длине стены/высоте комнаты; UI добавляет их одним
  `addModulesBatch` (один шаг undo).

### 12.7 Производственная документация — `export/*`, `viz/*`

- **Чертежи**: `viz/drawings.ts` — `partDrawingSvg(part, opts)` (контур,
  размерные линии, кромка, отверстия присадки Ø5/Ø35, штамп),
  `drawingsIndexSvg(parts)`, `partToBoredPart(part)`; `export/drawingsPdf.ts` —
  `buildDrawingPages`, `buildIndexSvg`, `exportDrawingsPdf` (титульная
  спецификация + страница A4 на позицию через canvas/`jsPDF`).
- **ЧПУ**: `export/gcode.ts` — `GCODE_POSTS` (`grbl`, `mach3`, `linuxcnc`),
  `resolveGcodeOptions`, `generateGcode(parts, holes, opts)` (замкнутый контур
  с заходом/отходом через безопасную Z, отверстия присадки с инверсией Y от
  высоты детали, раскладка по X с зазором `gap`, шапка/футер поста),
  `simulateGcode(text)` (режущие/быстрые ходы, оценка времени, поле обработки),
  `gcodeFilename(name)` (юникод-слаг). Вкладка «ЧПУ (G-code)» в `NestingView` и
  карточка в `ExportView`.
- **КП**: `export/proposalPdf.ts` — `buildProposalDocument` (секции
  «Материалы», «Фурнитура и техника», «Услуги производства» из сметы) и
  `exportProposalPdf` (PDF в валюте проекта, кириллица через canvas-страницы).
- **Презентация**: `export/presentationPdf.ts` — `buildPresentationDocument`
  (обложка со снимком, план, спецификация, смета) и `exportPresentationPdf`;
  `viz/planSvg.ts` — `planSvg(modules, room, opts)` (проёмы, мебель, габариты).
- Общие хелперы PDF — `export/pdfHelpers.ts` (`safeFileName`, растеризация SVG
  и текста на A4-canvas, добавление страниц в jsPDF).

### 12.8 Визуализация — `Canvas3D.vue`, `stores/renderPrefs.ts`

- Настройки рендера: `toneMapping` (`aces|reinhard|linear|none`), `bloom`,
  `wireframe`, `showGrid`, слои `showRoom`/`showAppliances`/`showDecor`,
  `resolution` (`auto|1x|2x`); persist в `localStorage`.
- Режим «Полёт» (`setNavigation('walk')`): камера на высоте глаз, WASD/стрелки
  и Shift, обзор мышью; для тача доступен экранный D-pad (`setWalkMove`).
- Линейка (`setRulerActive`): выбор двух точек на сцене, расстояние в мм.
- `screenshot()` (PNG), `panorama()` (equirectangular PNG 2048×1024),
  `recordVideo(seconds)` (WebM MediaRecorder).

## 13. Материалы — `materials/catalog.ts`

- `MATERIAL_SECTIONS`: `ldsp` (ЛДСП), `mdf` (МДФ), `facade` (Фасады), `edge`
  (Кромка), `countertop` (Столешницы).
- `MATERIAL_CATALOG` — `CatalogEntry[] { section, material }`, цены в валюте
  поставщика (`supplierCurrency(vendor.toLowerCase())`), размер листа 2800×2070
  для листовых; поставщики — EGGER, Kronospan, Lamarty, Swisspan, а для
  столешниц — также Caesarstone, Laplamell и др.; у столешниц заданы
  `supplierId` и артикул `decorCode` для сопоставления с прайс-буком.
- `catalogBySection(section)` возвращает `Material[]` раздела; добавление
  материала в проект (копирование) выполняет UI/стор, каталог сам не мутирует
  `project.materials`.

## 14. Инварианты и правила развития

1. **Чистота расчётов.** Новые алгоритмы в `engine/**` пишутся без сети и
   Vue-реактивности; DOM допустим только в явных браузерных адаптерах
   (`glb`, `instructionPdf`, `textures`, `imported`).
2. **Обратная совместимость проектов.** Модули/детали старых проектов должны
   читаться через `paramNum`/`sanitizeProject`; новые поля параметров — с
   дефолтами.
3. **Имена деталей — контракт.** Присадка (`classifyPartRole`) и смета зависят
   от имён `Боковина`, `Дверь …`, `Полка …`, `Дверь …` без «раздвиж».
   Переименование деталей требует синхронного обновления `boring.ts` и тестов.
4. **Единые формулы раскроя.** `sheetsNeeded` в смете использует
   `guillotineNest`; UI раскроя по умолчанию вызывает тот же `guillotine` через
   `nestParts`, а выбор другой зарегистрированной стратегии меняет только
   карту раскроя UI (не смету). Размер листа и kerf должны совпадать.
5. **Курсы валют.** На фронтенде — units per BYN, в запросе к бэкенду —
   множители BYN (обратные); не смешивать направления.
6. **Смета-контракт.** `localQuote` и бэкенд обязаны возвращать совместимый
   `QuoteResponseDto` (одни и те же поля, `currency: 'BYN'`, `is_best`).
7. **Парсер импорта.** Хосты магазинов валидируются и на бэкенде (SSRF), и во
   фронтенд-парсере; при добавлении магазина обновляются оба списка и тесты.
8. **Упрощения MVP** (см. ARCHITECTURE.md, раздел 7) должны быть явно
   отражены в тестах: не «исправлять» поведение без обновления документации и
   тестов, фиксирующих текущий контракт.
