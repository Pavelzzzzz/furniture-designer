# Тестирование

Документ описывает стратегию проверок, инструменты, состав тестов, локальный
и CI-запуск, а также требования к новым тестам. Перед пушем обязателен полный
набор проверок (см. [SPEC.md](../SPEC.md), раздел 12 и [AGENTS.md](../AGENTS.md)).

## 1. Быстрый чек-лист

Из корня репозитория:

```bash
pnpm lint          # ESLint (весь монорепо)
pnpm typecheck     # vue-tsc --noEmit
pnpm test          # Vitest (unit + component)
pnpm build         # production-сборка SPA

# полный e2e (нужны собранный SPA, Rust-бэкенд, Postgres)
pnpm --filter web build
cd apps/web
taskset -c 0-3 env CI=1 pnpm exec playwright test
```

Бэкенд (из `backend/`):

```bash
cargo fmt --check
cargo clippy --all-targets -- -D warnings
DATABASE_URL=postgres://postgres:devpass@127.0.0.1:5432/furniture cargo test
```

Порядок перед коммитом/пушем: `lint → typecheck → test → build → Playwright`.
Быстрые проверки (lint/typecheck/vitest) идут первыми, e2e — последним, потому
что он самый долгий и требует живого бэкенда.

## 2. Тестовые уровни

### 2.1 Unit/component-тесты (Vitest)

- **Конфигурация:** `apps/web/vitest.config.ts`.
  - окружение по умолчанию — `node`;
  - компонентные тесты включают окружение локально директивой
    `// @vitest-environment happy-dom` в первой строке файла;
  - `include`: `src/**/*.{test,spec}.ts`, `tests/**/*.{test,spec}.ts`;
  - coverage: `provider: 'v8'`, охват `src/engine/**/*.ts`, `src/stores/**/*.ts`;
  - алиасы путей те же, что в `vite.config.ts` (`@`, `@engine`, `@stores`,
    `@components`, `@composables`).
- **Команды:**
  - `pnpm test` → `vitest run` (все файлы, один прогон);
  - `pnpm test:ui` → интерактивный UI Vitest.
- **Расположение:** тесты лежат рядом с кодом (`*.test.ts`). Всего 59 файлов
  (последний известный прогон — 558 тестов).

Покрытие по областям:

