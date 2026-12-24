# HTTP API бэкенда

Документ описывает контракты Rust-бэкенда (`backend/`), правила
аутентификации/ошибок и интеграцию с фронтенд-клиентами
(`apps/web/src/engine/cloud/*`, `apps/web/src/stores/*`). Схема БД — в
[DATA_MODEL.md](./DATA_MODEL.md), алгоритмы сметы — в
[ENGINE_SPEC.md](./ENGINE_SPEC.md).

## 1. Общие соглашения

- **Базовый префикс:** `/api` (кроме `GET /health`).
- **Same-origin по умолчанию:** nginx проксирует `/api/` на backend; в dev
  `vite` проксирует `/api` на `http://localhost:3000`, `vite preview` — тоже.
  Публичный адрес API на фронтенде задаётся в «Настройках» (`apiBase`,
  по умолчанию `/api`).
- **CORS:** если `CORS_ORIGINS` пуст — CORS-слой ничего не разрешает
  (same-origin). Если задан список origin через запятую — разрешены только
  они, методы `GET, POST, PUT, DELETE`, любые заголовки.
- **Формат тел:** JSON (`Content-Type: application/json`) для всех
  JSON-эндпоинтов. Ответы с ошибкой — `application/json` вида:
  ```json
  { "error": "текст ошибки" }
  ```
  Исключения: `GET /health` и `GET /api/health` возвращают plain text `ok`;
  `POST /api/export/:format` возвращает plain text-заглушку.
- **Аутентификация:** `Authorization: Bearer <jwt>`. Токен — JWT HS256
  (`jsonwebtoken`), claims `{ sub: "<user uuid>", iat, exp }`, TTL 30 дней.
  Невалидный/просроченный/отсутствующий токен → `401 Unauthorized`.
- **Ошибки и статусы:**

  | Статус | Источник (`AppError`) | Пример сообщения |
  |---|---|---|
  | 400 | `BadRequest(msg)` | `Invalid email`, `Password must be 8-128 characters long`, `Invalid or expired code`, `Unknown format: xls` |
  | 401 | `Unauthorized` | `Unauthorized` (неверный пароль/токен) |
  | 403 | `Forbidden(msg)` | `Email not verified` |
  | 404 | `NotFound` | `Not found` (чужой/несуществующий проект, OAuth выключен) |
  | 409 | `Conflict(msg)` | `Email already registered` |
  | 429 | `TooManyRequests` | `Too many requests, try again later` |
  | 502 | `BadGateway(msg)` | ошибки загрузки страницы магазина при импорте |
  | 500 | `Db` / `Internal` | `Internal server error` (детали пишутся в лог) |

- **Rate limit:** in-memory sliding-window (`RateLimiter`, считает запросы в
  окне 15 минут; ключи — `code:<email>` и `verify:<email>`):
  - выдача кода (`resend-code`, `forgot-password`) — 5 запросов / 15 мин на email;
  - проверка кода (`verify-email`, `reset-password`) — 10 попыток / 15 мин на email.
  Превышение → `429`. Лимитер не распределённый (рассчитан на один инстанс).

## 2. Конфигурация бэкенда

Переменные читаются `Config::from_env()` (`backend/src/config.rs`); шаблон —
`backend/.env.example`.

| Переменная | Обяз. | Поведение |
|---|---|---|
| `DATABASE_URL` | да | Строка подключения PostgreSQL; при старте применяются миграции. |
| `JWT_SECRET` | да | Минимум 32 символа, иначе бэкенд не стартует. |
| `BIND_ADDR` | нет | По умолчанию `0.0.0.0:3000`. |
| `CORS_ORIGINS` | нет | Список origin через запятую; пусто — CORS выключен. |
| `PUBLIC_BASE_URL` | для OAuth | Публичный origin SPA (без завершающего `/`), используется для redirect после OAuth. |
| `SMTP_HOST` | нет | Если пусто — console-транспорт: коды пишутся в лог (`WARN ... code=...`). |
| `SMTP_PORT` | нет | По умолчанию `587`; `465` включает implicit TLS, иначе STARTTLS. |
| `SMTP_USER`, `SMTP_PASSWORD` | нет | Учётные данные SMTP. |
| `SMTP_FROM` | нет | Отправитель; по умолчанию `Furniture Designer <no-reply@localhost>`. |
| `OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GOOGLE_CLIENT_SECRET` | нет | Оба заданы → Google OAuth включён. |
| `OAUTH_GOOGLE_REDIRECT_URI` | нет | По умолчанию `${PUBLIC_BASE_URL}/api/auth/oauth/google/callback`. |
| `AUTH_DEV_EXPOSE_CODES` | нет | `1`/`true`/`yes` — добавляет `dev_code` в ответы выдачи кодов. Только dev/e2e! |
| `RUST_LOG` | нет | Env-фильтр `tracing` (по умолчанию `furniture_backend=debug,tower_http=debug`). |

