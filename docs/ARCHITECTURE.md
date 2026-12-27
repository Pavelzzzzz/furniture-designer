# Архитектура

Документ фиксирует фактическую архитектуру репозитория: границы модулей,
потоки данных, взаимодействие фронтенда и бэкенда, а также принятые
упрощения. Связанные документы:

- [DATA_MODEL.md](./DATA_MODEL.md) — модель проекта, локальное хранилище и схема БД.
- [API.md](./API.md) — HTTP-контракты бэкенда и правила интеграции.
- [ENGINE_SPEC.md](./ENGINE_SPEC.md) — алгоритмы движка (детали, раскрой, присадка, смета, экспорт).
- [TESTING.md](./TESTING.md) — стратегия, команды и инфраструктура тестов.
- [SPEC.md](../SPEC.md) — исходное техническое задание.

## 1. Принципы

1. **Backend-first для данных.** Каталоги (база знаний) и проекты живут на
   сервере (Rust/axum + PostgreSQL). Фронтенд кэширует статику PWA, локального
   fallback каталогов и сметы в рантайме нет: смета считается только бэкендом
   (`POST /api/quote`). Без логина проект живёт только в памяти вкладки.
2. **Чистое ядро.** Вся предметная логика вынесена в `apps/web/src/engine/**` —
   TypeScript-модули без Vue-реактивности и, как правило, без DOM. Это позволяет
   тестировать их в Vitest в окружении `node`. Исключения — браузерные адаптеры
   (GLB через Three.js, PDF через canvas + jsPDF, localStorage-реестр импорта).
3. **Тонкий UI.** Vue-компоненты и представления (`views`, `components/layout`)
   отвечают за отображение и ввод; состояние держат Pinia-сторы, вычисления —
   движок.
4. **Облако с автосейвом.** Бэкенд Rust/axum + PostgreSQL даёт аккаунты,
   прайс-бук/смету, каталоги базы знаний и прокси импорта техники. При
   авторизации проект автоматически сохраняется в облако (`stores/cloud.ts` —
   `scheduleAutosave`, debounce); ручные save/load/delete тоже доступны.
5. **Один SPA-контейнер.** В production SPA раздаётся nginx; `/api/` проксируется
   на сервис бэкенда (same-origin, без CORS по умолчанию).

## 2. Компоненты системы

```mermaid
flowchart LR
  subgraph Browser[Браузер]
    UI[Vue 3 SPA<br/>views + components]
    Stores[Pinia stores<br/>project/, kb, pricing, standards,<br/>cloud, appliances, animation, ui]
    Engine[engine/**<br/>чистые расчёты]
    LS[(localStorage)]
    PWA[Service Worker<br/>vite-plugin-pwa]
    Worker[Web Worker<br/>nesting.worker]
    UI --> Stores
    UI --> Engine
    Stores --> Engine
    Stores --> LS
    Engine --> LS
    UI -.опционально.-> Worker
  end

  subgraph Server[Сервер]
    Nginx[nginx<br/>SPA + /api proxy + security headers]
    Backend[Rust axum<br/>auth, projects, pricing, quote,<br/>import proxy, nest/export]
    DB[(PostgreSQL 16/17<br/>sqlx migrations)]
    Nginx --> Backend
    Backend --> DB
  end

  UI -- fetch /api --> Nginx
  Backend -- HTTPS --> Google[Google OAuth2 / userinfo]
  Backend -- SMTP/TLS --> Mail[SMTP relay]
  Backend -- whitelisted fetch --> Shops[5element.by / 21vek.by]
```

- **`apps/web`** — Vue 3 + TypeScript + Vite, Pinia, Vue Router, fabric.js 6
  (2D-виды), Three.js 0.169 (3D-сцена; TresJS остаётся в зависимостях, но
  `Canvas3D.vue` работает напрямую с Three.js), `vite-plugin-pwa`, jsPDF;
  экспорт CSV/DXF — собственные модули `engine/export` (без внешних библиотек).
- **`backend/`** — Rust (edition 2021), axum 0.7, sqlx 0.8 (PostgreSQL),
  jsonwebtoken (HS256), argon2, reqwest (rustls), lettre (rustls).
- **`deploy/`** — манифест k3s, скрипты деплоя, systemd-юниты, шаблон `.env`.
- **`benchmarks/`** — Python-исследование алгоритмов раскроя (не участвует в рантайме).
- **`.github/workflows/ci.yml`** — CI: frontend, e2e, backend и сборка Docker-образов.

