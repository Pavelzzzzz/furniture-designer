import { expect, type Page, test } from '@playwright/test'
import { APPLIANCE_CATALOG } from '../src/engine/appliances/catalog'

/**
 * Фаза 7 — импорт техники по ссылке на страницу магазина.
 *
 * Сценарий 1 (5element.by): страница товара с JSON-LD Product (brand —
 * объект, цена — строка) разбирается в модель каталога `import:5element:<sku>`:
 * бейдж «импорт», спецификации из additionalProperty, предложение магазина;
 * модель добавляется в проект, строка `appliance:<id>` появляется в смете
 * живого бэкенда (каталог бэкенда модель не знает → пустые варианты, 0 Br —
 * цена импортной модели остаётся в карточке и в локальном fallback).
 * Импорт persists в localStorage: после перезагрузки страницы модель на месте.
 *
 * Сценарий 2 (21vek.by + негативные): JSON-LD массив [BreadcrumbList,
 * Product] (brand — строка, цена — число) → `import:21vek:<sku>`; HTML без
 * schema.org Product и неподдерживаемый хост дают сообщение об ошибке.
 *
 * Сеть не используется: POST /api/import/appliance мокируется page.route
 * инлайн-фикстурами HTML (стабильно в CI).
 */

const URL_5ELEMENT = 'https://5element.by/products/483961-holodilnik-atlant-hm-4624-101'
const URL_21VEK = 'https://www.21vek.by/ovens/gorenje_b822ss03_301234.html'
const URL_NO_PRODUCT = 'https://5element.by/products/000000-ne nayden'
const URL_UNSUPPORTED = 'https://example.com/product/1'
const URL_5ELEMENT_GROUP = 'https://5element.by/products/555555-holodilnik-atlant-hm-4624-101'

/** 5element.by: один ld+json Product, brand — объект, цена — строка. */
const FIVEELEMENT_HTML = `<!DOCTYPE html><html><head>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "Холодильник Atlant ХМ 4624-101",
  "brand": { "@type": "Brand", "name": "Atlant" },
  "sku": "483961",
  "description": "Двухкамерный холодильник, No Frost, класс A++",
  "additionalProperty": [
    { "name": "Ширина", "value": "59.5 см" },
    { "name": "Высота", "value": "185 см" },
    { "name": "Глубина", "value": "60 см" },
    { "name": "Мощность", "value": "200 Вт" },
    { "name": "Класс энергопотребления", "value": "A++" }
  ],
  "offers": {
    "@type": "Offer",
    "price": "1299.00",
    "priceCurrency": "BYN",
    "url": "https://5element.by/products/483961-holodilnik-atlant-hm-4624-101"
  },
  "aggregateRating": { "@type": "AggregateRating", "ratingValue": "4.8", "reviewCount": "120" }
}
</script>
</head><body><h1>Холодильник Atlant ХМ 4624-101</h1></body></html>`

/** 21vek.by: ld+json массив [BreadcrumbList, Product], brand — строка, цена — число. */
const VEK_HTML = `<!DOCTYPE html><html><head>
<script type="application/ld+json">
[
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      { "@type": "ListItem", "position": 1, "name": "Главная", "item": "https://www.21vek.by" },
      { "@type": "ListItem", "position": 2, "name": "Духовые шкафы" }
    ]
  },
  {
    "@context": "https://schema.org",
    "@type": "Product",
    "name": "Духовой шкаф Gorenje B822SS03 X",
    "brand": "Gorenje",
    "model": "B822SS03",
    "sku": "301234",
    "description": "Духовой шкаф с конвекцией, нержавеющая сталь",
    "offers": {
      "@type": "Offer",
      "price": 899,
      "priceCurrency": "BYN",
      "url": "https://www.21vek.by/ovens/gorenje_b822ss03_301234.html"
    }
  }
]
</script>
</head><body><h1>Духовой шкаф Gorenje B822SS03 X</h1></body></html>`

/** Страница без schema.org Product (товар не найден). */
const NO_PRODUCT_HTML = `<!DOCTYPE html><html><head><title>Магазин</title></head>
<body><h1>Товар не найден</h1></body></html>`

/**
 * 5element.by: реальный layout ProductGroup — у группы нет цены и sku,
 * в hasVariant лежит ДРУГАЯ модель (…-181), габариты — в HTML-таблице.
 */
const FIVEELEMENT_GROUP_HTML = `<!DOCTYPE html><html><head>
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "ProductGroup",
  "name": "Холодильник ATLANT ХМ-4624-101",
  "brand": { "@type": "Brand", "name": "Atlant" },
  "productGroupID": "b7c64b69-6d3c-11ec-bb91-005056012465",
  "hasVariant": [
    {
      "@type": "Product",
      "name": "Холодильник ATLANT ХМ-4624-181",
      "brand": { "@type": "Brand", "name": "Atlant" },
      "additionalProperty": [{ "name": "Высота", "value": "196.8 см" }],
      "offers": { "@type": "Offer", "price": "1578.00", "priceCurrency": "BYN" }
    }
  ]
}
</script>
</head><body><table>
<tr><td>Ширина</td><td>59.5 см</td></tr>
<tr><td>Высота</td><td>196.8 см</td></tr>
<tr><td>Глубина</td><td>62.9 см</td></tr>
</table></body></html>`

