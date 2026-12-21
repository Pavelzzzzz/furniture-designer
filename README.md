# furniture-designer

Онлайн-конструктор корпусной мебели: 2D/3D-сборка модулей → раскрой листов → ведомость фурнитуры → экспорт для производства. Бэкенд обязателен: каталоги базы знаний (материалы, техника, фурнитура, пресеты) отдаются из Postgres через `/api/kb/*`, проекты сохраняются в облако (автосейв при авторизации); фронтенд — PWA-кэш статики, без локального fallback данных.

Подробное ТЗ — в [SPEC.md](./SPEC.md). Техническая документация:
[ARCHITECTURE.md](./docs/ARCHITECTURE.md),
[DATA_MODEL.md](./docs/DATA_MODEL.md), [API.md](./docs/API.md),
[ENGINE_SPEC.md](./docs/ENGINE_SPEC.md), [TESTING.md](./docs/TESTING.md).
Правила git/CI-процесса — в разделе 12 SPEC.md и [AGENTS.md](./AGENTS.md).

## Возможности

- **Редактор**: 2D-виды «План / Фасад / Разрез» (fabric.js) и 3D-просмотр (Three.js / TresJS) в двух режимах — схематичном и фотореалистичном (переключатель `render-mode-toggle`): закруглённые панели, GTAO-окклюзия с MSAA-fallback, ACES-тонмаппинг, тёплый свет, глянцевые фасады через `MeshPhysicalMaterial` clearcoat, процедурные текстуры ЛДСП; магнитные снапы, undo/redo, горячие клавиши (Ctrl/Cmd+Z, стрелки, Delete).
- **Параметрические модули**: шкафы (распашные или раздвижные фасады — параметр `doorType`), напольный, навесной, угловой (включая скошенный с фасадом 45°), тумба с ящиками, карго-колонна и полка — с пресетами размеров и генерацией деталей корпуса; двери и ящики — часть корпуса (управляются `doorCount`/`doorType`/`drawerCount`), отдельных свободнолетающих полотен и ящиков в палитре нет.
- **Конструктор и схемы сборки (Фаза 11)**: свободная панельная конструкция «Свой модуль» (панели добавляются вручную), вкладка «Конструктор» со структурными замечаниями проекта и нормами нагрузки полок (~30 кг/м, редактируемо), точный расчёт крепежа в смете; разнесённые изометрические схемы сборки каждого модуля с экспортом SVG/PNG и PDF-инструкция сборки всего проекта.
- **Раскрой**: гильотинный алгоритм (`guillotineNest`), карты раскроя, выработка; отдельная сборка Web Worker — `nesting.worker.ts` (`pnpm worker:build`).
- **Фурнитура**: автоподбор по типам фасадов/ящиков из каталога базы знаний (`kb_hardware` через `/api/kb/hardware`: Blum, Hettich, GTV, Boyard); встроенного пресета в проекте нет — панель «Фурнитура», ведомость, экспорт и смета используют один KB-каталог.
- **Цены и материалы**: мультивалютность (BYN по умолчанию, RUB/USD/EUR, редактируемый курс), каталог материалов (EGGER, Kronospan, Lamarty, Swisspan) и поставщиков.
- **Смета производства (Фаза 1)**: прайс-бук поставщиков РБ (материалы, фурнитура, услуги распил/кромка/присадка), сравнение вариантов закупки с пометкой «лучший», экспорт сметы в CSV; смета считается только бэкендом (`POST /api/quote`), локального fallback в рантайме нет.
- **Анимация и эргономика (Фаза 5)**: физика пружины с «доводчиком» анимирует открытие петельных дверей (угол 0–170°), выдвижение ящиков и раздвижных створок прямо в 3D-сцене; вкладка «Анимация» — слайдеры на каждый подвижный элемент и кнопки «Открыть/Закрыть всё»; вкладка «Эргономика» проверяет рабочую поверхность (850–910 мм), проход между встречными рядами (≥900 мм) и коллизии открытых дверей/ящиков (OBB+SAT в плане + интервалы по высоте).
- **Каталог техники (Фаза 6)**: встроенные реальные модели холодильников, духовых шкафов, варочных панелей, микроволновок и моек (Samsung, LG, Bosch, Electrolux, Hansa, Franke, Omo, Elba) с габаритами, характеристиками и двумя предложениями магазинов РБ (5element.by, 21vek.by); вкладка «Техника» с фильтрами по категориям (5 категорий, 15 моделей) и добавлением прибора в проект как модуля `appliance` (типовая элевация, отдельные материалы сталь/стекло/эмаль в 3D); строки `appliance:<id>` в смете с выбором лучшего предложения.
- **Импорт техники по ссылке (Фаза 7)**: вставка URL товара 5element.by или 21vek.by → модель попадает в каталог вкладки «Техника» (имя, бренд, габариты, мощность, цена магазина); бэкенд-прокси с whitelist хостов защищает от SSRF, импортированные модели хранятся локально и переживают перезагрузку.
- **Экспорт**: DXF, CSV/XLSX, GLB.
- **PWA**: офлайн-кэш, установка на устройство.
- **Тёмная тема**: интерфейс следует системной теме; читаемость текста и контролов в тёмной теме обеспечивается переопределениями жёстко заданных светлых утилит (`main.css`); белый фон оставлен только подложкой для SVG-карт раскроя/присадки.
- **Облако (обязательно для проектов)**: регистрация с подтверждением email по коду из письма, вход по паролю или через Google OAuth2, восстановление пароля по коду из email; проект автоматически сохраняется в аккаунт (debounce-автосейв при авторизации), загрузка и ручное сохранение — в «Настройках»; роль администратора (`users.is_admin`, env `ADMIN_EMAILS`) открывает страницу «База знаний» (`/admin`) для CRUD каталогов.