## 3. Структура фронтенда

```
apps/web/src/
├── main.ts                 # создание приложения, Pinia, router, стили
├── App.vue                 # каркас, глобальные горячие клавиши, ToastContainer
├── router/index.ts         # /, /nesting, /hardware, /export, /settings, /community, /welcome/*
├── seo/meta.ts             # SEO-мета маршрутов: title, description, OG/Twitter, canonical, robots
├── views/                  # EditorView, NestingView, HardwareView, ExportView, SettingsView,
│                           #   CommunityView, LandingView, AdminView
├── components/
│   ├── layout/             # Sidebar, Canvas3D, Plan2D, панели вкладок, модалки, AppHeader, Toolbar
│   └── feedback/           # ToastContainer
├── stores/                 # Pinia: project/ (срезы history/modules/selection), kb, pricing,
│                           #   standards, cloud, appliances, animation, ui, community, renderPrefs
├── i18n/                  # vue-i18n: синглтон, обёртка t(), SUPPORTED_LOCALES;
│                           #   locales/{ru,en}.ts — генерируемые словари (паритет ключей в unit-тесте)
├── engine/
│   ├── model/project.ts    # чистая доменная модель Project/Module/Material/Part, дефолты, sanitize
│   ├── catalog/            # порт CatalogProvider + адаптеры kbBackend/staticFixtures
│   ├── standards/          # порт StandardsProvider (нормы конструктива/эргономики) + адаптеры
│   ├── cabinet/            # пресеты, генератор деталей, custom-панели, визуалы
│   ├── hardware/           # автоподбор фурнитуры
│   ├── nesting/            # реестр стратегий и алгоритмы раскроя (guillotine/MaxRects/Skyline)
│   ├── boring.ts           # присадка (32-я система, чашки петель)
│   ├── structural.ts       # план крепежа, нормы полок, замечания
│   ├── ergonomics.ts       # рабочая поверхность, проходы, коллизии
│   ├── animation/          # спецификации открытия, коллизии OBB, пружина
│   ├── appliances/         # каталог техники, парсер импорта, реестр, модуль
│   ├── materials/          # каталог материалов
│   ├── pricing/            # валюты, поставщики, DTO и локальная смета
│   ├── room/               # RoomConfig, свет, проёмы, привязка/подгонка комнаты
│   ├── decor/              # каталог декора и типы DecorItem
│   ├── wizards/            # мастера-сценарии «Кухня по стене»/«Гардероб в нишу»
│   ├── export/             # CSV/DXF/JSON, GLB, PDF-инструкция/чертежи/КП/презентация, G-code ЧПУ
│   ├── render/             # стратегии режимов, реестр постобработки, PBR-параметры, текстуры
│   ├── plan/               # проекция модулей в план/фасад/разрез
│   ├── viz/                # SVG-карты раскроя/присадки, чертежи деталей, план помещения
│   ├── assembly.ts         # изометрические схемы сборки (SVG)
│   ├── snap.ts             # магнитный снап
│   └── cloud/              # fetch-клиенты API, прайса, импорта, OAuth-фрагмента
├── workers/nesting.worker.ts
├── utils/                  # params.ts (приведение параметров), svgExport.ts
├── styles/
└── **/*.test.ts            # unit/component-тесты рядом с кодом
```

Алиасы путей (`vite.config.ts`, `vitest.config.ts`, `tsconfig.json`):
`@` → `src`, `@engine` → `src/engine`, `@stores` → `src/stores`,
`@components` → `src/components`, `@composables` → `src/composables`
(директория `composables` пока пуста).

### 3.1 Точка входа и маршрутизация

- `main.ts` создаёт приложение, подключает Pinia и router, вызывает `loadFromStorage()`.
- `router/index.ts` — маршруты с ленивой загрузкой:
  - `/` — `EditorView` (3D/2D-редактор и сайдбар);
  - `/nesting` — `NestingView` (производственные карты: раскрой, присадка, чертежи, ЧПУ);
  - `/hardware` — `HardwareView` (сводная ведомость фурнитуры по брендам);
  - `/export` — `ExportView` (смета, экспорт файлов, PDF-инструкция, КП, G-code);
  - `/settings` — `SettingsView` (валюта, курсы, ставки услуг, материалы, облако, сообщество);
  - `/community` — `CommunityView` (публичная галерея с поиском, сортировкой и лайками);
  - `/welcome` и `/welcome/:slug` — `LandingView` (лендинг и SEO-страницы `kitchen|wardrobe|nesting|quote`);
  - `/admin` — `AdminView` (CRUD базы знаний для администраторов).