const FIXTURES: Record<string, string> = {
  [URL_5ELEMENT]: FIVEELEMENT_HTML,
  [URL_21VEK]: VEK_HTML,
  [URL_NO_PRODUCT]: NO_PRODUCT_HTML,
  [URL_5ELEMENT_GROUP]: FIVEELEMENT_GROUP_HTML,
}

/** Мок бэкенд-прокси импорта: HTML зависит от URL в теле запроса. */
async function mockImportApi(page: Page) {
  await page.route('**/api/import/appliance', async (route) => {
    const body = route.request().postDataJSON() as { url?: string } | null
    const url = body?.url ?? ''
    const html = FIXTURES[url] ?? '<html><body>Не найдено</body></html>'
    await route.fulfill({ json: { url, html } })
  })
}

const BUILTIN_COUNT = APPLIANCE_CATALOG.length
const IMPORTED_COUNT = BUILTIN_COUNT + 1

async function newProject(page: Page) {
  await page.goto('/')
  await expect(page.locator('.app-header')).toBeVisible()
  await page.getByTestId('new-project').click()
}

test('импорт с 5element.by: модель в каталоге, смета живого бэкенда, persistence', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await mockImportApi(page)
  await newProject(page)
  await page.getByTestId('sidebar-tab-appliances').click()

  // Кнопка импорта неактивна, пока ссылка не введена.
  await expect(page.getByTestId('import-url-btn')).toBeDisabled()

  // --- Импорт страницы 5element.by ---
  await page.getByTestId('import-url-input').fill(URL_5ELEMENT)
  await page.getByTestId('import-url-btn').click()

  const modelId = 'import:5element:483961'
  await expect(page.getByTestId(`appliance-imported-badge-${modelId}`)).toBeVisible()
  await expect(page.getByTestId('appliance-count')).toContainText(`${IMPORTED_COUNT} из ${IMPORTED_COUNT}`)

  const card = page.getByTestId(`appliance-card-${modelId}`)
  await expect(card).toContainText('Холодильник Atlant ХМ 4624-101')
  await expect(card).toContainText('импорт')
  // Спецификации распознаны из additionalProperty: см → мм, мощность в Вт.
  await expect(card).toContainText('595×1850×600 мм')
  await expect(card).toContainText('200 Вт')
  await expect(card).toContainText('кл. A++')
  // Предложение магазина: строковая цена "1299.00" → 1 299 Br.
  await expect(card.locator('.offer-row')).toHaveCount(1)
  await expect(card.locator('.offer-row')).toContainText('5element.by')
  await expect(card.locator('.offer-row')).toContainText('1 299')
  await expect(page.getByTestId(`appliance-remove-${modelId}`)).toBeVisible()

  // Повторный импорт той же ссылки — дедупликация (тот же id заменяет модель).
  await page.getByTestId('import-url-input').fill(URL_5ELEMENT)
  await page.getByTestId('import-url-btn').click()
  await expect(page.getByTestId('appliance-count')).toContainText(`${IMPORTED_COUNT} из ${IMPORTED_COUNT}`)
  await expect(page.getByTestId(`appliance-imported-badge-${modelId}`)).toHaveCount(1)

  // --- Persistence: импортированная модель хранится в localStorage ---
  await page.reload()
  await page.getByTestId('sidebar-tab-appliances').click()
  await expect(page.getByTestId(`appliance-imported-badge-${modelId}`)).toBeVisible()
  await expect(page.getByTestId('appliance-count')).toContainText(`${IMPORTED_COUNT} из ${IMPORTED_COUNT}`)

  // --- Добавление в проект: модуль appliance с элевацией холодильника ---
  await page.getByTestId(`appliance-add-${modelId}`).click()
  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(1)
  await page.getByTestId('sidebar-tab-properties').click()
  await expect(page.getByTestId('prop-appliance-info')).toContainText('Холодильник ·')
  await expect(page.getByTestId('prop-y')).toHaveValue('0')
  await expect(page.getByTestId('prop-thickness')).toHaveCount(0)

  // --- Смета живого бэкенда: строка appliance:<id> есть, но каталог бэкенда
  // модель не знает → пустые варианты и 0 Br (цена магазина — в карточке). ---
  await page.locator('.main-nav a[href="/export"]').click()
  await expect(page).toHaveURL(/\/export$/)

  const quoteTable = page.getByTestId('quote-table')
  await expect(quoteTable).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.source-badge')).toBeVisible()

  const rows = quoteTable.locator('tr.quote-row')
  const fridgeRow = rows.filter({ hasText: 'Холодильник Atlant ХМ 4624-101 (техника)' })
  await expect(fridgeRow).toHaveCount(1)
  await expect(fridgeRow).toContainText('1 шт')
  await expect(fridgeRow).toContainText('нет предложений')
  await expect(fridgeRow.locator('.quote-total')).toHaveText('0 Br')

  // --- Удаление импорта: карточка исчезает, строка сметы — сырой категорией ---
  await page.locator('.main-nav a[href="/"]').click()
  await page.getByTestId('sidebar-tab-appliances').click()
  await page.getByTestId(`appliance-remove-${modelId}`).click()
  await expect(page.getByTestId(`appliance-card-${modelId}`)).toHaveCount(0)
  await expect(page.getByTestId('appliance-count')).toContainText(`${BUILTIN_COUNT} из ${BUILTIN_COUNT}`)

  await page.locator('.main-nav a[href="/export"]').click()
  await expect(page).toHaveURL(/\/export$/)
  await expect(quoteTable).toBeVisible({ timeout: 15_000 })
  const orphanRow = quoteTable.locator('tr.quote-row').filter({ hasText: modelId })
  await expect(orphanRow).toHaveCount(1)

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})