| Область | Файлы тестов | Что проверяется |
|---|---|---|
| Движок модулей | `engine/cabinet/generator.test.ts`, `engine/cabinet/edgeBanding.test.ts`, `visuals.test.ts` | Детали корпусов/ящиков/`corner_angled`/`cargo`, панели `custom`, авто-кромка по роли детали, визуальные боксы и `visualKey` (включая legacy-типы дверей). |
| Структура и фурнитура | `engine/structural.test.ts`, `engine/ergonomics.test.ts`, `engine/hardware/selector.test.ts`, `engine/boring.test.ts` | План крепежа, пределы полок, замечания, подбор фурнитуры (без петель для раздвижных), 32-я система, чашки петель, карты присадки. |
| Порты/адаптеры | `engine/catalog/providers.test.ts`, `engine/standards/providers.test.ts` | `CatalogProvider`/`StandardsProvider`: маппинг KB-DTO, сортировка без локального fallback, статические фикстуры, инъекция норм в проверки. |
| Раскрой | `engine/nesting/guillotine.test.ts`, `engine/nesting/strategies.test.ts`, `engine/cabinet/countertop.test.ts` | Упаковка, повороты, kerf, число листов, утилизация; реестр всех 10 стратегий, инварианты размещения без пересечений, совместимость guillotine; плиты столешниц по рядам, деление по размеру листа. |
| Анимация | `engine/animation/{openings,spring,collision}.test.ts` | Спецификации открытий; интегратор пружины; OBB+SAT. |
| Техника | `engine/appliances/{catalog,import,imported,module}.test.ts` | Каталог (5 категорий/15 моделей), JSON-LD парсер и негативные сценарии, реестр импорта, преобразование в модуль. |
| Смета | `engine/pricing/{quote,currency}.test.ts` | `buildQuoteRequest`, `localQuote`, итоги/выбор поставщика, курсы. |
| Экспорт | `engine/export/{exporters,instructionPdf,gcode,proposalPdf,pdfHelpers}.test.ts`, `engine/viz/{svg,drawings,planSvg}.test.ts`, `engine/assembly.test.ts` | CSV/DXF/JSON, страницы PDF, общие PDF-опции сжатия (JPEG 0.82 + `compress`), G-code и симуляция (посты, отверстия с Y-флипом, зазор), КП (секции/итоги, пересчёт валют), SVG-карты, чертежи деталей, план помещения, схема сборки. |
| Комната, декор, сценарии | `engine/room/room.test.ts`, `engine/wizards/scenarios.test.ts` | `defaultRoom`/`sanitizeRoom`, световой риг, подгонка/привязка к стенам, каталог декора, состав сценариев «Кухня по стене»/«Гардероб в нишу». |
| Представление | `engine/plan/projection.test.ts`, `engine/snap.test.ts`, `engine/render/photoreal.test.ts`, `engine/render/mode.test.ts`, `engine/materials/catalog.test.ts`, `engine/materials/countertop.test.ts` | Проекции, магнитный снап, PBR-параметры, стратегии режимов и реестр постобработки, каталог материалов, выбор размеров/поставщиков столешниц и сопоставление с прайсом. |
| Облако и сообщество | `engine/cloud/{api,oauth}.test.ts`, `stores/community.test.ts` | Нормализация `apiBase`, `CloudApiError`, разбор OAuth-фрагмента и сообщения; галерея, ссылки, публикация, лайки, открытие по `?share=`. |
| Сторы/UI | `stores/project.test.ts`, `stores/cloud.test.ts`, `stores/project/{history,modules}.test.ts`, `stores/appliances.test.ts`, `stores/animation.test.ts`, `stores/standards.test.ts`, `stores/renderPrefs.test.ts`, `stores/community.test.ts`, `engine/model/project.test.ts`, `views/SettingsView.test.ts`, `components/layout/AppliancePanel.test.ts`, `components/layout/HardwarePanel.test.ts` | Санитизация/персист (гостевой черновик и миграция)/история проекта, лимиты габаритов 10–6000, автосохранение и статусы облака, срезы истории и модулей, чистая модель, стор норм, стор техники, анимации, настройки рендера, сообщество, настройки (happy-dom), панели техники/фурнитуры (валюта проекта). |
| Локализация | `i18n/i18n.test.ts` | Паритет ключей ru/en (все значения непустые), переключение локали через `setLocale`, `<html lang>`, персист выбора в `localStorage` и восстановление при новом импорте модулей, интерполяция параметров. |
| SEO-мета | `seo/meta.test.ts` | title/description/robots/canonical для маршрутов и страниц решений, 404-slug лендинга без canonical, fallback главной, английская локаль и `og:locale`, обновление `<head>` без дублей, установка на роутер и реакция на смену языка. |

Правила написания unit-тестов:

- Для движка предпочтительны чистые функции без моков; если функция использует
  `crypto.randomUUID()` (генератор деталей) — проверяйте поля/количества, а не
  конкретные `id`.
- Тесты, зависящие от `localStorage`, очищают/подменяют его в `beforeEach` и
  не оставляют глобальное состояние (см. `stores/project.test.ts`).
- Компонентные тесты (`@vue/test-utils` + `happy-dom`) проверяют поведение
  через `data-testid` и события, а не внутренние детали разметки.
- Счётчики каталога техники и алгоритмов раскроя в тестах берутся из констант
  (`APPLIANCE_CATALOG`, `APPLIANCE_CATEGORIES`, `NESTING_ALGORITHMS`), а не
  хардкодятся числами — так тесты не ломаются при расширении каталога.
- Время в тестах сторов контролируется через `vi.useFakeTimers()` для
  debounce-персиста и окна склейки истории (800 мс).

### 2.2 E2E-тесты (Playwright)