- `App.vue` держит `AppHeader`, `ToastContainer`, `AssemblyModal` и глобальные
  горячие клавиши: `Ctrl/Cmd+Z`, `Shift+Ctrl/Cmd+Z`, `Ctrl/Cmd+Y`,
  стрелки (сдвиг выбранного модуля; `Shift` — мелкий шаг), `Delete`.
  Ввод в `input/textarea/select/contenteditable` игнорируется.
- `seo/meta.ts` — SEO-мета страниц: `buildSeoMeta(route)` по имени маршрута и
  текущей локали (тексты `seo.pages.*`, страницы решений — `landing.pages.*`),
  `applySeoMeta` обновляет `<title>`, `description`, `robots`, `og:*`,
  `twitter:*` и `link[rel=canonical]` без дублей, `installSeoMeta(router)`
  вызывается в `main.ts` до `app.use(router)` и слушает `afterEach` и смену
  локали; `LANDING_PAGE_SLUGS` — общий список slug'ов для лендинга и меты.
- В `App.vue` при старте разбирается OAuth-фрагмент (`#oauth-token=...` /
  `#oauth-error=...`), вызываются `theme`, `loadGuestDraft`, а после
  `router.isReady()` — `openShareFromQuery()` для `/?share=<token>` (проект
  открывается как локальная копия без `cloudId`).

### 3.2 Состояние (Pinia)

| Стор | Файл | Ответственность |
|---|---|---|
| `project` | `stores/project/index.ts` (+ срезы `history.ts`, `modules.ts`, `selection.ts`) | Канонический `Project`: модули, материалы, детали, настройки, валюта, выбор поставщиков. Undo/redo, import/export, `generateParts`. Типы/дефолты/sanitize — в `engine/model/project.ts`. |
| `cloud` | `stores/cloud.ts` | Сессия пользователя и `apiBase` (`localStorage` `furniture-cloud`), регистрация/подтверждение/сброс пароля/вход, OAuth, список облачных проектов, автосейв (`scheduleAutosave`) и ручные save/load/delete. |
| `kb` | `stores/kb.ts` | Каталоги базы знаний (`GET /api/kb/*`): raw-DTO и порт `catalog: CatalogProvider` (маппинг/сортировка в типы движка); `load()` без fallback, error-баннер с «Повторить», админ-CRUD. |
| `pricing` | `stores/pricing.ts` | Прайс-бук (`GET /api/prices`) и смета (`POST /api/quote`, без локального fallback — ошибка возвращается UI), итоги `totals`; фурнитура для запроса — из `kb.catalog.hardware()`. |
| `standards` | `stores/standards.ts` | Активный `StandardsProvider` (сейчас `STATIC_STANDARDS_PROVIDER`); `structural`/`ergonomics` для панелей и проверок; `setProvider` под будущий KB-адаптер. |
| `appliances` | `stores/appliances.ts` | Реактивное зеркало реестра импортированных моделей техники; `importFromUrl`, `removeImported`, `clearImported`. |
| `animation` | `stores/animation.ts` | Зарегистрированные `OpeningSpec`, целевые (`targets`) и живые (`values`) доли открытия 0..1. |
| `ui` | `stores/ui.ts` | Видимость toolbar/sidebar, активные вкладки, тема (`theme`), тосты, открытая модалка схемы сборки. |
| `community` | `stores/community.ts` | Галерея публичных проектов: загрузка (`list`), поиск/сортировка, лайки, открытие по ссылке (`openShared`), состояние публикации/ссылки текущего проекта. |
| `renderPrefs` | `stores/renderPrefs.ts` | Настройки рендера (`toneMapping`, `bloom`, `wireframe`, слои, разрешение), persist в `localStorage` `furniture-render-prefs`. |

Срезы стора проекта: `history.ts` (реактивная undo/redo-история, лимит 100,
склейка жестов по тегу в окне 800 мс), `modules.ts` (immutable-добавление/
обновление/рекурсивное удаление, глубокая копия снимков), `selection.ts`
(текущий выбранный модуль; база для будущего множественного выделения).
`useProjectStore` реэкспортирует доменные типы и `DEFAULT_SERVICE_RATES` для
совместимости.