## Стек

| Часть | Технологии |
|---|---|
| `apps/web` | Vue 3 + TypeScript + Vite, Pinia, Vue Router, fabric.js 6, Three.js / TresJS, jsPDF |
| `backend/` | Rust (axum 0.7, sqlx/PostgreSQL, tokio) — заготовка API для multi-user режима |
| Инфраструктура | Docker (nginx), k3s, GHCR, GitHub Actions |

## Структура репозитория

```
apps/web/            SPA: src/ (components, stores, engine/cloud, views), e2e/ (Playwright), unit-тесты рядом с кодом
backend/             Rust API: src/ (auth, routes, models), migrations/, .env.example, Dockerfile
deploy/              deployment.yaml (единый манифест), .env.example, deploy.sh, setup-node.sh, furniture-deploy.sh, systemd-юниты
benchmarks/          Исследование алгоритмов раскроя (Python, rectpack)
.github/workflows/   CI: frontend + e2e + backend + Docker images (web, backend) → GHCR
Dockerfile           Сборка SPA и раздача через nginx (+ прокси /api → backend)
```

## Быстрый старт

Требования: Node.js ≥ 22, pnpm 9 (`corepack enable`).

```bash
pnpm install
pnpm dev            # Vite dev-server приложения
```

Команды из корня:

| Команда | Описание |
|---|---|
| `pnpm dev` | dev-сервер SPA |
| `pnpm build` | production-сборка (`apps/web/dist`) |
| `pnpm preview` | локальный предпросмотр сборки |
| `pnpm test` | unit- и component-тесты (Vitest; `src/**/*.test.ts`) |
| `pnpm test:e2e` | Playwright-тесты (`E2E_BASE_URL` — проверить произвольный деплой) |
| `pnpm lint` / `pnpm format` | ESLint (@antfu, он же форматтер; `format` = `eslint . --fix`) |
| `pnpm typecheck` | `vue-tsc --noEmit` |
| `pnpm worker:build` | отдельная сборка Web Worker для раскроя |

## Бэкенд (multi-user, база знаний, облачные проекты)

Rust/axum + PostgreSQL (sqlx). Миграции (`backend/migrations/`) применяются автоматически при старте.

```bash
cd backend
cp .env.example .env   # DATABASE_URL, BIND_ADDR, JWT_SECRET (≥32), CORS_ORIGINS; ADMIN_EMAILS (админ-доступ к /api/kb); опционально SMTP_*, PUBLIC_BASE_URL, OAUTH_GOOGLE_*
cargo test && cargo run   # DB-тесты auth-флоу идут при заданном DATABASE_URL (или TEST_DATABASE_URL), иначе пропускаются
```

В dev-режиме `pnpm dev` проксирует `/api` на `http://localhost:3000`.

Эндпоинты:

| Метод | Путь | Описание |
|---|---|---|
| `POST` | `/api/auth/register` | Регистрация (`{email, password}`, пароль 8–128 символов) → аккаунт + код подтверждения на email (сессия ещё не выдаётся) |
| `POST` | `/api/auth/verify-email` | Подтверждение email (`{email, code}`) → JWT + пользователь |
| `POST` | `/api/auth/resend-code` | Повторная отправка кода подтверждения (`{email}`), всегда `200 {sent:true}` |
| `POST` | `/api/auth/forgot-password` | Запрос кода восстановления (`{email}`), всегда `200 {sent:true}` (существование аккаунта не раскрывается) |
| `POST` | `/api/auth/reset-password` | Новый пароль по коду (`{email, code, password}`) → JWT + пользователь |
| `POST` | `/api/auth/login` | Вход (`{email, password}`) → JWT + пользователь; неподтверждённый email — `403` |
| `GET` | `/api/auth/me` | Текущий пользователь (требует `Authorization: Bearer <token>`) |
| `GET` | `/api/auth/providers` | Публичные возможности входа: `{google: bool}` |
| `GET` | `/api/auth/oauth/google/start` | Старт OAuth2 (redirect на Google с одноразовым `state`) |
| `GET` | `/api/auth/oauth/google/callback` | Callback Google: обмен `code`, привязка/создание аккаунта, redirect в SPA с токеном во фрагменте |
| `GET` | `/api/projects` | Список проектов пользователя |
| `POST` | `/api/projects` | Создать проект (`{name, data}`) |
| `GET`/`PUT`/`DELETE` | `/api/projects/:id` | Чтение/обновление/удаление своего проекта |
| `GET` | `/api/kb/{materials\|appliances\|hardware\|presets}` | Публичные каталоги базы знаний (миграции `006`/`007`) |
| `PUT`/`DELETE` | `/api/kb/{materials\|appliances\|hardware\|presets}[/:id]` | Админ-CRUD каталогов (требует `is_admin`; `403` иначе) |
| `GET` | `/health`, `/api/health` | Проверка живости |
| `GET` | `/api/prices` | Прайс-бук: поставщики, цены материалов/фурнитуры, ставки услуг (м²-распил, п.м-кромка, присадка) |
| `POST` | `/api/quote` | Смета: `{materials[], hardware[], services, rates}` → позиции с `variants[]` от каждого поставщика (всё в BYN), `is_best`, `best_total` |
| `POST` | `/api/nest`, `/api/export/:format` | Утилитарные эндпоинты (без аутентификации) |