Ограничения валидации конфига: при включённом Google OAuth обязателен
`PUBLIC_BASE_URL` (даже если `redirect_uri` переопределён — он нужен как
адрес возврата в SPA).

## 3. Служебные эндпоинты

### `GET /health`, `GET /api/health`

Проверка живости. Без аутентификации.

- `200 OK`, `text/plain`: `ok`.

## 4. Аутентификация

### Общие правила

- Email нормализуется: `trim().to_lowercase()`; длина ≤ 254, содержит `@`,
  не начинается/не заканчивается на `@`, без пробелов. Иначе `400 Invalid email`.
- Пароль: длина 8..128 символов (в байтах/символах строки), иначе
  `400 Password must be 8-128 characters long`.
- Пароли хранятся как Argon2-хеши. У OAuth-аккаунтов `password_hash IS NULL` —
  вход по паролю для них возвращает `401`.
- Ответы с кодом (`resend-code`, `forgot-password`) не раскрывают
  существование аккаунта: всегда `200 { "sent": true }`.
- Коды подтверждения/сброса: 6 цифр, TTL 15 минут, хранятся как Argon2-хеш,
  одноразовые; после 5 неверных попыток код удаляется; выдача нового кода
  заменяет старый для той же пары email/purpose. После успешного сброса пароля
  удаляются все оставшиеся коды для email.
- `dev_code` присутствует в ответах только при `AUTH_DEV_EXPOSE_CODES`
  (dev/e2e). UI показывает подсказку «Код (режим разработки)», если поле пришло.

### `POST /api/auth/register`

Создаёт неподтверждённый аккаунт и отправляет код на email. Сессия (JWT) не
выдаётся до `verify-email`.

Запрос:
```json
{ "email": "user@example.com", "password": "password123" }
```

Ответ `201 Created`:
```json
{
  "email": "user@example.com",
  "verification_required": true,
  "email_sent": true,
  "dev_code": "123456"
}
```
- `email_sent: false` — SMTP не настроен/не смог отправить письмо; аккаунт всё
  равно создан, клиент может запросить код повторно.
- `dev_code` — только при `AUTH_DEV_EXPOSE_CODES`.
- Ошибки: `400` (email/пароль), `409 Email already registered`
  (уникальный индекс по `lower(email)`).

### `POST /api/auth/verify-email`

Подтверждает email кодом и сразу выдаёт JWT.

Запрос: `{ "email": "user@example.com", "code": "123456" }`

Ответ `200 OK`:
```json
{
  "token": "<jwt>",
  "user": { "id": "uuid", "email": "user@example.com", "created_at": "2026-01-01T00:00:00Z" }
}
```
- Код проверяется rate-limit'ом `verify_rate` (`verify:<email>`).
- Неверный/просроченный/сгоревший код → `400 Invalid or expired code`.
- Превышение лимита → `429`.
- `code` длиннее 12 символов или пустой → `400`.

### `POST /api/auth/resend-code`

Повторно отправляет код подтверждения, если аккаунт существует и ещё не
подтверждён. Для неизвестного/уже подтверждённого email — тот же `200` без
отправки и без `dev_code`.

Запрос: `{ "email": "user@example.com" }`

Ответ `200 OK`: `{ "sent": true }` (+ `dev_code?` при dev-флаге).
- Rate limit: `code_rate` (`code:<email>`), `429` при превышении.

### `POST /api/auth/forgot-password`

Отправляет код сброса пароля, если аккаунт существует. Иначе — тот же `200`.

Запрос: `{ "email": "user@example.com" }`

