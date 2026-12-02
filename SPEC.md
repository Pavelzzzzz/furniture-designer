# ТЗ: Онлайн-конструктор мебели 2D/3D → Раскрой + Присадка (Basis-Mebelshchik)

**Версия:** 0.1 (draft)  
**Дата:** 2026-12-02  
**Статус:** MVP scope definition

---

## 1. Проблема и цель

**Проблема:** Плотники, малые мебельные цеха и DIY-энтузиасты тратят часы на ручной расчёт раскроя, подбор фурнитуры и подготовку файлов для станка (Basis, Homag, Biesse и др.). Ошибки → брак, переделки, потери материала.

**Цель:** Веб-приложение (local-first, без обязательного бэкенда), где пользователь:
1. Собирает шкаф/кухню/прикроватник в 3D-редакторе (drag-and-drop, параметрические модули).
2. Получает оптимальный раскрой листов (гульотинный / free nesting) + кромки.
3. Получает ведомость фурнитуры с автоподбором (Blum, Hettich, GTV, Boyard).
4. Экспортирует production-пакет: `.dxf`/`.csv`/`.xlsx` (Basis-совместимый), `.nc` (G-code), 3D-просмотр (GLB).

**Успех MVP:** Пользователь за 5 минут делает стандартный шкаф-купе (2 м × 2.4 м × 0.6 м) → получает валидные файлы для Basis, которые импортируются без ошибок.

---

## 2. Целевые пользователи

| Сегмент | Боль | Что важно |
|---|---|---|
| Малые цеха (2–10 чел.) | Ручной раскрой в Excel, ошибки, нет времени на CAD | Скорость, Basis-совместимость, цены материалов |
| Плотники-одиночки | Сложные CAD (Basis, K3-Furniture) — дорого, долго учиться | Простой UI, локальная работа, бесплатно |
| DIY / ремоделлеры | Хочется «сам собрал — сам распилил» | Наглядный 3D, инструкция сборки, остатки |

---

## 3. Функциональные требования (MVP)

### 3.1 Редактор corpses (корпусной мебель)
- **Типы модулей:** Шкаф-купе, раздвижная дверь, распашная дверь, ящик, полка, настенник, кухонный низ, угловой модуль.
- **Параметры:** Внешние габариты (W/H/D), толщины стенок/задней стенки/фасадов, отступы, отверстия под фурнитуру (системные 32 мм).
- **Снапы/магниты:** Привязка модулей друг к другу, к стенам, к полу/потолку.
- **3D-визуализация:** Three.js (R3F), PBR-материалы (ЛДСП, МДФ, зеркало, стекло), освещение, ортографическая/перспективная камера.
- **2D-проекции:** Вид сверху, фасады, разрезы — синхронизированы с 3D.

### 3.2 Движок раскроя (Nesting)
- **Алгоритмы:**
  - *Guillotine* (гильотинный) — для панельных пилорама, быстрый, предсказуемый.
  - *Free / Irregular nesting* (DeepNest-style) — для фигурных деталей, выше выработка.
- **Вход:** Список деталей (W×H×кол-во, материал, кромка по краям, направление волокна).
- **Выход:** Раскройные карты (лист → размещенные детали), остатки, статистика выработки (%).
- **Ограничения:** Кромка (0.4/1/2 мм), направление текстуры, минимальный зазор пилы (3–5 мм), приоритет деталей.

### 3.3 Фурнитура (автоподбор)
- **Категории:** Петли (Blum CLIP top, Hettich Sensys), направляющие ящиков (Tandem, Quadro, Movento), системы распашных/раздвижных дверей, ножки/площадки, confirmit-ы, эксцентрики, подъёмники (Aventos).
- **Логика:** По габаритам фасада/ящика + типу модуля → список позиций с артикулами, кол-вом, ценой.
- **Экспорт:** Excel/CSV (артикул, наименование, кол-во, цена, сумма), 1C/МойСклад XML.

### 3.4 Экспорт в производство
| Формат | Назначение | Примечание |
|---|---|---|
| `.dxf` | Контуры деталей для любых CAM | Базовый, Basis импортирует |
| `.csv` / `.xlsx` | Ведомость деталей + фурнитуры | Basis: «Импорт из Excel» |
| `.bpp` | Нативный Basis | Только через COM-API (Windows); MVP — **не делаем**, даём DXF+CSV |
| `.nc` (G-code) | Прямо на станок (Biesse, Homag, SCM) | Опционально, постпроцессор |
| `.glb` / `.usdz` | 3D-просмотр клиентом (веб/AR) | Three.js export |