Хранение проекта: автосейв в облако при авторизации (debounce в `stores/cloud.ts`);
без входа — гостевой черновик `localStorage['furniture-draft']` (debounce 300 мс),
который переносится в облако при входе (`migrateGuestDraft`). Ключ
`localStorage['furniture-project']` больше не пишется. Undo/redo хранит только
снимки массива `modules`.

### 3.3 Вкладки сайдбара и компоненты

`ui.sidebarTab` принимает значения: `modules`, `tree`, `plan`, `properties`,
`room`, `materials`, `nesting`, `hardware`, `appliances`, `animation`,
`ergonomics`, `constructor`. Им соответствуют компоненты `ModulePalette`,
`ModuleTree`, `Plan2D`, `ModuleProperties`, `RoomPanel`, `MaterialPanel`,
`HardwarePanel`, `AppliancePanel`, `AnimationPanel`, `ErgonomicsPanel`,
`ConstructorPanel` и встроенная секция раскроя в `Sidebar`. Тестовые метки
вкладок — `data-testid="sidebar-tab-<tab>"`.

- `EditorView` собирает `Canvas3D` + `Plan2D` + `Toolbar` + `Sidebar`;
  панель переключается между 3D и 2D-видом.
- `ModulePalette` показывает пресеты через `kb.catalog.presets()` (backend
  `/api/kb/presets`), для неизвестных/legacy-типов дерево/палитра берут
  статическую мета-подсказку `modulePreset`; кнопка «Техника»
  (`palette-add-appliance`) добавляет духовой шкаф по умолчанию из
  `catalog.appliances()`, полный каталог — на вкладке «Техника». Сверху —
  блок «Мастера-сценарии» (`scenario-wall`, `scenario-kitchen-wall`,
  `scenario-wardrobe-niche`), добавляющий ряд модулей одним шагом undo через
  `projectStore.addModulesBatch`.
- `RoomPanel` (вкладка «Комната», `data-testid="room-*"`) редактирует габариты
  `project.room`, отделку, освещение, проёмы, светильники и декор (`decor-*`);
  кнопки `prop-wall-*` в `ModuleProperties` привязывают выбранный модуль к
  стене через `placeModuleAtWall`.
- `Canvas3D.vue` — императивная Three.js-сцена: рендер по требованию
  (`needsRender`), `OrbitControls` с затуханием, окружение `RoomEnvironment`
  через PMREM, режимы `solid` (`render-mode-toggle`: «Схема») / `photoreal`
  («Фотореализм»), параметры которых заданы стратегиями `render/mode.ts`. В
  фоторежиме — ACES-тонмаппинг, `EffectComposer` с постобработчиками из
  `PostprocessorRegistry` (`GTAOPass` для photoreal, MSAA-таргет; при
  недоступности — fallback на прямой рендер),
  интерьер (пол/стены/окно), процедурные текстуры ЛДСП/паркета/плитки,
  PBR-роли материалов (`steel`/`glass`/`enamel`/`counter` и др.) и закруглённые
  панели (`RoundedBoxGeometry`). Модули синхронизируются по `visualKey`
  (пересборка мешей только при изменении типа, габаритов, влияющих параметров
  или панелей `custom`). Анимация открытий — отдельные пружины на каждый
  `OpeningSpec`, интеграция с подшагами ≤ 1/60 с и общим ограничением dt ≤ 0.1 с.
  Комната строится из `project.room` (стены, пол по типу покрытия, потолок,
  проёмы со стеклом/рамами, светильники), свет — из `lightingRig(room.lighting)`;
  декор — отдельная группа по `DECOR_CATALOG`; настройки берутся из
  `renderPrefs`. `defineExpose` отдаёт `screenshot()`, `panorama()` (equirect
  2048×1024 PNG), `recordVideo(seconds)` (WebM MediaRecorder), `setNavigation`
  (орбита/полёт), `setWalkMove`, `setRulerActive`.
- `Plan2D.vue` — fabric.js-канвас с видами «План / Фасад / Разрез»,
  проекция через `engine/plan/projection.ts`, магнитный снап через `engine/snap.ts`.
- `AssemblyModal.vue` открывает схему сборки выбранного модуля (кнопка в дереве
  модулей), умеет экспортировать SVG/PNG (`utils/svgExport.ts`).