- **Конфигурация:** `apps/web/playwright.config.ts`, каталог `apps/web/e2e/`.
- **Стенд** (если `E2E_BASE_URL` не задан) поднимается автоматически:
  1. Rust-бэкенд: `cargo run` в `backend/` с env:
     `DATABASE_URL` (`E2E_DATABASE_URL` или
     `postgres://postgres:devpass@127.0.0.1:5432/furniture`),
     `JWT_SECRET` (32+ символов, тестовый),
     `BIND_ADDR=127.0.0.1:3000`, `AUTH_DEV_EXPOSE_CODES=1`,
     `PUBLIC_BASE_URL=http://localhost:4173`, фиктивные
     `OAUTH_GOOGLE_CLIENT_ID`/`OAUTH_GOOGLE_CLIENT_SECRET`;
     ждёт `GET http://127.0.0.1:3000/api/health`.
  2. SPA: `pnpm exec vite preview --port 4173 --strictPort` (собранный
     production-билд, прокси `/api` → `localhost:3000`).
- **Локальные требования:** запущенный PostgreSQL (контейнер `fd-pg` либо
  локальный сервис) с БД `furniture` / `postgres` / `devpass`; миграции
  применяются бэкендом при старте. Предварительно нужен
  `pnpm --filter web build` (и `cargo build` для скорости первого старта).
- **Параметры исполнения:**
  - `timeout`: 180 000 мс в CI, 60 000 мс локально;
  - `expect.timeout`: 15 000 мс в CI, 5 000 мс локально;
  - `workers`: 1 в CI, по умолчанию локально;
  - `retries`: 1 в CI, 0 локально;
  - `trace: 'on-first-retry'`;
  - `reuseExistingServer: !CI` (локально можно оставить бэкенд/preview
    запущенными).
- **Почему один worker в CI:** раннер имеет 4 vCPU; параллельные Chromium с
  WebGL на SwiftShader + бэкенд + Postgres перегружают машину, клики и
  пружинная анимация начинают таймаутиться. Локально эквивалентный режим:
  `taskset -c 0-3 env CI=1 pnpm exec playwright test` из `apps/web`.
- **Внешний стенд:** при заданном `E2E_BASE_URL` `webServer` не запускается;
  `auth.spec.ts` пропускается (`test.skip`), так как требует локального
  бэкенда с `AUTH_DEV_EXPOSE_CODES`.
- **Артефакты:** `playwright-report/` и `test-results/`; CI загружает их как
  артефакт при падении (retention 7 дней).

Состав e2e-сценариев (42 теста в 19 файлах):