Ответ `200 OK`: `{ "sent": true }` (+ `dev_code?`).
- Rate limit: `code_rate` (`code:<email>`), `429` при превышении.

### `POST /api/auth/reset-password`

Проверяет код сброса, задаёт новый пароль, помечает email подтверждённым,
удаляет все оставшиеся коды для email и выдаёт JWT.

Запрос: `{ "email": "user@example.com", "code": "123456", "password": "newpassword123" }`

Ответ `200 OK` — `{ token, user }` (как в `verify-email`).
- Ошибки: `400` (email/пароль/код), `429` (rate limit `verify_rate`).

### `POST /api/auth/login`

Вход по паролю.

Запрос: `{ "email": "user@example.com", "password": "password123" }`

Ответ `200 OK`: `{ token, user }`.
- Неверный email/пароль или OAuth-only аккаунт → `401 Unauthorized`.
- Неподтверждённый email → `403 Email not verified`.
- Фронтенд (`stores/cloud.ts`) при `403` переключается на форму подтверждения
  и автоматически запрашивает повторную отправку кода.

### `GET /api/auth/me`

Требует `Authorization: Bearer <token>`.

Ответ `200 OK`: `{ "id": "uuid", "email": "...", "created_at": "..." }`.
- Нет/невалидный токен или пользователь удалён → `401`.

### `GET /api/auth/providers`

Публичные возможности входа для UI.

Ответ `200 OK`: `{ "google": true | false }` — true, если настроены
`OAUTH_GOOGLE_CLIENT_ID` и `OAUTH_GOOGLE_CLIENT_SECRET`.

### `GET /api/auth/oauth/google/start`

Старт Google OAuth2 (authorization code flow). Без аутентификации.

- Если Google OAuth выключен → `404 Not Found`.
- Создаёт одноразовый `state` в `oauth_states` (TTL 10 минут) и отвечает
  `307 Temporary Redirect` на `https://accounts.google.com/o/oauth2/v2/auth`
  с параметрами `client_id`, `redirect_uri`, `response_type=code`,
  `scope=openid email profile`, `state`, `prompt=select_account`.

### `GET /api/auth/oauth/google/callback`

Callback Google. Параметры query: `code`, `state`, `error`.

- Если OAuth выключен или не задан `PUBLIC_BASE_URL` → `404`.
- Все успешные/ошибочные исходы (после проверки конфигурации) возвращают
  `307 Temporary Redirect` на `${PUBLIC_BASE_URL}/settings#<fragment>`:
  - успех: `#oauth-token=<jwt>`;
  - `#oauth-error=access_denied` — Google вернул `error`;
  - `#oauth-error=invalid_request` — нет `code` или `state`;
  - `#oauth-error=invalid_state` — state отсутствует/просрочен/уже использован
    (либо чужой провайдер);
  - `#oauth-error=token_exchange_failed` — ошибка обмена кода на токен;
  - `#oauth-error=userinfo_failed` — ошибка запроса OpenID userinfo;
  - `#oauth-error=email_missing`, `email_not_verified`, `invalid_email` —
    проблемы с email от Google.
- Фрагмент не уходит на сервер и не попадает в access-логи. SPA читает его при
  старте (`parseOAuthCallback`), очищает адресную строку и вызывает
  `GET /api/auth/me`.
- Привязка аккаунта (`upsert_oauth_user`): ищет пользователя по
  `(oauth_provider, oauth_id)`; затем привязывает существующий аккаунт с тем же
  email (если он без OAuth или с тем же провайдером), помечая
  `email_verified = TRUE`; иначе создаёт нового пользователя без пароля с
  `email_verified = TRUE`. Гонка по уникальному индексу email обрабатывается
  повторной привязкой.
- `state` потребляется атомарно (`DELETE ... RETURNING`), поэтому повторное
  использование даёт `invalid_state`.

## 5. Проекты (облачная синхронизация)

Все эндпоинты требуют `Authorization: Bearer <token>`. Проекты изолированы по
владельцу: запросы всегда фильтруют `user_id = <token.sub>`; чужой или
несуществующий проект → `404 Not found`.

