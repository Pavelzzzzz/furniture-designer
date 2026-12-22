-- Нормализация БД (миграция 007):
-- 1) валюты прайс-листа и каталогов — PostgreSQL ENUM `currency_code`;
-- 2) цены материалов живут только в `material_prices` (у `kb_materials` убраны
--    дублирующие `price_per_sheet`/`currency`), каталог получает цену
--    сопоставлением по (supplier_id, type, decor_code, thickness_mm);
-- 3) `kb_materials.supplier_id` получает FK на `suppliers(id)`;
-- 4) JSONB-поле `kb_appliances.offers` вынесено в таблицу
--    `kb_appliance_offers` с FK на `kb_appliances(id)`.

CREATE TYPE currency_code AS ENUM ('BYN', 'RUB', 'USD', 'EUR');

ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_currency_check;
ALTER TABLE suppliers
    ALTER COLUMN currency TYPE currency_code USING currency::currency_code;

ALTER TABLE material_prices DROP CONSTRAINT IF EXISTS material_prices_currency_check;
ALTER TABLE material_prices
    ALTER COLUMN currency TYPE currency_code USING currency::currency_code;

ALTER TABLE hardware_prices DROP CONSTRAINT IF EXISTS hardware_prices_currency_check;
ALTER TABLE hardware_prices
    ALTER COLUMN currency TYPE currency_code USING currency::currency_code;

ALTER TABLE service_rates DROP CONSTRAINT IF EXISTS service_rates_currency_check;
ALTER TABLE service_rates
    ALTER COLUMN currency TYPE currency_code USING currency::currency_code;

ALTER TABLE kb_hardware DROP CONSTRAINT IF EXISTS kb_hardware_currency_check;
ALTER TABLE kb_hardware
    ALTER COLUMN currency TYPE currency_code USING currency::currency_code;

-- Тип материала в прайс-листе: нужен, чтобы сопоставлять цену с каталогом
-- даже для позиций без декора/артикула (МДФ, фасады, кромка, столешницы).
ALTER TABLE material_prices ADD COLUMN type TEXT NOT NULL DEFAULT 'ldsp';
UPDATE material_prices
SET type = 'mdf'
WHERE name LIKE '%МДФ%' OR name LIKE '%мдф%' OR name ILIKE '%mdf%';
ALTER TABLE material_prices
    ADD CONSTRAINT material_prices_type_check
    CHECK (type IN ('ldsp', 'mdf', 'acrylic', 'glass', 'edge', 'countertop'));
ALTER TABLE material_prices ALTER COLUMN type DROP DEFAULT;

-- Ссылка цены на материал каталога: каталог не хранит цену сам, а ссылается
-- на строку прайс-листа (одна цена на материал, история/офферы — в прайс-листе).
ALTER TABLE material_prices
    ADD COLUMN kb_material_id TEXT REFERENCES kb_materials(id) ON DELETE SET NULL;

CREATE INDEX material_prices_lookup_idx ON material_prices (supplier_id, type, article);

-- === kb_materials: поставщики, FK и перенос цен в material_prices ===

UPDATE kb_materials
SET supplier_id = NULLIF(btrim(supplier_id), ''),
    decor_code = NULLIF(btrim(decor_code), '')
WHERE supplier_id IS NOT NULL OR decor_code IS NOT NULL;

-- Поставщики для нестандартных/ранее отсутствующих supplier_id.
INSERT INTO suppliers (id, name, kind, currency, note)
SELECT DISTINCT ON (m.supplier_id)
       m.supplier_id,
       COALESCE(NULLIF(btrim(m.vendor), ''), m.supplier_id),
       'material',
       COALESCE(m.currency, 'BYN')::currency_code,
       'Добавлено миграцией 007 из каталога материалов'
FROM kb_materials m
WHERE m.supplier_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM suppliers s WHERE s.id = m.supplier_id)
ORDER BY m.supplier_id;

-- Производители из каталога, у которых не был заполнен supplier_id.
INSERT INTO suppliers (id, name, kind, currency, note) VALUES
    ('gardena', 'Гардена', 'material', 'BYN', 'Поставщик из каталога материалов (миграция 007)'),
    ('salavatsteklo', 'Салаватстекло', 'material', 'BYN', 'Поставщик из каталога материалов (миграция 007)'),
    ('okonorm', 'ÖkoNorm', 'material', 'BYN', 'Поставщик из каталога материалов (миграция 007)'),
    ('rehau', 'REHAU', 'material', 'BYN', 'Поставщик из каталога материалов (миграция 007)'),
    ('papco', 'Papco', 'material', 'BYN', 'Поставщик из каталога материалов (миграция 007)'),
    ('caesarstone', 'Caesarstone', 'material', 'BYN', 'Поставщик из каталога материалов (миграция 007)'),
    ('laplamell', 'Laplamell', 'material', 'BYN', 'Поставщик из каталога материалов (миграция 007)')
ON CONFLICT (id) DO NOTHING;