### 3.5 Библиотека материалов
- ЛДСП (EGGER, Kronospan, Lamarty — декоры, толщины 10/16/18/22/25 мм).
- МДФ (покрасочное, ламинированное).
- Акрил, PET, стекло (фасады).
- Кромка (ABS, ПВХ, меламиновая, акрил) — цвета, толщины.
- Столешницы (постформинг, керамика, кварц).
- **Цены:** Ручной ввод + парсинг прайсов (опционально).

---

## 4. Нефункциональные требования

| Требование | Значение |
|---|---|
| **Local-first** | Работает офлайн (PWA), данные в IndexedDB / localStorage |
| **Производительность** | Раскрой 100 деталей < 2 с (WebWorker), 3D 60 fps на среднем ноутбуке |
| **Браузеры** | Chrome 110+, Firefox 110+, Safari 16+, Edge 110+ |
| **Разрешения** | 1366×768 минимум, адаптив до 4K |
| **Доступность** | WCAG 2.1 AA (контраст, клавиатура, screen reader) |
| **Безопасность** | CSP, нет eval, зависимости аудируются (npm audit) |

---

## 5. Технический стек

| Слой | Технология | Обоснование |
|---|---|---|
| **Build/Dev** | Vite 5 + TypeScript 5 | Быстрый HMR, нативный TS, оптимизация prod |
| **Framework** | Vue 3 (Composition API, `<script setup>`) | Меньше boilerplate, отличный DX, reactivity |
| **3D** | Three.js r160 + @vueuse/three / TresJS | Декларативный Three.js в Vue, Typescript-first |
| **2D Canvas** | Fabric.js 6 / Konva | Интерактивные раскройные карты, drag, zoom |
| **State** | Pinia 2 | Простой, типизированный, SSR-ready |
| **Nesting Engine** | WebWorker + `rectpack` / `nesting.js` / порт DeepNest | Off main thread, WASM опционально |
| **Export** | `dxf-writer`, `xlsx`, `jszip` | Проверенные либы, нулевые нативные депы |
| **PWA** | Vite PWA plugin (Workbox) | Service worker, offline, install prompt |
| **Testing** | Vitest (unit), Playwright (e2e) | Быстрые, современные |
| **Lint/Format** | ESLint (Vue/TS), Prettier, @antfu/eslint-config | Единый стиль, автофикс |
| **Package Manager** | pnpm 9 | Быстрее, строже, меньше disk usage |

---

## 6. Структура репозитория (monorepo-ready)

```
furniture-designer/
├── SPEC.md                    # Это документ
├── package.json               # Root workspace (pnpm)
├── pnpm-workspace.yaml
├── tsconfig.json              # Base TS config
├── .eslintrc.cjs
├── .prettierrc
├── vite.config.ts             # Root vite config (для общих плагинов)
├── apps/
│   └── web/                   # Основное SPA приложение
│       ├── index.html
│       ├── package.json
│       ├── vite.config.ts
│       ├── tsconfig.json
│       ├── public/            # Static assets, manifest.json
│       ├── src/
│       │   ├── main.ts        # Entry point
│       │   ├── App.vue
│       │   ├── styles/        # Global CSS, variables, reset
│       │   ├── components/    # Shared UI components
│       │   │   ├── ui/        # Buttons, inputs, modals, tooltips
│       │   │   ├── layout/    # Header, Sidebar, CanvasToolbar
│       │   │   └── feedback/  # Toasts, loaders, progress
│       │   ├── composables/   # Vue composables (useCanvas, useNesting, etc.)
│       │   ├── stores/        # Pinia stores (project, materials, hardware, ui)
│       │   ├── engine/        # Core logic (не Vue-specific)
│       │   │   ├── geometry/  # 2D/3D primitives, transforms, CSG
│       │   │   ├── cabinet/   # Parametric cabinet modules
│       │   │   ├── nesting/   # Nesting algorithms (guillotine, free)
│       │   │   ├── hardware/  # Hardware catalog & auto-selection
│       │   │   └── export/    # DXF, CSV, XLSX, GLB, NC writers
│       │   ├── views/         # Page-level components
│       │   │   ├── EditorView.vue
│       │   │   ├── NestingView.vue
│       │   │   ├── HardwareView.vue
│       │   │   ├── ExportView.vue
│       │   │   └── SettingsView.vue
│       │   ├── router/        # Vue Router
│       │   └── workers/       # WebWorker entry points (nesting.worker.ts)
│       └── tests/
├── packages/                  # Shared packages (future)
│   └── core/                  # Engine as standalone npm package
└── docs/
    ├── architecture.md
    ├── nesting-algorithms.md
    ├── hardware-catalog.md
    └── export-formats.md
```