Форма ответа `Project`:
```json
{
  "id": "uuid",
  "name": "Кухня",
  "data": { "id": "...", "modules": [], "materials": [], "...": "..." },
  "created_at": "2026-01-01T12:00:00Z",
  "updated_at": "2026-01-01T12:00:00Z"
}
```
`data` — произвольный JSON; фронтенд сохраняет туда полный объект `Project`
(см. DATA_MODEL.md).

### `GET /api/projects`

Список проектов пользователя, сортировка `updated_at DESC`.

Ответ `200 OK`: `Project[]`.

### `POST /api/projects`

Создать проект.

Запрос: `{ "name": "Кухня", "data": { ... } }`

Ответ `200 OK`: созданный `Project` (сгенерированный `id`, `created_at`,
`updated_at`). В БД `data` имеет `DEFAULT '{}'`, но API ожидает поле `data`
в теле (serde десериализует `CreateProject { name, data }`).

### `GET /api/projects/:id`

Ответ `200 OK`: `Project`. Ошибки: `404` (нет/чужой), `400` при некорректном
UUID в пути (axum отклоняет Path-параметр).

### `PUT /api/projects/:id`

Частичное обновление: `name` и/или `data` через `COALESCE`; `updated_at`
выставляется в `NOW()`.

Запрос: `{ "name"?: "Новое имя", "data"?: { ... } }`

Ответ `200 OK`: обновлённый `Project`. `404`, если проекта нет/он чужой.

### `DELETE /api/projects/:id`

Ответ `204 No Content` при успехе (`rows_affected > 0`), иначе `404`.

### Сообщество, ссылки и лайки (`backend/src/routes/community.rs`)

Миграция `009_community.sql`: `projects.is_public`, `description`, `share_token`,
`published_at`; таблица `project_likes(project_id, user_id, created_at)`.

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| `POST` | `/api/projects/:id/share` | владелец | Идемпотентно создать/вернуть `{"share_token": "..."}` |
| `DELETE` | `/api/projects/:id/share` | владелец | Отозвать ссылку (`204`) |
| `GET` | `/api/projects/:id/visibility` | владелец | `{share_token, is_public, description}` |
| `POST` | `/api/projects/:id/publish` | владелец | `{published: bool, description?: string}` → видимость; описание ≤ 2000 символов |
| `GET` | `/api/share/:token` | публично | Read-only проект по ссылке (404 для неизвестного/отозванного токена) |
| `GET` | `/api/community` | публично | Список публичных проектов; query `sort=popular|recent`, `q`, `limit` (1..200); поля `like_count`, `liked_by_me` |
| `GET` | `/api/community/:id` | публично | Один публичный проект |
| `POST` | `/api/community/:id/like` | авторизован | Лайк-переключатель → `{liked, like_count}`; непубличный проект → `404` |

`OptionalAuthUser` (`backend/src/auth.rs`) извлекает пользователя из Bearer-токена,
если он передан, и не отклоняет запрос без токена — нужен для `liked_by_me`.
Чужие проекты для операций владельца возвращают `404`.

## 6. Цены и смета

Эндпоинты без аутентификации.

### `GET /api/prices`

Возвращает весь прайс-бук из PostgreSQL:

```json
{
  "suppliers": [
    { "id": "egger", "name": "EGGER", "kind": "material", "currency": "EUR", "contact": "https://lakfiol.by", "note": "..." }
  ],
  "material_prices": [
    { "id": 1, "supplier_id": "egger", "article": "W980", "name": "ЛДСП EGGER 16мм W980 Белый", "type": "ldsp", "thickness_mm": 16, "price": 340, "currency": "BYN", "unit": "sheet", "note": "..." }
  ],
  "hardware_prices": [
    { "id": 1, "supplier_id": "blum", "article": "71B3550", "name": "Петля Blum CLIP top 110°", "category": "hinge", "price": 9.5, "currency": "EUR", "unit": "piece", "note": "..." }
  ],
  "service_rates": [
    { "id": 1, "supplier_id": "proraspil", "service": "cutting", "unit": "m2", "price": 0.9, "currency": "BYN", "note": "..." }
  ]
}
```

Сортировки: поставщики по `kind, name`; материалы/фурнитура по
`supplier_id, name`; ставки по `supplier_id, service`. Валюты (`currency`)
сериализуются строками ENUM `currency_code` (`BYN | RUB | USD | EUR`); поле
`type` у материала — `ldsp | mdf | acrylic | glass | edge | countertop`.
Цена материала в каталоге (`GET /api/kb/materials`) — проекция строки
`material_prices` по `kb_material_id` (см. раздел 7).