Проекты изолированы по владельцу: чужой проект возвращает `404`. Пароли хранятся как Argon2-хеши, токены — JWT (HS256, 30 дней). По умолчанию CORS выключен (same-origin); список разрешённых origin задаётся через `CORS_ORIGINS` (через запятую).

На фронтенде: «Настройки» → «Облако» — вход/регистрация с кодом подтверждения, «Забыли пароль?» (код из письма → новый пароль), кнопка «Войти через Google» (если провайдер настроен), «Сохранить проект в облако» (создаёт или обновляет копию, `cloudId` хранится в проекте), список облачных проектов с кнопками «Загрузить»/«Удалить». При авторизации включается автосейв: любое изменение проекта тихо сохраняется в облако с debounce; без входа проект живёт только в памяти вкладки. Адрес API по умолчанию `/api` (тот же сервер, nginx проксирует в кластере).

### Подтверждение email, восстановление пароля, Google OAuth2

Миграция `005_auth_email_and_oauth.sql`: `users.email_verified` (существующие аккаунты помечены подтверждёнными), nullable `users.password_hash` (для OAuth-аккаунтов), `users.oauth_provider`/`oauth_id` (уникальный индекс), таблицы `auth_codes` (код, назначение `verify_email`/`password_reset`, попытки, TTL) и `oauth_states` (одноразовый state).

- **Коды на email** (`backend/src/codes.rs`, `backend/src/email.rs`): 6-значный код живёт 15 минут, хранится только как Argon2-хеш, одноразовый; после 5 неверных попыток сгорает; выдача нового кода заменяет старый. Регистрация создаёт неподтверждённый аккаунт и шлёт код; вход заблокирован (`403 Email not verified`) до подтверждения. Сброс пароля подтверждает владение email (аккаунт становится `email_verified`) и снимает все оставшиеся коды.
- **Доставка писем**: SMTP через `lettre` (rustls) при заданных `SMTP_HOST`/`SMTP_PORT` (587 = STARTTLS, 465 = implicit TLS)/`SMTP_USER`/`SMTP_PASSWORD`/`SMTP_FROM`. Если `SMTP_HOST` не задан — console-транспорт: код пишется в лог бэкенда (`WARN ... code=123456`), что удобно локально. Если письмо не удалось отправить, регистрация всё равно `201` с `email_sent: false` — пользователь может запросить код повторно.
- **Google OAuth2** (`backend/src/oauth.rs`, `routes/auth.rs`): authorization code flow на бэкенде. Включается переменными `OAUTH_GOOGLE_CLIENT_ID` + `OAUTH_GOOGLE_CLIENT_SECRET` и `PUBLIC_BASE_URL` (публичный origin приложения; `redirect_uri` по умолчанию — `${PUBLIC_BASE_URL}/api/auth/oauth/google/callback`, можно переопределить `OAUTH_GOOGLE_REDIRECT_URI`). В Google Cloud Console создайте OAuth 2.0 Client ID (Web application) и добавьте этот `redirect_uri` в Authorized redirect URIs. После callback бэкенд редиректит на `${PUBLIC_BASE_URL}/settings#oauth-token=<jwt>` (фрагмент не уходит на сервер и не попадает в access-логи; SPA читает его при старте и сразу очищает адресную строку). При ошибке — `#oauth-error=<code>`, который UI переводит в понятное сообщение. Google-подтверждённый email считается доверенным: существующий парольный аккаунт с тем же email привязывается автоматически, новый создаётся как `email_verified` без пароля.
- **Защита**: одноразовый `state` с TTL 10 минут (таблица `oauth_states`), rate-limit в памяти (`backend/src/rate_limit.rs`): до 5 запросов кода за 15 минут на email, до 10 попыток проверки/сброса за 15 минут. Ответы `resend-code`/`forgot-password` не раскрывают существование аккаунта.
- **Dev/e2e**: `AUTH_DEV_EXPOSE_CODES=1` добавляет в ответы регистрации/повтора/сброса поле `dev_code` — только для тестов, в проде не включать. UI показывает код подсказкой «Код (режим разработки)», если бэкенд его вернул; в обычном режиме подсказки нет.
- **Тесты**: unit-тесты бэкенда (конфиг, генерация/хеши кодов, шаблоны писем, rate-limit, URL авторизации Google), интеграционные HTTP-тесты (`backend/src/auth_flow_tests.rs`, требуют `DATABASE_URL` или `TEST_DATABASE_URL`; в CI backend-job поднимает `postgres:16`): регистрация → код → вход, повтор кода, сгорание кода после 5 ошибок, сброс пароля, привязка OAuth-аккаунтов и одноразовость `state`; unit/component-тесты фронтенда (Vitest: cloud API/store, парсинг OAuth-фрагмента, формы `SettingsView.test.ts`) и 4 e2e-сценария `e2e/auth.spec.ts` (регистрация с кодом, восстановление пароля, start-редирект Google + отказ по чужому state, показ OAuth-ошибки из фрагмента).

## Деплой

Конфигурация деплоя — один манифест и один env-файл:

- `deploy/deployment.yaml` — единый манифест Kubernetes/k3s: Namespace, Secret'ы (`furniture-db`, `furniture-backend`), PostgreSQL (StatefulSet + PVC), backend (Deployment + Service), web (Deployment + Service, NodePort), плюс опциональный HTTPS-блок (ClusterIssuer cert-manager, Traefik Middleware/Ingress). Плейсхолдеры `${NAME}` подставляются из env-файла.
- `deploy/.env` — параметры окружения: `REPO`/`TAG` образов, `NAMESPACE`, `WEB_NODE_PORT`, `KUBE_DNS_IP`, PostgreSQL (`POSTGRES_*`, `DB_STORAGE`), backend (`JWT_SECRET`, `CORS_ORIGINS`, `RUST_LOG`), HTTPS (`HTTPS_ENABLED`, `DOMAIN`, `ACME_EMAIL`, `ACME_SERVER`, `CERT_MANAGER_VERSION`). Шаблон — `deploy/.env.example`; сам `.env` в git не коммитится.