### 3.4 PWA и сборка

- `vite-plugin-pwa`: `registerType: 'autoUpdate'`, манифест (`Furniture Designer`,
  standalone, `/`), workbox-кэш статики `**/*.{js,css,html,ico,png,svg,woff2}`
  и `CacheFirst` для Google Fonts.
- `vite.config.ts`: target `es2022`, ручное разделение чанков (`three-vendor`,
  `fabric-vendor`, `export-vendor`, `vue-vendor`), dev-сервер на `5173` с
  прокси `/api` → `http://localhost:3000`, `vite preview` на `4173` с тем же прокси.
- `vite.worker.config.ts` — отдельная сборка `nesting.worker.ts` (`pnpm worker:build`).
  Worker вызывает реестр `nestParts`; основное приложение в рантайме вызывает
  `nestParts` синхронно (смета считает листы через `guillotineNest`).

## 4. Движок (обзор)

`apps/web/src/engine` — набор независимых модулей; подробные формулы и
инварианты — в [ENGINE_SPEC.md](./ENGINE_SPEC.md).

| Область | Модули | Роль |
|---|---|---|
| Модель проекта | `model/project.ts` | Чистые типы `Project`/`Module`/`Material`/`HardwareItem`/`Part`/`PanelDef`, `createEmptyProject`, `defaultProjectMaterials`, `sanitizeProject`, `emptyPurchaseVariants`; без Vue/Pinia. |
| Каталоги (порт) | `catalog/provider.ts`, `catalog/kbBackend.ts`, `catalog/staticFixtures.ts` | `CatalogProvider` (материалы, техника, фурнитура, пресеты); KB-адаптер сортирует и маппит `/api/kb/*` без fallback, `staticFixtures` — для unit/e2e и `localQuote`. |
| Нормы (порт) | `standards/provider.ts`, `standards/staticFixtures.ts`, `standards/kbBackend.ts` | `StandardsProvider` (`StructuralNorms`, `ErgonomicsNorms`); статические значения по умолчанию, KB-адаптер (ошибка до загрузки снимка) готов под `feature/standards-kb`. |
| Модули и детали | `cabinet/presets.ts`, `cabinet/generator.ts`, `cabinet/custom.ts`, `cabinet/visuals.ts` | Пресеты 10 типов, генерация деталей раскроя, визуальные боксы и ключ инвалидации. |
| Структура | `structural.ts`, `hardware/selector.ts`, `boring.ts` | План крепежа, проверка полок (нормы инъектируются), автоподбор фурнитуры, присадка. |
| Раскрой | `nesting/index.ts`, `registry.ts`, `strategy.ts`, `guillotine.ts`, `maxRects.ts`, `skyline.ts`, `result.ts`, `algorithms.ts` | 10 Algorithm ID зарегистрированы стратегиями (`NestingRegistry`): shelf/guillotine (по умолчанию), варианты сортировки, MaxRects (BSSF/BL/BAF/BLSF), Skyline (BL/MWF). |
| Анимация и эргономика | `animation/openings.ts`, `animation/spring.ts`, `animation/collision.ts`, `ergonomics.ts` | Спецификации открытия, пружина, OBB+SAT-коллизии, проверки норм (инъекция `StandardsProvider`). |
| Смета | `pricing/quote.ts`, `pricing/currency.ts`, `pricing/suppliers.ts` | DTO, сборка запроса (листы через `guillotineNest`), валюты и поставщики. |
| Техника | `appliances/catalog.ts`, `import.ts`, `imported.ts`, `module.ts` | Каталог 15 моделей (5 категорий), парсер JSON-LD, реестр импорта, преобразование в модуль. |
| Экспорт | `export/exporters.ts`, `export/glb.ts`, `export/instructionPdf.ts`, `export/gcode.ts`, `export/drawingsPdf.ts`, `export/proposalPdf.ts`, `export/presentationPdf.ts`, `export/pdfHelpers.ts`, `assembly.ts`, `viz/svg.ts`, `viz/drawings.ts`, `viz/planSvg.ts` | CSV/DXF/JSON, GLB, PDF-инструкция, G-code ЧПУ (GRBL/Mach3/LinuxCNC) с симуляцией, чертежи деталей PDF/SVG, КП клиенту PDF, презентация PDF, план помещения SVG, схемы сборки и SVG-карты. |
| Комната и декор | `room/room.ts`, `decor/catalog.ts`, `wizards/scenarios.ts` | `RoomConfig`, световой риг, проёмы, привязка/подгонка комнаты, каталог декора, мастера-сценарии. |
| Представление | `render/mode.ts`, `render/postprocessing.ts`, `render/postprocessors.ts`, `render/photoreal.ts`, `render/textures.ts`, `plan/projection.ts`, `snap.ts`, `materials/catalog.ts` | Стратегии режимов solid/photoreal, реестр постобработчиков (GTAO), PBR/текстуры, проекции 2D, снап, библиотека материалов. |
| Облако | `cloud/api.ts`, `pricingApi.ts`, `importApi.ts`, `oauth.ts` | Типизированные обёртки `fetch`, разбор OAuth-фрагмента, сообщения об ошибках. |