UPDATE kb_materials
SET supplier_id = CASE btrim(vendor)
    WHEN 'Гардена' THEN 'gardena'
    WHEN 'Салаватстекло' THEN 'salavatsteklo'
    WHEN 'ÖkoNorm' THEN 'okonorm'
    WHEN 'REHAU' THEN 'rehau'
    WHEN 'Papco' THEN 'papco'
    WHEN 'Caesarstone' THEN 'caesarstone'
    WHEN 'Laplamell' THEN 'laplamell'
    ELSE supplier_id
END
WHERE supplier_id IS NULL
  AND btrim(vendor) IN (
      'Гардена', 'Салаватстекло', 'ÖkoNorm', 'REHAU',
      'Papco', 'Caesarstone', 'Laplamell'
  );

-- Если у платной позиции так и не нашлось поставщика — общий поставщик каталога.
INSERT INTO suppliers (id, name, kind, currency, note)
SELECT 'catalog-other', 'Прочее (каталог)', 'material', 'BYN',
       'Поставщик по умолчанию для материалов без поставщика (миграция 007)'
WHERE EXISTS (
    SELECT 1 FROM kb_materials
    WHERE supplier_id IS NULL AND price_per_sheet IS NOT NULL
)
ON CONFLICT (id) DO NOTHING;

UPDATE kb_materials
SET supplier_id = 'catalog-other'
WHERE supplier_id IS NULL AND price_per_sheet IS NOT NULL;

-- Сопоставляем уже существующие строки прайс-листа с материалами каталога
-- (по поставщику, типу, декору и толщине) и не дублируем их.
WITH matched AS (
    SELECT DISTINCT ON (m.id)
           m.id AS kb_material_id,
           mp.id AS price_id
    FROM kb_materials m
    JOIN material_prices mp
      ON mp.kb_material_id IS NULL
     AND mp.supplier_id = m.supplier_id
     AND mp.type = m.type
     AND mp.article IS NOT DISTINCT FROM m.decor_code
     AND abs(mp.thickness_mm - m.thickness_mm) < 0.01
     AND mp.unit = 'sheet'
    WHERE m.price_per_sheet IS NOT NULL
    ORDER BY m.id, mp.id
),
dedup AS (
    SELECT DISTINCT ON (price_id)
           kb_material_id,
           price_id
    FROM matched
    ORDER BY price_id, kb_material_id
)
UPDATE material_prices mp
SET kb_material_id = dedup.kb_material_id
FROM dedup
WHERE mp.id = dedup.price_id;

-- Остальные цены каталога переносим в прайс-лист с явной ссылкой на материал.
INSERT INTO material_prices (supplier_id, kb_material_id, article, name, type, thickness_mm, price, currency, unit, note)
SELECT m.supplier_id,
       m.id,
       m.decor_code,
       m.name,
       m.type,
       m.thickness_mm,
       m.price_per_sheet,
       COALESCE(m.currency, 'BYN')::currency_code,
       'sheet',
       'Перенесено из каталога kb_materials (миграция 007)'
FROM kb_materials m
WHERE m.price_per_sheet IS NOT NULL
  AND m.supplier_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM material_prices mp WHERE mp.kb_material_id = m.id
  );

CREATE UNIQUE INDEX material_prices_kb_material_uidx
    ON material_prices (kb_material_id)
    WHERE kb_material_id IS NOT NULL;

ALTER TABLE kb_materials DROP COLUMN price_per_sheet;
ALTER TABLE kb_materials DROP COLUMN currency;

ALTER TABLE kb_materials
    ADD CONSTRAINT kb_materials_supplier_id_fkey
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL;

-- === kb_appliances: offers JSONB → таблица kb_appliance_offers ===

CREATE TABLE kb_appliance_offers (
    id           BIGSERIAL PRIMARY KEY,
    appliance_id TEXT NOT NULL REFERENCES kb_appliances(id) ON DELETE CASCADE,
    store_id     TEXT NOT NULL DEFAULT '',
    store_name   TEXT NOT NULL DEFAULT '',
    url          TEXT NOT NULL DEFAULT '',
    price        DOUBLE PRECISION CHECK (price IS NULL OR price >= 0),
    currency     currency_code,
    sort_order   INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX kb_appliance_offers_appliance_idx
    ON kb_appliance_offers (appliance_id, sort_order, id);

INSERT INTO kb_appliance_offers (appliance_id, store_id, store_name, url, price, currency, sort_order)
SELECT a.id,
       COALESCE(o->>'storeId', o->>'store_id', ''),
       COALESCE(o->>'storeName', o->>'store_name', ''),
       COALESCE(o->>'url', ''),
       CASE
           WHEN (o->>'price') ~ '^[0-9]+(\.[0-9]+)?$' THEN (o->>'price')::double precision
           ELSE NULL
       END,
       CASE
           WHEN o->>'currency' IN ('BYN', 'RUB', 'USD', 'EUR') THEN (o->>'currency')::currency_code
           ELSE NULL
       END,
       (ord - 1)::integer
FROM kb_appliances a
CROSS JOIN LATERAL jsonb_array_elements(
    CASE
        WHEN jsonb_typeof(a.offers) = 'array' THEN a.offers
        ELSE '[]'::jsonb
    END
) WITH ORDINALITY AS e(o, ord);

ALTER TABLE kb_appliances DROP COLUMN offers;