Локально из репозитория (нужен доступ к `kubectl`):

```bash
cp deploy/.env.example deploy/.env   # заполнить секреты (или сгенерировать: openssl rand -hex)
./deploy/deploy.sh                   # отрендерить манифест из .env, применить, дождаться rollout
```

На k3s-ноде первичная настройка/обновление:

```bash
curl -fsSL https://raw.githubusercontent.com/Pavelzzzzz/furniture-designer/main/deploy/setup-node.sh | sudo bash
```

Скрипт устанавливает `/usr/local/bin/furniture-deploy.sh` + systemd-таймер (каждые 2 мин), кладёт в `/opt/furniture-designer/` `deployment.yaml`, `deploy.sh`, `.env.example`; при первом запуске создаёт `/opt/furniture-designer/.env` (chmod 600) со случайными `POSTGRES_PASSWORD` и `JWT_SECRET` (существующий `.env` не перезаписывается), применяет стек и запускает CD.

Дальше:

1. Push в `main` → CI собирает и пушит `ghcr.io/<repo>:latest` и `ghcr.io/<repo>-backend:latest` (плюс `:sha-<sha>`).
2. Таймер запускает `furniture-deploy.sh`: рендерит `deployment.yaml` из `.env` и применяет манифест при каждом запуске (изменения env/манифеста подхватываются без смены образа), сравнивает digest обоих образов в GHCR, делает `rollout restart`, ждёт `rollout status` и проверяет smoke-тест (для web — под на нужном digest и entry-bundle на месте; для backend — digest пода).
3. Изменение параметров: редактируйте `/opt/furniture-designer/.env` и запускайте `sudo /opt/furniture-designer/deploy.sh` (манифест применится, rollout'ы дождутся готовности; смена пароля БД/JWT перезапустит backend через annotation `config-hash`).
4. Web отдаётся nginx на `NodePort` из `WEB_NODE_PORT` (по умолчанию 30100) и проксирует `/api/` на сервис `furniture-backend`.

### HTTPS

В `/opt/furniture-designer/.env` (или `deploy/.env`) задайте:

```bash
HTTPS_ENABLED=true
DOMAIN=furniture.example.com
ACME_EMAIL=admin@example.com
```

и выполните `sudo /opt/furniture-designer/deploy.sh` (или `./deploy/deploy.sh`). Скрипт поставит cert-manager, если его нет, применит `ClusterIssuer` Let's Encrypt, `Middleware` редиректа HTTP→HTTPS и `Ingress` с TLS из `deployment.yaml`, и дождётся выпуска сертификата. Требования: DNS-запись домена указывает на ноду, порты 80/443 доступны из интернета (Let's Encrypt HTTP-01). Для отладки можно задать `ACME_SERVER=https://acme-staging-v02.api.letsencrypt.org/directory`. NodePort при этом остаётся доступен по HTTP для локальной сети.

### Безопасность