### `POST /api/quote`

Расчёт сметы по прайс-буку (чистая функция `calculate_quote` в
`backend/src/pricing.rs`).

Запрос:
```json
{
  "materials": [
    { "article": "W980", "name": "ЛДСП EGGER 16мм W980 Белый", "thickness_mm": 16, "sheets": 3 }
  ],
  "hardware": [
    { "category": "hinge", "quantity": 8 },
    { "category": "appliance:bosch-hbf014br0m", "quantity": 1 }
  ],
  "services": { "cutting_m2": 4.2, "edge_banding_m": 0, "boring_holes": 12 },
  "rates": { "BYN": 1, "EUR": 3.35, "USD": 3.05, "RUB": 0.037 }
}
```

Правила расчёта:

- **Материалы** сопоставляются с `material_prices`:
  - если `article` задан (не `null`) — по `article` (case-insensitive, trim);
    иначе — по точному совпадению `name` (case-insensitive, trim);
  - если задан `thickness_mm` — дополнительно толщина с допуском `< 0.01`;
  - вариант цены — каждая подходящая строка прайса. Для столешниц в прайсе
    несколько поставщиков с одним артикулом (`TOP-PF-WHITE-38`, `TOP-QZ-GREY-20`,
    `TOP-CER-12`) и разными ценами/валютой; запрос строки столешницы приходит
    с её `decor_code` и толщиной, поэтому в смету попадают все предложения
    подходящей толщины.
- **Фурнитура** сопоставляется по `category` (case-insensitive, trim). По этому
  же правилу работают строки техники `appliance:<id>` (категория совпадает с
  колонкой `hardware_prices.category`).
- **Услуги**: фиксированные пары `cutting` (`m2`, `cutting_m2`),
  `edge_banding` (`m`, `edge_banding_m`), `boring` (`hole`, `boring_holes`);
  строки с `quantity <= 0` в ответ не попадают.
- **Пересчёт в BYN:** `price_byn = price * rate_to_byn(rates, currency)`;
  валюта из `rates` ищется как есть (без нормализации регистра), отсутствующая
  или неположительная даёт коэффициент `1.0`. На фронтенде `rates` строятся
  функцией `ratesToBynMultipliers`: `BYN: 1`, остальные — `1 / exchangeRates[code]`
  (в проекте курсы выражены как единиц валюты за 1 BYN).
- `total = round2(price_byn * quantity)`.
- `is_best: true` — минимальный `price_byn` среди вариантов строки; при
  равенстве — первый встретившийся. Если совпадений нет — `variants: []`,
  `best_total: 0`.
- `best_total` строки — сумма `total` лучших вариантов (фактически один
  вариант, если цены найдены); общий `best_total` — сумма `best_total` всех
  строк материалов, фурнитуры и услуг.
- Все суммы округляются до 2 знаков, `-0.0` нормализуется в `0.0`.
- Ответ всегда `"currency": "BYN"`.

Ответ:
```json
{
  "currency": "BYN",
  "materials": [
    {
      "name": "ЛДСП EGGER 16мм W980 Белый",
      "article": "W980",
      "sheets": 3,
      "variants": [
        { "supplier_id": "egger", "supplier_name": "EGGER", "price": 100, "currency": "EUR", "price_byn": 335, "total": 1005, "is_best": true, "note": "..." }
      ],
      "best_total": 1005
    }
  ],
  "hardware": [
    {
      "category": "appliance:bosch-hbf014br0m",
      "quantity": 1,
      "variants": [
        { "supplier_id": "5element", "supplier_name": "5element.by", "price": 1399, "currency": "BYN", "price_byn": 1399, "total": 1399, "is_best": true, "note": "..." },
        { "supplier_id": "21vek", "supplier_name": "21vek.by", "price": 1449, "currency": "BYN", "price_byn": 1449, "total": 1449, "is_best": false, "note": "..." }
      ],
      "best_total": 1399
    }
  ],
  "services": [
    {
      "service": "cutting",
      "quantity": 4.2,
      "unit": "m2",
      "variants": [
        {
          "supplier_id": "proraspil",
          "supplier_name": "Proraspil",
          "price": 0.6,
          "currency": "BYN",
          "price_byn": 0.6,
          "total": 2.52,
          "is_best": true,
          "note": "..."
        }
      ],
      "best_total": 2.52
    }
  ],
  "best_total": 2406.52
}
```