test('импорт с 21vek.by и негативные сценарии: нет Product, чужой хост', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await mockImportApi(page)
  await newProject(page)
  await page.getByTestId('sidebar-tab-appliances').click()

  // --- Импорт страницы 21vek.by: JSON-LD массив, цена — число ---
  await page.getByTestId('import-url-input').fill(URL_21VEK)
  await page.getByTestId('import-url-btn').click()

  const modelId = 'import:21vek:301234'
  await expect(page.getByTestId(`appliance-imported-badge-${modelId}`)).toBeVisible()
  await expect(page.getByTestId('appliance-count')).toContainText(`${IMPORTED_COUNT} из ${IMPORTED_COUNT}`)

  const card = page.getByTestId(`appliance-card-${modelId}`)
  await expect(card).toContainText('Духовой шкаф Gorenje B822SS03 X')
  await expect(card).toContainText('Gorenje · B822SS03')
  // Числовая цена 899 → 899 Br, лучшее предложение помечено.
  await expect(card.locator('.offer-row')).toHaveCount(1)
  await expect(card.locator('.offer-row')).toContainText('21vek.by')
  await expect(card.locator('.offer-row')).toContainText('899')
  await expect(card.locator('.offer-row.best')).toHaveCount(1)

  // Модуль в проекте: элевация духового шкафа 750 мм.
  await page.getByTestId(`appliance-add-${modelId}`).click()
  await page.getByTestId('sidebar-tab-tree').click()
  await expect(page.locator('.tree-item')).toHaveCount(1)
  await page.getByTestId('sidebar-tab-properties').click()
  await expect(page.getByTestId('prop-appliance-info')).toContainText('Духовой шкаф · Gorenje B822SS03')
  await expect(page.getByTestId('prop-y')).toHaveValue('750')

  // --- Негатив: страница без schema.org Product ---
  await page.getByTestId('sidebar-tab-appliances').click()
  await page.getByTestId('import-url-input').fill(URL_NO_PRODUCT)
  await page.getByTestId('import-url-btn').click()
  await expect(page.getByTestId('import-error')).toContainText('schema.org Product')
  // Ошибка импорта не ломает каталог.
  await expect(page.getByTestId('appliance-count')).toContainText(`${IMPORTED_COUNT} из ${IMPORTED_COUNT}`)

  // --- Негатив: неподдерживаемый хост ---
  await page.getByTestId('import-url-input').fill(URL_UNSUPPORTED)
  await page.getByTestId('import-url-btn').click()
  await expect(page.getByTestId('import-error')).toContainText('5element.by и 21vek.by')

  // Ошибка очищается, как только пользователь правит ссылку.
  await page.getByTestId('import-url-input').fill(`${URL_UNSUPPORTED}/2`)
  await expect(page.getByTestId('import-error')).toHaveCount(0)

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})

test('импорт с 5element.by (ProductGroup): модель из группы, чужой вариант не даёт цену', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', err => pageErrors.push(String(err)))

  await mockImportApi(page)
  await newProject(page)
  await page.getByTestId('sidebar-tab-appliances').click()

  await page.getByTestId('import-url-input').fill(URL_5ELEMENT_GROUP)
  await page.getByTestId('import-url-btn').click()

  // У группы нет sku → id из слага URL.
  const modelId = 'import:5element:555555-holodilnik-atlant-hm-4624-101'
  await expect(page.getByTestId(`appliance-imported-badge-${modelId}`)).toBeVisible()
  await expect(page.getByTestId('appliance-count')).toContainText(`${IMPORTED_COUNT} из ${IMPORTED_COUNT}`)

  const card = page.getByTestId(`appliance-card-${modelId}`)
  // Идентичность — группа (запрошенная модель), а не вариант «…-181».
  await expect(card).toContainText('Холодильник ATLANT ХМ-4624-101')
  await expect(card).not.toContainText('4624-181')
  // Габариты: высота из additionalProperty варианта, ширина/глубина из таблицы.
  await expect(card).toContainText('595×1968×629 мм')
  // Чужой вариант не даёт ни цены, ни фич: карточка честно без предложений.
  await expect(card.locator('.offer-row')).toHaveCount(0)
  await expect(card).toContainText('Цена магазина недоступна')

  expect(pageErrors, pageErrors.join('\n')).toEqual([])
})