| Файл | Сценарии |
|---|---|
| `smoke.spec.ts` | Монтирование SPA из собранного бандла, клиентский роутинг, тёмная тема (читаемость контролов). |
| `auth.spec.ts` | Регистрация + код подтверждения + вход; сброс пароля по коду; вход через Google (редирект на start → подмена навигации на Google); OAuth-ошибка из `#oauth-error` в настройках. |
| `appliances.spec.ts` | Каталог техники: фильтры, добавление в проект, свойства модуля; смета техники с живым бэкендом, лучший вариант и CSV. |
| `import.spec.ts` | Импорт с 5element.by (ProductGroup + вариант по URL, модель в каталоге, смета бэкенда, persistence); импорт с 21vek.by (Product) + негативные сценарии (нет `Product`, чужой хост). |
| `validation.spec.ts` | Валидация габаритов модуля: инлайн-ошибки для 5/99999/12.5, приведение к 10–6000 мм на blur, разблокировка расчёта деталей. |
| `openings.spec.ts` | Анимация открытия/закрытия подвижных элементов; эргономика узкого прохода между встречными рядами. |
| `constructor-assembly.spec.ts` | Замечания конструктора, нагрузка полок, схема сборки, PDF-инструкция. |
| `ushape-kitchen.spec.ts` | П-образная кухня через UI: расчёт, экспорт производства; смета с реальными поставщиками из бэкенда. |
| `countertop.spec.ts` | Столешницы через UI: добавление из каталога, выбор размера плиты и поставщика, плиты в раскрое/CSV, строка столешницы и варианты поставщиков в смете живого бэкенда. |
| `showcase-kitchen.spec.ts` | Витринная кухня: разные модули, раскрой, смета; опциональные скриншоты. |
| `showcase-gallery.spec.ts` | Галерея сценариев (линейная кухня, остров, колонна с техникой, гардероб в нише, П-образная гардеробная, шкаф с раздвижными дверями) + свой модуль из конструктора. |
| `features.spec.ts` | Лендинг `/welcome` и `/welcome/kitchen`; мастера-сценарии с undo; комната/свет/декор и привязка к стене; настройки рендера с перезагрузкой; «Полёт» и линейка; чертежи PDF, G-code `.nc`, КП и презентация PDF. |
| `seo.spec.ts` | SEO-мета страниц: title/description/OG/Twitter/canonical/robots при клиентской навигации, 404-slug лендинга без canonical, `noindex` настроек, обновление меты при смене языка. |
| `community.spec.ts` | Регистрация через API, сохранение в облако, ссылка-приглашение, публикация с описанием, поиск и лайк в галерее, открытие как своей копии, `/?share=<token>` без входа, снятие с публикации. |
| `boring-preview.spec.ts` | Превью присадки: карта отверстий и размеры. |
| `numbering.spec.ts` | Сквозная нумерация модулей «М{n}» и деталей «№{n}» в дереве/раскрое/присадке. |
| `multi-select.spec.ts` | Множественное выделение и групповые операции в редакторе. |
| `production-scroll.spec.ts` | Производственные вкладки и прокрутка длинных списков. |
| `i18n.spec.ts` | Смена языка: дефолт ru (точные русские строки), переключение на en (`html lang`, строки интерфейса), персистентность после reload, возврат на ru. |
| `helpers/kitchen.ts` | Общие хелперы: `startNewProject`, `setRenderMode`, `addModulesFromPalette`, `addAppliances`, `placeModule`/`placeAll`, `screenshot`, `SAVE_SHOTS`. |

Особенности e2e-хелперов:

- `setRenderMode(page, 'solid' | 'photoreal')` — тяжёлые сценарии идут в
  схематичном режиме; фотореализм включается только там, где нужен скриншот
  или проверка визуала, чтобы не ловить таймауты SwiftShader.
- `SAVE_SHOTS = process.env.SHOWCASE_SCREENSHOTS === '1'` — при включении
  скриншоты сохраняются в `docs/showcase/` (каталог создаётся автоматически);
  по умолчанию тесты не пишут файлы.
- Внешние цены/импорт подменяются через `page.route(...)` (заглушки страниц
  магазинов), а не реальными сетевыми запросами к магазинам; бэкенд при этом
  реальный.
- Селекторы опираются на стабильные `data-testid`/роли/подписи из UI;
  анимационные проверки используют ожидания изменения состояния, а не
  фиксированные паузы (кроме явных `waitForTimeout` там, где проверяется
  отсутствие изменений).

### 2.3 Тесты бэкенда (Rust)

- **Расположение:** inline-модули `#[cfg(test)]` в `backend/src/*.rs` и
  интеграционные HTTP-тесты `backend/src/auth_flow_tests.rs`,
  `backend/src/community_tests.rs`, `backend/src/kb_tests.rs` (50 тестов
  `#[test]`/`#[tokio::test]`, DB-backed пропускаются без `DATABASE_URL`).
- **Что проверяется:**
  - `auth.rs`: хеширование/проверка пароля, JWT encode/decode, истечение;
  - `codes.rs`: генерация/формат 6-значного кода, нормализация;
  - `config.rs`: разбор env, валидация `JWT_SECRET`, OAuth-требования;
  - `email.rs`: шаблоны/консольный транспорт;
  - `oauth.rs`: URL авторизации, разбор профиля;
  - `pricing.rs`: сопоставление материалов/фурнитуры/услуг, конвертация
    валют, округление, `is_best`, пустые варианты, техника;
  - `rate_limit.rs`: срабатывание лимита и освобождение окна;
  - `routes/appliance_import.rs`: whitelist URL, схемы, credentials, редиректы, ретраи (429/5xx/сеть, `Retry-After`) и cookie-jar;
  - `auth_flow_tests.rs`: полный HTTP-цикл регистрации → подтверждение → вход →
    `me`, сброс пароля, OAuth-коллбэк, повторное использование state;
    требуется `DATABASE_URL` (Postgres с применёнными миграциями);
  - `community_tests.rs`: ссылки-приглашения, публикация/снятие, read-only
    `GET /api/share/:token`, галерея, поиск/сортировка, лайки, права и `401/404`.