- `nginx.conf` + `nginx-security-headers.conf`: CSP (`script-src 'self'`, без eval), `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS (эффективен на HTTPS-эндпоинте).
- Бэкенд: `CORS_ORIGINS` вместо разрешения любых origin, проверка минимальной длины `JWT_SECRET`; коды подтверждения/сброса хранятся как Argon2-хеши, одноразовые, с TTL 15 минут и лимитом попыток; OAuth `state` одноразовый; `dev_code` в ответах отдаётся только при явном `AUTH_DEV_EXPOSE_CODES=1`. При деплое в прод задайте `SMTP_*`, `PUBLIC_BASE_URL` и `OAUTH_GOOGLE_*` (шаблон — `backend/.env.example`); шаблоны `deploy/` эти переменные пока не пробрасывают — их нужно добавить при выводе деплоя в прод.

## Карты производства (фаза 2)

Раздел «Производственные карты» (NestingView) строит производственные документы проекта:

- **Раскрой** — детали группируются по материалу (`materialId`), каждый материал раскраивается на своих листах (`material.sheetSize`, по умолчанию 2800×2070 мм). Алгоритмы раскроя (10 вариантов, guillotine по умолчанию), пропил, поворот 90°. Статистика: деталей, листов, отход в м² и в валюте цены листа. SVG-карта каждого листа с позициями деталей и утилизацией.
- **Присадка** — `engine/boring.ts` считает отверстия по отраслевому стандарту 32-й системы (EN 14793): боковины — колонна Ø5 мм (первое отверстие 37 мм от переднего края, шаг 32 мм); фасады — чашки петель Ø35 мм (глубина 12.5 мм, центр 20.5 мм от кромки, крайние петли в 100 мм от краёв; 2 петли до 2000 мм высоты, 3 — выше). Роль панели определяется по имени детали. Число отверстий попадает в строку услуги `boring` сметы (`buildQuoteRequest`/`localQuote`) и сравнивается между поставщиками в ExportView. Карты присадки на вкладке «Присадка» масштабируются под карточку (до 460×520 px), детали без отверстий скрыты; значки Ø5 (синие) и Ø35 (красные с перекрестием) имеют минимальный читаемый радиус, подписаны и сопровождаются легендой.

SVG-генераторы (`engine/viz/svg.ts`) — чистые функции без DOM: `sheetMapSvg`, `boringMapSvg`; встраиваются в UI через `v-html`.

## E2E: П-образная кухня (фаза 3)

`apps/web/e2e/ushape-kitchen.spec.ts` — эталонный пользовательский сценарий, проходящий через UI с нового пустого проекта:

1. **Сборка**: 14 модулей добавляются кнопками палитры (`data-testid="palette-add-<type>"`): 2 угловых, 7 напольных, высокий шкаф, 2 навесных, тумба с ящиками и полка.
2. **П-образная раскладка**: для каждого модуля выбирается строка в дереве (`sidebar-tab-tree`, `.tree-item`) и задаются позиция X/Y/Z и поворот Y во вкладке «Свойства» (`prop-x/y/z/roty`) — три стороны кухни (задняя стенка, левая и правая с поворотами 0°/90°/270°) + навесной ряд над столешницей.
3. **Расчёт деталей**: кнопка «Рассчитать детали» (`generate-parts`).
4. **Производственные карты** (`/nesting`): ассерты статистики (листов, отход м², отверстия присадки, стоимость присадки), видимость SVG-карт раскроя и присадки.
5. **Смета из живого бэкенда** (`/export`): таблица `quote-table` заполняется ответом `POST /api/quote` (Postgres-прайс-бук), бейдж «цены поставщиков (БД)» подтверждает, что смета пришла с бэкенда; скачиваются `parts.csv`, `parts.dxf`, `furniture.glb`, `quote.csv` (`waitForEvent('download')`).
6. Ноль `pageerror` за весь прогон.

Дополнительный тест проверяет, что упрощённая П-образная кухня (6 модулей) тоже получает смету от бэкенда.

**Инфраструктура** (`playwright.config.ts`): массив `webServer` поднимает Rust-бэкенд (`cargo run`, env `DATABASE_URL`/`JWT_SECRET`/`BIND_ADDR`, а также `AUTH_DEV_EXPOSE_CODES=1`, `PUBLIC_BASE_URL=http://localhost:4173` и фиктивные `OAUTH_GOOGLE_CLIENT_ID`/`OAUTH_GOOGLE_CLIENT_SECRET` для тестов входа через Google — сам Google не вызывается, проверяются start-редирект и отказ по неизвестному state; e2e `auth.spec.ts` при заданном `E2E_BASE_URL` пропускается) и `vite preview --port 4173`; `preview.proxy` проксирует `/api` на бэкенд, поэтому тесты ходят в живой API. Для прогона против произвольного деплоя задайте `E2E_BASE_URL` (и `E2E_DATABASE_URL` при необходимости). Локально требуется запущенный Postgres (например, контейнер `fd-pg`). В CI (`.github/workflows/ci.yml`) e2e-job поднимает сервис `postgres:16` с `POSTGRES_PASSWORD=devpass`/`POSTGRES_DB=furniture`, собирает бэкенд (`cargo build`, миграции применяются при старте) и запускает Playwright. `Canvas3D` рендерит по требованию (кадр только при изменении сцены/камеры/пружин), поэтому e2e не тормозят из-за постоянного WebGL-рендера. На 4-vCPU CI-раннере параллельные Chromium со SwiftShader голодают: прогон идёт последовательно (`workers=1`) с увеличенными таймаутами (тест 180 с, expect 15 с), а при падении `playwright-report`/`test-results` загружаются артефактом действия — логи GitHub API без прав администратора не отдают.

## Скошенный угловой, тумба с ящиками и карго

Три новых параметрических модуля — пресеты (`cabinet/presets.ts`), генерация деталей (`generator.ts`), визуалы (`visuals.ts`), спецификации открытия (`animation/openings.ts`), подбор фурнитуры (`hardware/selector.ts`) и эргономика:

- **Скошенный угловой** (`corner_angled`, 900×850×900, `chamfer: 500`): фасад с диагональю 45°, развёрнутый в комнату через `VisualBox.rotationY`; ступенчатая полка; анимация петельного фасада учитывает поворот модуля.
- **Тумба с ящиками** (`drawer_unit`, 600×850×600, `drawerCount: 3`): каждый ящик — отдельная спецификация открытия на направляющих.
- **Карго** (`cargo`, 250×2100×550): узкая выдвижная колонна-корзина (`shelfCount: 4`, `doorCount: 1`).

## Витринная кухня: e2e со скриншотами (`docs/showcase/`)

`e2e/showcase-kitchen.spec.ts` собирает через UI кухню, где представлены все ключевые типы модулей — скошенный и классический угловые, тумба с ящиками, два карго, напольные и навесные шкафы, высокий шкаф, открытая полка:

1. Добавление всех 12 модулей кнопками палитры, расстановка через вкладку «Свойства» (X/Z/Y, повороты, ширина навесных).
2. Материалы: удаление белого МДФ-фасада и выбор ЛДСП «Дуб натуральный» — фасады берут выбранный материал (`materialForRole`).
3. «Рассчитать детали», затем скриншоты: 3D в фоторежиме, план 2D, панель «Анимация» с полным открытием/закрытием (живые доли доходят до 100% и 0%).
4. `/nesting` — карты раскроя; `/export` — смета из живого бэкенда: `.source-badge` на месте.
5. Ноль `pageerror`. Снимки сохраняются в `docs/showcase/` только при `SHOWCASE_SCREENSHOTS=1`:

| 3D (фотореализм) | План 2D |
|---|---|
| ![Кухня 3D](./docs/showcase/kitchen-3d.png) | ![План кухни](./docs/showcase/kitchen-plan.png) |