Правило зависимостей: движок импортирует чистые типы из `@/engine/model/project`
и не импортирует Pinia-сторы или Vue-компоненты; сторы и компоненты импортируют
движок. Доступ к внешним каталогам и нормативам идёт через порты движка
(`CatalogProvider`, `StandardsProvider`) и их адаптеры (`kbBackend`,
`staticFixtures`). Статические каталоги движка — фикстуры для unit/e2e и
`localQuote`, а не fallback рантайма. Новые алгоритмы раскроя, режимы рендера и
постобработчики добавляются регистрацией в реестрах (`NestingRegistry`,
`RenderModeRegistry`, `PostprocessorRegistry`) без правок вызывающего UI.
Исключение по зависимостям от DOM/браузера: `export/glb.ts` (Three.js
`GLTFExporter`), `export/instructionPdf.ts`, `export/drawingsPdf.ts`,
`export/proposalPdf.ts`, `export/presentationPdf.ts`, `export/pdfHelpers.ts`
(canvas/jsPDF), `render/textures.ts` (canvas), `appliances/imported.ts`
(`localStorage`). Чистые builders (`buildDrawingPages`, `buildProposalDocument`,
`buildPresentationDocument`, `generateGcode`, `simulateGcode`) покрыты
unit-тестами; растеризация PDF проверяется через e2e-скачивание файлов.

## 5. Бэкенд

### 5.1 Устройство

`backend/src/main.rs`:

- загружает `.env` (`dotenvy`), инициализирует `tracing`;
- читает `Config` (`config.rs`), подключает `Db` (`db.rs`: пул sqlx до 10
  соединений, автоматические миграции `sqlx::migrate!()` при старте);
- создаёт `AppState`: `db`, `config`, `mailer`, `http` (reqwest, таймаут 15 с),
  `code_rate` (5 запросов кода / 15 мин), `verify_rate` (10 проверок / 15 мин);
- собирает `Router` (`build_router`) и `CorsLayer` (`build_cors`: без
  `CORS_ORIGINS` — same-origin; иначе whitelist методов GET/POST/PUT/DELETE);
- слушает `BIND_ADDR` (по умолчанию `0.0.0.0:3000`).

Модули:

