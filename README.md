# furniture-designer

Онлайн-конструктор корпусной мебели: 2D/3D-сборка модулей → раскрой листов → ведомость фурнитуры → экспорт для производства. Local-first: данные проекта живут в браузере (`pinia` + `localStorage`), бэкенд необязателен.

Подробное ТЗ — в [SPEC.md](./SPEC.md).

## Возможности

- **Редактор**: 2D-виды «План / Фасад / Разрез» (fabric.js) и 3D-просмотр (Three.js / TresJS) с составной геометрией по типам модулей, магнитные снапы, undo/redo, горячие клавиши (Ctrl/Cmd+Z, стрелки, Delete).
- **Параметрические модули**: шкаф, шкаф-купе, ящик, полка, распашная/раздвижная дверь, настенник, кухонный низ — с пресетами размеров и генерацией деталей корпуса.
- **Раскрой**: гульотинный алгоритм (Web Worker), карты раскроя, выработка.
- **Фурнитура**: автоподбор по типам фасадов/ящиков (Blum, Hettich, GTV, Boyard).
- **Цены и материалы**: мультивалютность (BYN по умолчанию, RUB/USD/EUR, редактируемый курс), каталог материалов (EGGER, Kronospan, Lamarty, Swisspan) и поставщиков.
- **Экспорт**: DXF, CSV/XLSX, GLB.
- **PWA**: офлайн-кэш, установка на устройство.

## Стек

| Часть | Технологии |
|---|---|
| `apps/web` | Vue 3 + TypeScript + Vite, Pinia, Vue Router, fabric.js 6, Three.js / TresJS, xlsx, jszip |
| `backend/` | Rust (axum 0.7, sqlx/PostgreSQL, tokio) — заготовка API для multi-user режима |
| Инфраструктура | Docker (nginx), k3s, GHCR, GitHub Actions |

## Структура репозитория

```
apps/web/            SPA: src/ (components, stores, engine, views), e2e/ (Playwright), unit-тесты рядом с кодом
backend/             Rust API: src/, migrations/, .env.example
deploy/              k8s.yaml, скрипт и systemd-юниты автодеплоя
benchmarks/          Исследование алгоритмов раскроя (Python, rectpack)
.github/workflows/   CI: frontend + e2e + backend + Docker image → GHCR
Dockerfile           Сборка SPA и раздача через nginx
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
| `pnpm test` | unit-тесты (Vitest, `src/**/*.test.ts`) |
| `pnpm test:e2e` | Playwright-тесты (`E2E_BASE_URL` — проверить произвольный деплой) |
| `pnpm lint` / `pnpm format` | ESLint (@antfu, он же форматтер; `format` = `eslint . --fix`) |
| `pnpm typecheck` | `vue-tsc --noEmit` |
| `pnpm worker:build` | отдельная сборка Web Worker для раскроя |

## Бэкенд (заготовка)

```bash
cd backend
cp .env.example .env   # DATABASE_URL, BIND_ADDR, JWT_SECRET
cargo test && cargo run
```

Работает с PostgreSQL; SQL-миграция — `backend/migrations/001_create_projects.sql`. Сейчас фронтенд к API не обращается — интеграция запланирована в рамках multi-user режима.

## Деплой

1. Push в `main` → CI собирает и пушит образ `ghcr.io/<repo>:latest` (и `:sha-<sha>`).
2. На k3s-ноде systemd-таймер (`deploy/furniture-deploy.timer`, каждые 2 мин) запускает `deploy/furniture-deploy.sh`: сравнивает digest образа в GHCR с сохранённым, делает `rollout restart`, ждёт `rollout status` и прогоняет smoke-проверку (под на нужном digest, entry-bundle на месте).
3. Манифесты — `deploy/k8s.yaml`; приложение отдаётся nginx на `NodePort 30100` (см. `nginx.conf`).

Первый запуск на ноде — `deploy/setup-node.sh`.