| Открытие всех элементов | Раскрой | Смета из БД |
|---|---|---|
| ![Открытия](./docs/showcase/kitchen-openings.png) | ![Раскрой](./docs/showcase/kitchen-nesting.png) | ![Смета](./docs/showcase/kitchen-export.png) |

### Галерея сценариев (`e2e/showcase-gallery.spec.ts`)

Дополнительные витринные сценарии на общих хелперах (`e2e/helpers/kitchen.ts`): «Компактная линейная кухня» (ряд + мойка и варочная панель), «Кухня с островом» (задний ряд, высокий шкаф и остров с техникой), «Колонна со встроенной техникой» (духовой шкаф 750 мм + микроволновка 1350 мм в высокой колонне) и сценарий свой модуля из конструктора со схемой сборки. Встроенная мебель: «Встроенный гардероб в нише» (шкафы с фасадами, ящичная тумба и открытая секция полок), «П-образная гардеробная» (три стены высокими шкафами) и «Шкаф с раздвижными дверями» (правый шкаф с параметром `doorType: 'sliding'` — створки на двух треках в корпусе, без отдельного «летающего» полотна). Скриншоты — так же под `SHOWCASE_SCREENSHOTS=1` (`gallery-*.png`).

## Каталог техники (фаза 6)

Встроенный каталог бытовой техники — чистые данные в `engine/appliances/catalog.ts` (без DOM/Three.js):

- 5 категорий (`APPLIANCE_CATEGORIES`): холодильники, духовые шкафы, варочные панели, микроволновки, мойки — по 3 реальные модели в каждой (15 моделей: Samsung, LG, Bosch, Electrolux, Hansa, Franke, Omo, Elba). У модели: `id`, бренд, код модели, полное название, габариты (мм), отделка (`white`/`steel`/`black`), энергокласс, мощность, особенности и по два предложения магазинов (`5element.by`, `21vek.by`, стартовые цены в BYN).
- `applianceBestOffer`/`appliancePrice` выбирают лучшее предложение; `applianceCategoryKey(id)` даёт префикс строки сметы `appliance:<id>`, обратные функции — `applianceIdFromCategory`, `applianceLabelFromCategory`, `applianceCategoryMeta`.
- `engine/appliances/module.ts`: `applianceToModule(model, existing)` → модуль типа `appliance` с типовой элевацией по категории (`APPLIANCE_ELEVATION`: холодильник 0, духовой шкаф 750, варочная панель 850, микроволновка 1350, мойка 650 мм) и позицией справа от уже стоящих модулей (центр по X, Z = 0).
- Визуалы (`engine/cabinet/visuals.ts`): собственные роли материалов `steel`/`glass`/`enamel` и геометрия по категориям (`applianceBoxes` — корпус, стекло, ручки, конфорки); `photoreal.ts` задаёт PBR-параметры ролей, `Canvas3D` — их цвета в схематичном режиме.
- Смета (`engine/pricing/quote.ts`): модули `appliance` собираются в строки `hardware` с категорией `appliance:<id>` (количество — по числу одинаковых моделей); бэкенд сопоставляет их по `category` так же, как фурнитуру. `backend/migrations/004_appliances.sql` сеет поставщиков `5element`/`21vek` и 24 цены техники для 12 моделей четырёх категорий (идемпотентно за счёт уникального индекса + `ON CONFLICT DO NOTHING`); для моек строк прайс-бука в БД пока нет. `localQuote` оставлена только как чистая функция для юнит-тестов (`quote.test.ts`) — в рантайме смета приходит исключительно с бэкенда. `pricing.rs` покрыт тестом выбора лучшей цены для `appliance:*`.
- UI: вкладка сайдбара «Техника» (`AppliancePanel.vue`: фильтры по категориям, карточки с двумя ценами и бейджем «лучшая», кнопка «Добавить в проект»); кнопка `palette-add-appliance` в палитре добавляет духовой шкаф по умолчанию; в «Свойствах» модуля техники показывается карточка модели (`prop-appliance-info`) вместо корпусных параметров; в `ExportView` строка сметы подписана «… (техника)», в CSV-смете техника идёт группой `техника`.
- Тесты: `engine/appliances/catalog.test.ts` (7), `module.test.ts` (3), `quote.test.ts` (+2), `visuals.test.ts`/`photoreal.test.ts` (геометрия и PBR ролей), component-тест `AppliancePanel.test.ts` (5, `@vue/test-utils` + `happy-dom`) и e2e `appliances.spec.ts` (2 сценария: каталог/фильтры/добавление и смета из живого бэкенда с CSV).

## Импорт техники по ссылке (фаза 7)

Модели техники можно импортировать прямо со страниц магазинов 5element.by и 21vek.by — ссылка вставляется во вкладке «Техника»:

- **Бэкенд-прокси** (`backend/src/routes/appliance_import.rs`): `POST /api/import/appliance {url}` → `{url, html}`. Серверный whitelist хостов (`5element.by`, `www.5element.by`, `21vek.by`, `www.21vek.by`) блокирует SSRF-запросы к внутренним адресам; таймаут 15 с, до 5 редиректов, лимит 4 МБ. Покрыт 5 unit-тестами (`cargo test`).
- **Парсинг** (`engine/appliances/import.ts`, чистые функции): schema.org JSON-LD (`@type: Product` в объекте или массиве, brand как строка или объект, offers.price строка/число, `additionalProperty`) + fallback на meta-теги/og; адаптеры магазинов нормализуют габариты (см → мм), мощность (Вт отдельным хелпером `parsePlainWatts`), предложения. Идентификатор импорта — `import:<store>:<sku|model|slug>` (санитизированный), не коллидирует со встроенными id; повторный импорт той же ссылки заменяет модель (дедупликация).
- **Реестр** (`engine/appliances/imported.ts`): overlay поверх встроенного каталога с persist в localStorage; реактивность UI — через стор `stores/appliances.ts` (`importFromUrl`, `removeImported`).
- **UI** (`AppliancePanel.vue`): поле ввода ссылки, кнопка импорта, индикатор ошибки, бейдж «импортировано», кнопка удаления; импортированные модели получают строку сметы `appliance:<id>` (после удаления строка остаётся с сырой категорией — смета не ломается).
- **E2E** (`e2e/import.spec.ts`): импорт 5element.by (смета живого бэкенда, persistence после reload, дедупликация, удаление) и 21vek.by + негативные сценарии (HTML без Product, чужой хост).