| Файл | Ответственность |
|---|---|
| `config.rs` | Валидация env: `DATABASE_URL`, `JWT_SECRET` (≥ 32), `CORS_ORIGINS`, `PUBLIC_BASE_URL`, `SMTP_*`, `OAUTH_GOOGLE_*`, `AUTH_DEV_EXPOSE_CODES`. |
| `auth.rs` | Argon2-хеширование паролей, JWT HS256 (`sub`, `iat`, `exp`, TTL 30 дней), экстракторы `AuthUser` (обязательный) и `OptionalAuthUser` (опциональный — для `liked_by_me` в галерее). |
| `codes.rs` | Одноразовые 6-значные коды (`verify_email` / `password_reset`), TTL 15 мин, 5 попыток, хранение Argon2-хеша, замена старого кода. |
| `email.rs` | `Mailer`: SMTP (STARTTLS на 587 / implicit TLS на 465) или console-транспорт (код в лог). |
| `oauth.rs` | Google authorization code flow: URL авторизации, обмен кода, userinfo, одноразовый `state` (TTL 10 мин), привязка/создание пользователя. |
| `rate_limit.rs` | In-memory sliding-window лимитер по ключу (single-instance). |
| `pricing.rs` | Чистая функция `calculate_quote` по `PriceBook`; сопоставление строк, пересчёт в BYN, выбор лучшего варианта. |
| `error.rs` | `AppError` → HTTP-статус + JSON `{ "error": "..." }`. |
| `routes/auth.rs` | 10 auth-эндпоинтов, включая OAuth start/callback с редиректом во фрагмент. |
| `routes/projects.rs` | CRUD проектов, изоляция по `user_id`, чужой проект → `404`. |
| `routes/pricing.rs` | `GET /api/prices`, `POST /api/quote`. |
| `routes/kb.rs` | Публичное чтение `/api/kb/*` и админ-CRUD каталогов базы знаний (цены материалов проецируются из `material_prices`, предложения техники — из `kb_appliance_offers`). |
| `routes/appliance_import.rs` | `POST /api/import/appliance` — прокси HTML страницы магазина с whitelist хостов. |
| `routes/nesting.rs` | `POST /api/nest` — упрощённый гильотинный расчёт. |
| `routes/export.rs` | `POST /api/export/:format` — заглушки csv/dxf/json. |
| `routes/community.rs` | Ссылки-приглашения (`POST/DELETE /api/projects/:id/share`), видимость/публикация, read-only `GET /api/share/:token`, галерея `GET /api/community` с поиском/сортировкой, лайк-переключатель. |
| `routes/appliance_import.rs` | `POST /api/import/appliance`: whitelist хостов, защита от SSRF, лимиты 15 с / 5 редиректов / 4 МБ. |
| `auth_flow_tests.rs` | Интеграционные HTTP-тесты auth-флоу против PostgreSQL. |
| `community_tests.rs` | Интеграционные HTTP-тесты сообщества: ссылки, публикация, галерея, лайки, права владельца, `401/404` (PostgreSQL). |

### 5.2 Потоки данных

**Редактор → сохранение.** Любое изменение модулей валидируется/нормализуется
в сторе `project`, обновляет `updatedAt`; при авторизации изменение уходит в
автосейв облака. «Рассчитать детали» вызывает `generateParts()` →
`generateAllParts(modules, materialId)`, результат кладётся в `project.parts`
и сохраняется.

**Смета.** `ExportView` вызывает `pricingStore.requestQuote()`:
`buildQuoteRequest(project)` собирает материалы (листы через гильотинный
раскрой), фурнитуру по категориям, технику `appliance:<id>` и услуги
(площадь распила, длина кромки, число отверстий присадки) → `POST /api/quote`.
Локальный fallback удалён: при ошибке `requestQuote` возвращает её в UI,
бейдж `.source-badge` показывает источник расчёта.

**Облако.** `SettingsView` → `cloud` store. Сохранение: `PUT /api/projects/:id`
(если есть `cloudId`) или `POST /api/projects` с `{ name, data }`, где `data` —
полный JSON `Project`; полученный `id` записывается в `project.cloudId`.
Загрузка: `GET /api/projects/:id` → `projectStore.loadCloudProject(data, id)`
с повторным `sanitizeProject` и сбросом истории. Проекты изолированы по
владельцу на уровне SQL-запросов.

**Сообщество и ссылки.** `SettingsView` → `community`/`cloud` stores:
`POST /api/projects/:id/share` и `DELETE` для ссылки-приглашения,
`GET /api/projects/:id/visibility` при открытии панели,
`POST /api/projects/:id/publish` для публикации с описанием. `CommunityView`
читает `GET /api/community` (поиск/сортировка), ставит лайк через
`POST /api/community/:id/like`; «Открыть в редакторе» и `?share=<token>`
вызывают `GET /api/community/:id` или `GET /api/share/:token` и загружают
проект через `projectStore.loadSharedProject` без `cloudId`.

**Импорт техники.** UI (`AppliancePanel`) → `appliances.importFromUrl(url)` →
`POST /api/import/appliance` (бэкенд проверяет URL и возвращает `{ url, html }`) →
`parseImportedAppliance(html, url)` на фронтенде → `registerImportedModel`
(overlay поверх `APPLIANCE_CATALOG`, persist в `localStorage`) → синхронизация
стора.

## 6. Инфраструктура и деплой

### 6.1 Docker и nginx

- `Dockerfile` (корень) — multi-stage: `node:22-alpine` + pnpm 9 собирает SPA,
  затем `nginx:alpine` раздаёт `apps/web/dist`. Переменные `KUBE_DNS_IP` и
  `BACKEND_UPSTREAM` подставляются в `nginx.conf` через `envsubst`.