> Флаг `is_best` ставится по минимальному `price_byn`. Важно: бэкенд не знает
> локальный каталог фронтенда — для импортированных моделей и моек без строк в
> `hardware_prices` вернутся пустые `variants` и `best_total = 0`. Фронтенд при
> недоступности API или для наглядных каталожных цен использует `localQuote`
> (см. ENGINE_SPEC.md).

### Ошибки сметы

`400` — если тело не соответствует `QuoteRequest` (ошибка десериализации
axum/serde; формат тела ошибки может отличаться от `{ "error": ... }`).
`500` при ошибке БД.

## 7. База знаний (`/api/kb/*`)

Каталоги материалов, техники, фурнитуры и пресетов модулей. `GET`-эндпоинты
публичные (без токена); `PUT`/`DELETE` требуют администратора (`AdminUser`:
`users.is_admin = TRUE` или email в `ADMIN_EMAILS`; без токена — `401`, обычный
пользователь — `403`). Схема таблиц — миграции `006`/`007` (`DATA_MODEL.md`,
раздел 4.5).

### `GET /api/kb/materials`

Массив материалов, сортировка по секции, `sort_order`, имени. Цена и валюта не
хранятся в `kb_materials`: они проецируются из `material_prices` по
`kb_material_id` (если цены нет — `null`).

### `PUT /api/kb/materials/:id`

Upsert материала (`id` в пути, ≤128 символов). Тело — те же поля без `id`;
`section` ∈ `ldsp | mdf | facade | edge | countertop`, `type` ∈
`ldsp | mdf | acrylic | glass | edge | countertop`, `thickness_mm > 0`,
`price_per_sheet ≥ 0`, `currency` — `BYN | RUB | USD | EUR` или `null`.
Если задана цена, обязателен `supplier_id` существующего поставщика
(`suppliers.id`, иначе `400`); валюта по умолчанию — валюта поставщика.
Цена пишется в `material_prices` (сопоставление/переиспользование по
`supplier_id, type, article = decor_code, thickness_mm`, `unit = 'sheet'`);
`price_per_sheet: null` отвязывает строку прайс-листа (`kb_material_id = NULL`).
Ответ `200` — актуальная строка каталога с ценой из прайс-листа.

### `DELETE /api/kb/materials/:id`

`204 No Content` (или `404`, если нет). Связанная строка `material_prices`
остаётся в прайс-листе с `kb_material_id = NULL` (`ON DELETE SET NULL`).

### `GET /api/kb/appliances`

Массив моделей техники. Предложения магазинов отдаются встроенным массивом
`offers` в camelCase-полях (`storeId`, `storeName`, `url`, `price`, `currency`)
из таблицы `kb_appliance_offers` (сортировка по `sort_order`); `price`/`currency`
опускаются в JSON, если в БД `NULL`.

### `PUT /api/kb/appliances/:id`

Upsert техники. Тело — поля ответа без `id` и `offers`; `category` ∈
`fridge | microwave | hob | oven | sink`, `finish` ∈ `white | steel | black`,
габариты `width_mm`/`height_mm`/`depth_mm > 0`, `offers` — массив объектов
`{storeId?, storeName?, url?, price?, currency?}` (неизвестные поля
игнорируются, отсутствующие получают значения по умолчанию, цена `< 0` или
неизвестная валюта — `400`). В одной транзакции строка техники обновляется,
старые предложения удаляются, новые вставляются с `sort_order` по порядку
массива. Ответ `200` — строка с актуальным `offers`. `DELETE` — `204`,
предложения удаляются каскадно (`ON DELETE CASCADE`).

### `GET /api/kb/hardware`, `PUT`/`DELETE /api/kb/hardware/:id`

Фурнитура: `{ id, name, category, brand, article, specs, price, currency,
compatible_with, sort_order }`. `category` ∈ `hinge | drawer_slide |
lift_system | sliding_door | leg | connector | handle`, `brand` ∈ `blum |
hettich | gtv | boyard | generic`, `specs` — JSON-объект, `currency` —
ENUM или `null`. Upsert возвращает строку (`RETURNING *`), `DELETE` — `204`/`404`.