## Конструктор модулей и схемы сборки (фаза 11)

Свободный конструктор корпусов и разнесённые assembly-схемы для сборки на месте:

- **Тип `custom`** («Свой модуль»): полностью свободная панельная конструкция — пользователь вручную добавляет панели (`PanelDef`: позиция/размер в локальных координатах модуля, толщина = меньшая из сторон). Пресет-заготовка 800×720×600 с двумя боковинами и полкой; детали генерируются по фактическим панелям (`cabinet/custom.ts`), визуалы рисуются строго по ним.
- **Структурный движок** (`engine/structural.ts`): `moduleFastenerPlan(mod)` — точное количество конфирматов/эксцентриков/шурупов по соединениям корпуса (заменяет грубую оценку «8+4 на модуль» в подборе фурнитуры → влияет на смету); нормы нагрузки полок по типу использования (~30 кг/м посуда), `maxShelfSpanForLoad` (прогиб ∝ нагрузка·пролёт⁴/толщина³), `shelfCheckForModule`, `structuralIssuesForProject` (пролёты полок, широкий навесной шкаф). Тип `custom` намеренно исключён из `CARCASS_TYPES`: свободные панели не дают соединений — план крепежа нулевой, пока связи не заданы явно.
- **Вкладка «Конструктор»** (`ConstructorPanel.vue`, testid `sidebar-tab-constructor`): замечания по всему проекту + список полок корпусных модулей с редактируемой нагрузкой (`shelfLoadKgPerMeter`, пересчёт замечаний на лету).
- **Схемы сборки** (`engine/assembly.ts`): разнесённая изометрия (px=(x−y)·cos30, py=(x+y)·sin30−z), подписи деталей с выносными линиями и значки крепежа в узлах по `moduleFastenerPlan`; модалка на модуль (`AssemblyModal.vue`, кнопка ⛶ в дереве модулей) с экспортом SVG/PNG (`utils/svgExport.ts` — сериализация через canvas, без headless-браузера).
- **PDF-инструкция проекта** (`engine/export/instructionPdf.ts` + `jspdf`): по странице на модуль; страницы растеризуются через canvas (стандартные шрифты jsPDF не содержат кириллицу), в карточке «Инструкция сборки (PDF)» на `/export`.
- **Тесты**: unit — `structural.test.ts`, `selector.test.ts` (точный крепёж → смета), `assembly.test.ts` (6, включая пустую схему кастомного модуля без панелей), `instructionPdf.test.ts`; e2e `constructor-assembly.spec.ts`: широкий шкаф → замечание пролёта → правка нагрузки 45 кг/м → модалка схемы + экспорт SVG/PNG → PDF-инструкция проекта.

## База знаний на бэкенде и облачные проекты (фаза 12)

Принцип Local-first снят: справочные данные и проекты живут на сервере.

- **Миграция `006_knowledge_base.sql`**: таблицы `kb_materials` (материалы/декоры), `kb_appliances` (техника), `kb_hardware` (фурнитура, `specs` JSONB, `compatible_with`), `kb_module_presets` (пресеты модулей); сиды статических TS-каталогов идемпотентны (`ON CONFLICT DO NOTHING`); `users.is_admin` + env `ADMIN_EMAILS` — роль администратора.
- **Нормализация БД (`007_db_normalization.sql`)**: ENUM `currency_code` для валют прайс-бука и каталогов; цены материалов хранятся только в `material_prices` (`kb_material_id` со ссылкой на `kb_materials`, в API каталога проецируются как `price_per_sheet`/`currency`); `kb_materials.supplier_id` — FK на `suppliers` (добавлены 7 поставщиков из `vendor`); `offers` техники вынесены из JSONB в таблицу `kb_appliance_offers` с каскадным удалением; добавлен `material_prices.type`.
- **API**: публичные `GET /api/kb/{materials|appliances|hardware|presets}`; админ-CRUD `PUT`/`DELETE` под `AdminUser`-извлечением (403 без `is_admin`), валидация enum-полей. Покрыто backend-тестами (cargo).
- **Фронтенд**: типизированный клиент `engine/cloud/kbApi.ts`; стор `stores/kb.ts` (raw-DTO + computed engine-списки, `load()` без fallback, error-баннер с «Повторить»); панели материалов/техники/пресетов читают каталоги из стора; статические TS-каталоги остались фикстурами для unit/e2e и опорными данными сидов.
- **Админка** (`views/AdminView.vue`, роут `/admin`, вкладка «База знаний» в шапке только при `cloudStore.isAdmin`): таблицы и формы создания/редактирования/удаления всех четырёх каталогов.
- **Облачные проекты**: автосейв в аккаунт с debounce (`stores/cloud.ts` — `scheduleAutosave`, тихое сохранение) при авторизации; без логина проект живёт только в памяти вкладки; localStorage-ключ `furniture-project` больше не пишется (legacy-проект мигрирует при входе). Реестр импорта техники (`engine/appliances/imported.ts`) — пользовательские данные, остаётся в localStorage.
- **Смета**: из стора `pricing` удалён fallback (`usingLocalFallback`) и бейдж «локальный расчёт» в ExportView; `requestQuote` возвращает ошибку для UI.