---

## 7. MVP Roadmap (3 недели)

### Неделя 1: Фундамент + Параметрический шкаф
- [ ] Инициализация pnpm workspace + Vite + Vue 3 + TS + TresJS + Pinia
- [ ] Базовый UI: 3D-сцена (Three.js), панель модулей, инспектор свойств
- [ ] Модуль `Cabinet` (корпус + полки + перегородки) → генерация деталей (BOM)
- [ ] Сериализация проекта в JSON (localStorage)

### Неделя 2: Раскрой + Фурнитура
- [ ] WebWorker для nesting (guillotine first)
- [ ] Визуализация раскройных карт (Fabric.js 2D canvas)
- [ ] Каталог фурнитуры (JSON) + автоподбор для шкафа-купе
- [ ] Экспорт DXF + CSV (Basis-тестовый импорт)

### Неделя 3: Polish + PWA + Документация
- [ ] Free nesting (DeepNest порт) — опционально, за флагом
- [ ] PWA (offline, install), настройки материалов/цен
- [ ] 3D-экспорт GLB, просмотр остатков
- [ ] README, CONTRIBUTING, пример проекта `demo-cabinet.json`
- [ ] Деплой на GitHub Pages / Netlify (static)

---

## 8. Риски и митигации

| Риск | Вероятность | Влияние | Митигация |
|---|---|---|---|
| Basis `.bpp` закрыт, DXF импорт баговый | Высокая | Блокер | MVP = DXF+CSV; `.bpp` — отдельный таск (COM/Windows runner) |
| Nesting quality < ручного | Средняя | Пользователь уйдёт | Бенчмарки на реальных корпусах; ручная корректировка карт в UI |
| Three.js производительность на слабых GPU | Средняя | Лаги | LOD, инстансинг, упрощённые материалы, `canvas` рендер только при изменении |
| WebWorker + WASM сложность | Низкая | Задержка | Сначала чистый TS guillotine; WASM — потом |
| Фурнитура: сотни SKU, сложные правила | Высокая | Недоделка | MVP: только Blum Tandem + CLIP top + базовые confirmit-ы; расширяемо через JSON |

---

## 9. Критерии приёмки MVP (Definition of Done)

1. **Создать шкаф-купе 2000×2400×600** за ≤ 5 мин (новый пользователь).
2. **Раскрой 18-мм ЛДСП** → ≥ 85% выработка (guillotine) / ≥ 90% (free).
3. **Экспорт DXF + CSV** → импорт в Basis-Mebelshchik v15+ без ошибок.
4. **Ведомость фурнитуры** → корректные артикулы Blum для 2-х дверц + 3-х ящиков.
5. **Offline**: полный цикл работает без интернета (PWA).
6. **Тесты**: unit coverage ≥ 70% для engine/, e2e — happy path.

---

## 10. Открытые вопросы (требуют решения до sprint planning)

1. **Монетизация:** Open source (MIT) + Pro-плагины (advanced nesting, BPP export) / SaaS / коробочная лицензия?
2. **Бэкенд:** Нужен ли для многопользовательского доступа, каталогов материалов, версионирования проектов?
3. **Локализация:** ru / en / by / kz — сразу или позже?
4. **Интеграция с 1С/МойСклад/Озон/Яндекс.Маркет** — в MVP или v1.1?

---

## 11. Ссылки и референсы

- **Basis-Mebelshchik:** Форматы импорта (DXF, CSV, XML), API (COM, недокументированный).
- **DeepNest:** https://github.com/deepnest/DeepNest (C# → порт на TS/WASM).
- **Nesting.js:** https://github.com/SheetJS/nesting.js (гульотинный, MIT).
- **rectpack:** https://github.com/anvaka/rectpack (простой bin packing).
- **cuttlefish:** https://github.com/cuttlefish-nesting/cuttlefish (Rust → WASM, irregular nesting).
- **Blum каталог:** https://www.blum.com/ru_RU/products/ (PDF/Excel каталоги).
- **EGGER/Kronospan декоры:** Публичные базы текстур (PBR maps).
- **TresJS docs:** https://tresjs.org/ (Vue + Three.js).

---

*Документ живой — обновляется по ходу разработки. Все изменения через PR с описаниемmotivation.*