### `GET /api/kb/presets`, `PUT`/`DELETE /api/kb/presets/:type`

Пресеты модулей: `{ type, label, icon, width_mm, height_mm, depth_mm,
elevation_mm, parameters, sort_order }`. `PUT` принимает тело без `type`
(идентификатор — в пути, ≤64 символов), габариты `> 0`, `parameters` —
JSON-объект. `DELETE` — `204`/`404`.

### Ошибки `/api/kb/*`

- `400` — невалидные enum-значения, размеры/цены, неизвестный `supplier_id`,
  не-массив `offers`, не-объект `specs`/`parameters`, некорректный id;
- `401` — запись без токена; `403` — запись не администратором;
- `404` — удаление несуществующей записи (`DELETE`).

## 8. Утилитарные эндпоинты

### `POST /api/nest`

Упрощённый серверный раскрой (без аутентификации). Фактический алгоритм:
гильотинные полки, сортировка деталей по `height` по убыванию; при
`allow_rotation && w > h` стороны меняются (в отличие от фронтенда, где
поворот применяется только если исходная деталь не помещается по листу);
пропил `kerf` добавляется между деталями и полками; `utilization` — процент
площади деталей от площади листов.

Запрос:
```json
{
  "parts": [{ "name": "Боковина", "width": 600, "height": 2400, "quantity": 2 }],
  "sheet_width": 2800,
  "sheet_height": 2070,
  "kerf": 3,
  "algorithm": "guillotine",
  "allow_rotation": true
}
```

Ответ `200 OK`:
```json
{ "sheets": 2, "utilization": 74.5, "algorithm": "guillotine" }
```
Поле `algorithm` просто эхо из запроса — алгоритм всегда один и тот же.

### `POST /api/export/:format`

Заглушки производственного экспорта (без аутентификации; тело запроса не
используется). Возвращает plain text:

| `format` | Ответ `200 OK` (text/plain) |
|---|---|
| `csv` | `id;name;width;height;quantity\n` |
| `dxf` | минимальный пустой DXF (`0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n`) |
| `json` | `{"parts":[]}` |
| иной | `400 { "error": "Unknown format: <format>" }` |

Реальный экспорт (CSV деталей/фурнитуры, DXF R12, GLB, JSON проекта,
PDF-инструкция, смета CSV) выполняется на клиенте (см. ENGINE_SPEC.md).

## 9. Импорт техники по ссылке

### `POST /api/import/appliance`

Без аутентификации. Бэкенд скачивает HTML страницы товара, чтобы обойти CORS;
разбор JSON-LD выполняется на фронтенде.

Запрос: `{ "url": "https://5element.by/products/483961-..." }`

Ответ `200 OK`:
```json
{ "url": "https://5element.by/products/483961-...", "html": "<!DOCTYPE html>..." }
```
`url` — итоговый URL после редиректов (по нему фронтенд выбирает адаптер).

Ограничения и защита от SSRF (`routes/appliance_import.rs`):

- схема только `http`/`https`; логин/пароль в URL запрещены;
- хост (case-insensitive) только из whitelist:
  `5element.by`, `www.5element.by`, `21vek.by`, `www.21vek.by`;
  проверка выполняется до запроса и **после** редиректов;
- таймаут 15 с, не более 5 редиректов, лимит размера тела 4 МБ
  (проверяются `Content-Length` и фактически прочитанные байты);
- заголовки `Accept: text/html,application/xhtml+xml`,
  `Accept-Language: ru,be;q=0.8,en;q=0.5`, User-Agent браузера;
- не-2xx ответ магазина, сетевая ошибка, превышение размера/редиректов →
  `502 Bad Gateway` с текстом ошибки;
- ошибки валидации URL (пустая/некорректная ссылка, не http(s), credentials,
  чужой хост) → `400 Bad Request`.

## 10. Фронтенд-клиенты

- `engine/cloud/api.ts` — `request<T>(base, path, { method, token, body })`:
  нормализует `apiBase` (trim, без хвостовых `/`, пусто → `/api`), шлёт JSON,
  добавляет `Authorization: Bearer`, при `204` возвращает `undefined`, при
  ошибке пытается прочитать `{ error }` и бросает `CloudApiError(status, message)`
  (сетевая ошибка → `status = 0`, «Сервер недоступен»).