## План развития (фазы)

| Фаза | Содержание | Статус |
|---|---|---|
| 1 | Цены/бэкенд/варианты закупки: прайс-бук поставщиков РБ (материалы EGGER/Kronospan/Lamarty/Swisspan, фурнитура Blum/Hettich/GTV/Boyard, подрядчики распил/кромка/присадка proraspil/mebelkoff/s-kupe/hlz/mile), `GET /api/prices`, `POST /api/quote` (сравнение вариантов, лучший — `is_best`, ответ в BYN, курс валют через `rates`), таблица сметы в ExportView с радио-выбором поставщика, ставки услуг в Settings (локальный расчёт удалён из рантайма: `localQuote` — только юнит-тесты) | ✅ готово |
| 2 | Карты производства: раскрой по материалу (листы привязаны к декору), отход в м²/BYN, присадки (32-я система, Ø5, Ø35 чашки) — `engine/boring.ts`, SVG-карты раскроя/присадки в NestingView | ✅ готово |
| 3 | E2E (Playwright): П-образная кухня 14 модулей через UI → смета из живого бэкенда → экспорт файлов распила/присадки | ✅ |
| 4 | Фотореалистичный рендер в интерьере (после зелёного e2e, вне тестов); апгрейд: закруглённые панели (`RoundedBoxGeometry`), GTAO-композитор с MSAA-fallback, ACES-тонмаппинг, тёплый свет, clearcoat-глянец фасадов, процедурные текстуры (`render/textures.ts`) | ✅ готово |
| 5 | Анимация и физика: пружинная физика открытия (`engine/animation/spring.ts`, полунеявный Эйлер + упор 0/1 с отскоком), спецификации открытия дверей/створок/ящиков (`openings.ts`: петля 110°–170°, ход ящика, раздвижная створка), коллизии OBB+SAT (`collision.ts`), эргономика (`ergonomics.ts`: рабочая поверхность 850–910 мм, проход ≥900 мм, коллизии при открытии), стор `stores/animation.ts`, вкладки «Анимация» и «Эргономика» в сайдбаре, e2e `openings.spec.ts`; анимация не зависит от частоты кадров — фиксированные субшаги интегрирования при больших dt | ✅ готово |
| 6 | Каталог техники: встроенные модели (холодильник, духовой шкаф, варочная панель, микроволновка, мойка — реальные Samsung/LG/Bosch/Electrolux/Hansa/Franke/Omo/Elba, 5 категорий / 15 моделей, 2 магазина РБ), модуль `appliance` с элевацией и материалами сталь/стекло/эмаль, вкладка «Техника» с фильтрами, строки `appliance:<id>` в смете (`004_appliances.sql` + бэкенд-тест), component- и e2e-тесты | ✅ готово |
| 7 | Импорт техники по ссылке: бэкенд-прокси `POST /api/import/appliance` с whitelist хостов (SSRF-защита), парсинг schema.org JSON-LD и meta-тегов на фронтенде (`engine/appliances/import.ts`), адаптеры 5element.by/21vek.by, overlay-реестр импорта с localStorage, unit/component/e2e-тесты | ✅ готово |
| 8 | Аутентификация: подтверждение email кодом при регистрации (SMTP через lettre + console-fallback), восстановление пароля по коду из email, вход через Google OAuth2 (authorization code flow, одноразовый state), rate-limit, миграция `005`, UI в «Настройках», unit/backend-интеграционные/e2e-тесты | ✅ готово |
| 9 | Новые типы модулей: скошенный угловой (`corner_angled`), тумба с ящиками (`drawer_unit`), карго (`cargo`) — пресеты, детали, визуалы с `rotationY`, открытие, фурнитура, эргономика; тесты обновлены | ✅ готово |
| 10 | Витринная кухня: e2e всех типов модулей через UI → живая смета + скриншоты в `docs/showcase/`; читаемость тёмной темы; хардкниг CI для 4-vCPU раннеров (последовательный прогон, увеличенные таймауты, артефакты при падении) | ✅ готово |
| 11 | Конструктор модулей и схемы сборки: свободный тип `custom` (панели вручную), структурный движок (`structural.ts`: точный крепёж → смета, нормы полок ~30 кг/м, замечания пролётов), вкладка «Конструктор», разнесённые изометрические assembly-схемы с экспортом SVG/PNG и PDF-инструкция проекта (jspdf + canvas-растеризация кириллицы); unit/component/e2e-тесты | ✅ готово |
| 12 | База знаний на бэкенде: миграция `006` (kb_materials/kb_appliances/kb_hardware/kb_module_presets), публичные `GET /api/kb/*` + админ-CRUD с ролью `is_admin`/`ADMIN_EMAILS`, стор `stores/kb.ts` и клиент `kbApi.ts`, админ-страница `/admin`, автосейв проектов в облако, удаление локального fallback сметы | ✅ готово |

Тестовый слой растёт вместе с фазами: unit (Vitest) + component (`@vue/test-utils` + `happy-dom`, файл помечается `// @vitest-environment happy-dom`) + backend (`cargo test`) пишутся рядом с кодом; e2e — Playwright; полный CI (GitHub Actions) блокирует мерж при красных тестах.
