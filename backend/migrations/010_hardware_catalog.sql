-- Расширение каталога фурнитуры: несколько производителей и сегментов вместо
-- единственной стартовой петли Blum. Бренд становится расширяемым значением:
-- жёсткий CHECK на пять брендов снимается, валидацию ведёт API (непустой slug),
-- а новые бренды добавляются через админку без миграции.

ALTER TABLE kb_hardware
    DROP CONSTRAINT IF EXISTS kb_hardware_brand_check;

CREATE INDEX IF NOT EXISTS kb_hardware_brand_category_idx
    ON kb_hardware (brand, category);

-- Стартовые цены — ориентиры для сравнения, а не публичные прайсы.
-- Перед закупкой их нужно уточнить у поставщика (как и остальные seed-цены).
INSERT INTO kb_hardware
    (id, name, category, brand, article, specs, price, currency, compatible_with, sort_order)
VALUES
    -- Петли: стандартная чашка 35 мм, совместимы с распашными фасадами.
    ('hettich-sensys-110', 'Петля Hettich Sensys 110° с доводчиком', 'hinge', 'hettich', 'Sensys 110 SC', '{"angle":110,"softClose":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 5.5, 'EUR', ARRAY['door_swing']::text[], 10),
    ('hettich-sensys-110-pto', 'Петля Hettich Sensys 110° push-to-open', 'hinge', 'hettich', 'Sensys 110 PTO', '{"angle":110,"softClose":false,"pushToOpen":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 6.0, 'EUR', ARRAY['door_swing']::text[], 11),
    ('gtv-h0-110', 'Петля GTV H=0 110° с доводчиком', 'hinge', 'gtv', 'GTV H=0 110 SC', '{"angle":110,"softClose":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 11, 'BYN', ARRAY['door_swing']::text[], 12),
    ('gtv-p0-110', 'Петля GTV P=0 110° push-to-open', 'hinge', 'gtv', 'GTV P=0 110 PTO', '{"angle":110,"softClose":false,"pushToOpen":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 13, 'BYN', ARRAY['door_swing']::text[], 13),
    ('boyard-110', 'Петля Boyard 110° с доводчиком', 'hinge', 'boyard', 'Boyard 110 SC', '{"angle":110,"softClose":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 9, 'BYN', ARRAY['door_swing']::text[], 14),
    ('boyard-110-pto', 'Петля Boyard 110° push-to-open', 'hinge', 'boyard', 'Boyard 110 PTO', '{"angle":110,"softClose":false,"pushToOpen":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 10.5, 'BYN', ARRAY['door_swing']::text[], 15),
    ('salice-silentia-110', 'Петля Salice Silentia 110° с доводчиком', 'hinge', 'salice', 'Silentia 110', '{"angle":110,"softClose":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 6.2, 'EUR', ARRAY['door_swing']::text[], 16),
    ('grass-tiomos-110', 'Петля Grass Tiomos 110° с доводчиком', 'hinge', 'grass', 'Tiomos 110', '{"angle":110,"softClose":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 6.8, 'EUR', ARRAY['door_swing']::text[], 17),
    ('hafele-110', 'Петля Häfele 110° с доводчиком', 'hinge', 'hafele', 'HFE 110 SC', '{"angle":110,"softClose":true,"mounting":"screw-on","cupDiameter":35}'::jsonb, 5.0, 'EUR', ARRAY['door_swing']::text[], 18),

    -- Направляющие: разные бренды и длины для ящиков и тумб.
    ('gtv-slide-450', 'Направляющие GTV 450 мм', 'drawer_slide', 'gtv', 'GTV 450', '{"length":450,"load":25,"softClose":false,"type":"ball-bearing"}'::jsonb, 18, 'BYN', ARRAY['drawer','drawer_unit','cargo']::text[], 20),
    ('gtv-slide-500', 'Направляющие GTV 500 мм', 'drawer_slide', 'gtv', 'GTV 500', '{"length":500,"load":25,"softClose":false,"type":"ball-bearing"}'::jsonb, 20, 'BYN', ARRAY['drawer','drawer_unit','cargo']::text[], 21),
    ('boyard-slide-450', 'Направляющие Boyard 450 мм', 'drawer_slide', 'boyard', 'Boyard 450', '{"length":450,"load":25,"softClose":false,"type":"ball-bearing"}'::jsonb, 15, 'BYN', ARRAY['drawer','drawer_unit','cargo']::text[], 22),
    ('boyard-slide-500', 'Направляющие Boyard 500 мм', 'drawer_slide', 'boyard', 'Boyard 500', '{"length":500,"load":25,"softClose":false,"type":"ball-bearing"}'::jsonb, 17, 'BYN', ARRAY['drawer','drawer_unit','cargo']::text[], 23),

    -- Подъёмники для верхних шкафов.
    ('blum-aventos-hk', 'Подъёмник Blum Aventos HK top', 'lift_system', 'blum', 'Aventos HK top', '{"softClose":true,"mounting":"screw-on"}'::jsonb, 45, 'EUR', ARRAY['wall_cabinet','cabinet']::text[], 30),
    ('hettich-wingline-l', 'Подъёмник Hettich WingLine L', 'lift_system', 'hettich', 'WingLine L', '{"softClose":true,"mounting":"screw-on"}'::jsonb, 36, 'EUR', ARRAY['wall_cabinet','cabinet']::text[], 31),
    ('gtv-lift', 'Подъёмник GTV для верхних шкафов', 'lift_system', 'gtv', 'GTV Lift', '{"softClose":true,"mounting":"screw-on"}'::jsonb, 32, 'BYN', ARRAY['wall_cabinet','cabinet']::text[], 32),
    ('boyard-lift', 'Подъёмник Boyard для верхних шкафов', 'lift_system', 'boyard', 'Boyard Lift', '{"softClose":true,"mounting":"screw-on"}'::jsonb, 27, 'BYN', ARRAY['wall_cabinet','cabinet']::text[], 33),

    -- Ручки: бюджетный и средний сегменты.
    ('gtv-handle-128', 'Ручка-скоба GTV 128 мм', 'handle', 'gtv', 'GTV H128', '{"length":128,"centers":96,"material":"aluminum"}'::jsonb, 8, 'BYN', ARRAY['door_swing','drawer','drawer_unit']::text[], 40),
    ('boyard-handle-128', 'Ручка-скоба Boyard 128 мм', 'handle', 'boyard', 'Boyard H128', '{"length":128,"centers":96,"material":"aluminum"}'::jsonb, 6, 'BYN', ARRAY['door_swing','drawer','drawer_unit']::text[], 41),

    -- Ножки для напольных модулей.
    ('gtv-leg-100', 'Ножка регулируемая GTV 100 мм', 'leg', 'gtv', 'GTV LEG 100', '{"height":100,"adjustment":30}'::jsonb, 6, 'BYN', ARRAY['base_cabinet','drawer_unit','corner_cabinet','corner_angled']::text[], 50),
    ('boyard-leg-100', 'Ножка регулируемая Boyard 100 мм', 'leg', 'boyard', 'Boyard LEG 100', '{"height":100,"adjustment":30}'::jsonb, 5, 'BYN', ARRAY['base_cabinet','drawer_unit','corner_cabinet','corner_angled']::text[], 51),

    -- Раздвижные системы для шкафов.
    ('gtv-sliding-2', 'Раздвижная система GTV на 2 двери', 'sliding_door', 'gtv', 'GTV Slide 2', '{"doors":2,"softClose":false}'::jsonb, 85, 'BYN', ARRAY['cabinet']::text[], 60),
    ('boyard-sliding-2', 'Раздвижная система Boyard на 2 двери', 'sliding_door', 'boyard', 'Boyard Slide 2', '{"doors":2,"softClose":false}'::jsonb, 70, 'BYN', ARRAY['cabinet']::text[], 61)
ON CONFLICT (id) DO NOTHING;