- `cloudApi` — методы: `register`, `verifyEmail`, `resendCode`,
  `forgotPassword`, `resetPassword`, `providers`, `login`, `me`,
  `listProjects`, `getProject`, `createProject`, `updateProject`, `deleteProject`.
- `stores/cloud.ts` переводит типовые сообщения API на русский
  (`API_ERROR_MESSAGES`), хранит сессию в `localStorage['furniture-cloud']`,
  при `403` на логине запускает повторную отправку кода, при `401` на
  `refreshSession` разлогинивает.
- `engine/cloud/pricingApi.ts` — `priceBook(base)` и `quote(base, req)` без
  токена; `stores/pricing.ts` при любой ошибке `quote` переходит на
  `localQuote(project, project.settings.serviceRates)` и помечает
  `usingLocalFallback = true`.
- `engine/cloud/kbApi.ts` + `stores/kb.ts` — CRUD базы знаний (`listMaterials`,
  `listAppliances`, `listHardware`, `listPresets`, upsert/delete) и маппинг в
  типы движка (`toEngineMaterial` переносит `price_per_sheet`/`currency`,
  `toEngineAppliance` сохраняет валюту предложения, `toEngineHardware` —
  `price`/`currency`).
- `engine/cloud/importApi.ts` — `fetchPage(base, url)`.
- `engine/cloud/oauth.ts` — `parseOAuthCallback(hash)` (поддерживает
  `#oauth-token=...` и `#oauth-error=...`) и `oauthErrorMessage(code)` с
  русскими текстами для кодов `access_denied`, `invalid_state`,
  `invalid_request`, `email_not_verified`, `email_missing`, `invalid_email`,
  `token_exchange_failed`, `userinfo_failed`.
- `oauthStartUrl(base, 'google')` → `${apiBase}/auth/oauth/google/start`.

## 11. Примеры запросов

```bash
# health
curl -s http://localhost:3000/api/health

# регистрация и подтверждение (dev_code — только при AUTH_DEV_EXPOSE_CODES=1)
curl -s -X POST http://localhost:3000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com","password":"password123"}'

curl -s -X POST http://localhost:3000/api/auth/verify-email \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com","code":"123456"}'

# облачный проект (подставить TOKEN)
curl -s http://localhost:3000/api/projects -H "Authorization: Bearer $TOKEN"

# прайс-бук и смета
curl -s http://localhost:3000/api/prices
curl -s -X POST http://localhost:3000/api/quote \
  -H 'Content-Type: application/json' \
  -d '{"materials":[],"hardware":[{"category":"hinge","quantity":4}],"services":{"cutting_m2":0,"edge_banding_m":0,"boring_holes":0},"rates":{"EUR":3.35}}'

# каталог материалов из базы знаний
curl -s http://localhost:3000/api/kb/materials

# импорт страницы товара
curl -s -X POST http://localhost:3000/api/import/appliance \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://5element.by/products/483961-holodilnik-atlant-hm-4624-101"}'
```

## 12. Правила изменения контрактов

1. Любое изменение запроса/ответа синхронизируется между `backend/src/models.rs`
   (или локальными DTO в `routes/*.rs`) и `apps/web/src/engine/cloud/*` /
   `engine/pricing/quote.ts` (TS-интерфейсы).
2. Ошибки бэкенда бросаются только через `AppError`; формат тела ошибки —
   `{ "error": "<строка>" }` со статусом из таблицы раздела 1.
3. Новые эндпоинты с доступом к пользовательским данным обязаны принимать
   `AuthUser` и фильтровать по владельцу; публичные утилитарные эндпоинты
   (`/api/nest`, `/api/export/:format`, `/api/prices`, `/api/quote`,
   `/api/import/appliance`) не должны раскрывать приватные данные.
4. Секреты/токены не попадают в URL query и логи; OAuth-результат передаётся
   только во фрагменте URL.
5. Контракт сметы (`QuoteRequest`/`QuoteResponse`) должен оставаться совместимым
   с `localQuote` — fallback обязан возвращать ту же форму ответа.