- **Команды:** `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`,
  `cargo test` (в CI — с сервисным Postgres `postgres:16`).

## 3. CI (`.github/workflows/ci.yml`)

Триггеры: `push` в `main`, `pull_request` в `main`.

| Джоба | Шаги | Примечания |
|---|---|---|
| `frontend` | `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` | Node 22, кэш pnpm. |
| `e2e` | сервис `postgres:16` → `pnpm install` → `pnpm build` → `cargo build` (в `backend`) → `playwright install --with-deps chromium` → `playwright test` | Бэкенд запускается Playwright-конфигом; артефакты отчётов при падении. |
| `backend` | сервис `postgres:16` → `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` | `DATABASE_URL` на сервисный Postgres. |
| `deploy` | сборка/пуш Docker-образов web и backend в GHCR (`:latest`, `:sha-<sha>`) | Только `push` в `main` и после успеха `frontend`, `e2e`, `backend`. |

PR в `main` обязательно проходит `frontend`, `e2e` и `backend`; merge выполняет
пользователь (см. правила процесса в SPEC.md/AGENTS.md).

## 4. Требования к новым тестам

1. **Логика движка** — unit-тест в `*.test.ts` рядом с модулем, проверяющий
   граничные значения и инварианты (а не только «happy path»).
2. **Изменение контрактов API/БД** — тест в `backend/src/**` и синхронное
   обновление фронтенд-типов/тестов; для миграций — проверка идемпотентности
   на живом Postgres в `auth_flow_tests`/CI.
3. **Новые UI-сценарии** — по возможности unit/component-тест (happy-dom) +
   e2e-сценарий, если задействован сквозной поток (бэкенд, файлы, 3D).
4. **Хрупкость e2e:** не добавлять фиксированные ожидания `waitForTimeout` без
   необходимости; использовать `expect(...).toBeVisible()/toHaveText()` и
   `data-testid`; тяжёлые 3D-сцены запускать в `solid`-режиме, фотореализм — точечно.
5. **Детерминизм:** никаких реальных обращений к магазинам/Google в тестах;
   внешние запросы перехватываются `page.route`, бэкенд работает с локальной
   БД. Время/случайность — через явные фикстуры или моки.
6. **Проверка перед пушем:** полный набор команд из раздела 1, включая
   Playwright. Не пушить с падающими или пропущенными проверками; в отчёте
   пользователю указывать фактические результаты прогонов.

## 5. Отладка типичных проблем

- **`pnpm lint` падает после правок UI** — `pnpm lint:fix` (также `pnpm format`)
  и повторный прогон; в проекте @antfu/eslint-config с русскими правилами
  форматирования.
- **Vitest: тест стора видит чужое состояние** — `localStorage` не очищен
  между тестами; добавьте очистку/восстановление в `beforeEach/afterEach`.
- **Playwright: `webServer` не стартует** — проверьте, что Postgres доступен по
  `E2E_DATABASE_URL`, порт 3000 свободен, `cargo` в PATH; при
  `reuseExistingServer` локально может использоваться уже запущенный сервер.
- **Playwright: таймауты кликов/анимаций** — запускайте с `CI=1` и одним
  worker, не перегружайте машину; убедитесь, что тест не в фотореалистичном
  режиме без необходимости.
- **Скриншоты не создаются** — включите `SHOWCASE_SCREENSHOTS=1`; файлы
  появятся в `docs/showcase/`.
- **Backend-тесты падают без БД** — `auth_flow_tests` требуют `DATABASE_URL`;
  в CI поднимается сервис `postgres:16`.