- `nginx.conf`:
  - SPA-fallback `try_files $uri $uri/ /index.html`;
  - `location /api/` — прокси на backend с `resolver $KUBE_DNS_IP` и переменной
    в `proxy_pass` (web-под стартует независимо от backend);
  - агрессивный кэш для хешированных ассетов, `no-cache` для `index.html`,
    `sw.js`, `manifest.webmanifest`; gzip;
  - `nginx-security-headers.conf` подключается в server и в каждый location с
    собственными `add_header`: CSP (`script-src 'self'`, без eval, inline-стили
    разрешены), `X-Content-Type-Options`, `X-Frame-Options: DENY`,
    `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS.
- `backend/Dockerfile` — образ бэкенда (собирается CI отдельно).

### 6.2 Kubernetes / k3s

`deploy/deployment.yaml` — единый манифест с плейсхолдерами `${...}`:
Namespace, Secret'ы `furniture-db` и `furniture-backend`, PostgreSQL
(StatefulSet + PVC + Service), backend (Deployment `recreate` + Service),
web (Deployment + Service NodePort), опциональный HTTPS-блок (cert-manager
`ClusterIssuer`, Traefik `Middleware`/`Ingress`). Рендер выполняется
`deploy/deploy.sh` / `deploy/furniture-deploy.sh` из `deploy/.env`
(шаблон — `deploy/.env.example`; сам `.env` не коммитится). Скрипт
`setup-node.sh` ставит на k3s-ноду deploy-скрипт и systemd-таймер.

### 6.3 CI

`.github/workflows/ci.yml` (триггеры: push в `main`, PR в `main`):

1. **frontend** — `pnpm install --frozen-lockfile`, `lint`, `typecheck`, `test`, `build`.
2. **e2e** — сервис `postgres:16`, сборка бандла и бэкенда, установка Chromium,
   `playwright test` (последовательно, `CI=1`), выгрузка `playwright-report` и
   `test-results` при падении.
3. **backend** — `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
   `cargo test` с `DATABASE_URL` на сервисном Postgres.
4. **deploy** — только push в `main` и только после зелёных трёх джоб:
   сборка и публикация образов web (`Dockerfile`) и backend (`backend/Dockerfile`)
   в GHCR с тегами `:latest` и `:sha-<sha>`.

## 7. Известные упрощения и границы

На момент написания документации в коде сознательно или исторически
зафиксированы следующие упрощения (подробнее — в ENGINE_SPEC/API):

- фронтенд раскроя: 10 Algorithm ID зарегистрированы реальными стратегиями —
  `guillotine` (по умолчанию, shelf), три варианта сортировки полочной укладки,
  MaxRects (BSSF/BL/BAF/BLSF) и Skyline (BL/MWF); `sheetsNeeded` в смете
  по-прежнему считает листы `guillotineNest`; `POST /api/nest` на бэкенде —
  упрощённая shelf-заглушка, `nesting.worker.ts` не подключён к UI;
- `generateCabinetParts` не различает распашные и раздвижные фасады при
  генерации деталей (двери всегда генерируются как распашные); раздвижные
  фасады корректно учитываются в визуалах, структуре (без петель) и анимации;
- `generateAllParts` игнорирует модули `appliance`, `shelf` и legacy-типы
  `drawer`, `door_swing`, `door_sliding` — для них детали не создаются
  (техника попадает только в смету как `appliance:<id>`);
- `POST /api/nest` и `POST /api/export/:format` — учебные заглушки без
  аутентификации; производственный экспорт (PDF, G-code, чертежи) выполняется
  на клиенте;
- отзыв ссылки-приглашения освобождает `share_token`, уже выданные ссылки
  становятся недействительными (`404`);
- встроенный каталог техники содержит 15 моделей в 5 категориях (включая мойки),
  но миграция `004_appliances.sql` сеет цены только для 12 моделей четырёх
  категорий; для моек строки прайс-бука в БД пока отсутствуют;
- rate limiter кодов/проверок — in-memory, рассчитан на один инстанс бэкенда;
- `custom`-модули исключены из структурного движка (крепёж нулевой), пока
  соединения панелей не описаны явно;
- production-выпуск и инфраструктура деплоя меняются по отдельному согласованию
  (см. правила процесса в репозитории/ветке process-документации).
