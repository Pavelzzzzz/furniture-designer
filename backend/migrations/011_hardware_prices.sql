-- Прайс-лист для расширенного каталога фурнитуры (миграция 010).
-- Без строк в hardware_prices выбранная модель не попадает в смету: backend
-- сопоставляет фурнитуру по категории и (опционально) артикулу.
-- Цены — стартовые ориентиры, как и остальные seed-значения прайс-бука.

INSERT INTO suppliers (id, name, kind, currency, contact, note) VALUES
    ('salice', 'Salice', 'hardware', 'EUR', NULL, 'Петли и мебельная фурнитура'),
    ('grass', 'Grass', 'hardware', 'EUR', NULL, 'Петли и направляющие'),
    ('hafele', 'Häfele', 'hardware', 'EUR', NULL, 'Мебельная фурнитура')
ON CONFLICT (id) DO NOTHING;

-- Артикулы каталога и прайс-бука должны совпадать: по ним выбранная модель
-- сужает варианты в смете. У Blum в каталоге артикулы 71T…, в старом прайсе
-- были 71B…
UPDATE hardware_prices
SET article = '71T3550'
WHERE supplier_id = 'blum' AND category = 'hinge' AND article = '71B3550';

UPDATE hardware_prices
SET article = '71T3650'
WHERE supplier_id = 'blum' AND category = 'hinge' AND article = '71B3650';

-- Направляющие GTV/Boyard 450 мм уже были в прайсе без артикула: привязываем
-- их к позициям каталога по бренду, категории и длине из specs (а не по маске
-- имени), чтобы не плодить дубли одного бренда в смете. Промах не проглатывается:
-- если для позиции каталога нашлось не ровно одна строка прайса, миграция
-- явно предупреждает об этом в логах.
DO $$
DECLARE
    catalog_row RECORD;
    affected INTEGER;
BEGIN
    FOR catalog_row IN
        SELECT brand, article, name
        FROM kb_hardware
        WHERE brand IN ('gtv', 'boyard')
          AND category = 'drawer_slide'
          AND specs->>'length' = '450'
    LOOP
        UPDATE hardware_prices
        SET article = catalog_row.article, name = catalog_row.name
        WHERE supplier_id = catalog_row.brand
          AND category = 'drawer_slide'
          AND article IS NULL
          AND unit = 'pair';
        GET DIAGNOSTICS affected = ROW_COUNT;
        IF affected <> 1 THEN
            RAISE WARNING '011_hardware_prices: для % (%) ожидалась 1 строка прайса, обновлено %',
                catalog_row.brand, catalog_row.article, affected;
        END IF;
    END LOOP;
END $$;

INSERT INTO hardware_prices
    (supplier_id, article, name, category, price, currency, unit, note)
VALUES
    -- Петли
    ('hettich', 'Sensys 110 SC', 'Петля Hettich Sensys 110° с доводчиком', 'hinge', 5.5, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('hettich', 'Sensys 110 PTO', 'Петля Hettich Sensys 110° push-to-open', 'hinge', 6.0, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('gtv', 'GTV H=0 110 SC', 'Петля GTV H=0 110° с доводчиком', 'hinge', 11, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('gtv', 'GTV P=0 110 PTO', 'Петля GTV P=0 110° push-to-open', 'hinge', 13, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('boyard', 'Boyard 110 SC', 'Петля Boyard 110° с доводчиком', 'hinge', 9, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('boyard', 'Boyard 110 PTO', 'Петля Boyard 110° push-to-open', 'hinge', 10.5, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('salice', 'Silentia 110', 'Петля Salice Silentia 110° с доводчиком', 'hinge', 6.2, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('grass', 'Tiomos 110', 'Петля Grass Tiomos 110° с доводчиком', 'hinge', 6.8, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('hafele', 'HFE 110 SC', 'Петля Häfele 110° с доводчиком', 'hinge', 5.0, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),

    -- Направляющие (450 мм привязаны выше, добавляем 500 мм)
    ('gtv', 'GTV 500', 'Направляющие GTV 500 мм', 'drawer_slide', 20, 'BYN', 'pair', 'Стартовое значение, уточнить у поставщика'),
    ('boyard', 'Boyard 500', 'Направляющие Boyard 500 мм', 'drawer_slide', 17, 'BYN', 'pair', 'Стартовое значение, уточнить у поставщика'),

    -- Подъёмники
    ('blum', 'Aventos HK top', 'Подъёмник Blum Aventos HK top', 'lift_system', 45, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('hettich', 'WingLine L', 'Подъёмник Hettich WingLine L', 'lift_system', 36, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('gtv', 'GTV Lift', 'Подъёмник GTV для верхних шкафов', 'lift_system', 32, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('boyard', 'Boyard Lift', 'Подъёмник Boyard для верхних шкафов', 'lift_system', 27, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),

    -- Ручки
    ('gtv', 'GTV H128', 'Ручка-скоба GTV 128 мм', 'handle', 8, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('boyard', 'Boyard H128', 'Ручка-скоба Boyard 128 мм', 'handle', 6, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),

    -- Ножки
    ('gtv', 'GTV LEG 100', 'Ножка регулируемая GTV 100 мм', 'leg', 6, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('boyard', 'Boyard LEG 100', 'Ножка регулируемая Boyard 100 мм', 'leg', 5, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),

    -- Раздвижные системы
    ('gtv', 'GTV Slide 2', 'Раздвижная система GTV на 2 двери', 'sliding_door', 85, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('boyard', 'Boyard Slide 2', 'Раздвижная система Boyard на 2 двери', 'sliding_door', 70, 'BYN', 'piece', 'Стартовое значение, уточнить у поставщика')
ON CONFLICT (supplier_id, article, category) DO NOTHING;
