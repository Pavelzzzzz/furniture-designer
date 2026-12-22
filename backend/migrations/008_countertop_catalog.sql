-- Столешницы: поставщики, размеры плит и цены для раскроя и сметы.
-- Нумерация 008, чтобы не пересекаться с 007_db_normalization (отдельная ветка).
-- Каталог kb_materials получает supplier_id/decor_code, а material_prices —
-- предложения нескольких поставщиков по каждому декору (38/20/12 мм).

INSERT INTO suppliers (id, name, kind, currency, contact, note) VALUES
    ('caesarstone', 'Caesarstone', 'material', 'BYN', NULL, 'Кварцевые столешницы'),
    ('technistone', 'Technistone', 'material', 'BYN', NULL, 'Кварцевые столешницы, альтернатива Caesarstone'),
    ('laplamell', 'Laplamell', 'material', 'BYN', NULL, 'Керамические столешницы'),
    ('kerama-marazzi', 'Kerama Marazzi', 'material', 'BYN', NULL, 'Керамические столешницы, альтернатива Laplamell')
ON CONFLICT (id) DO NOTHING;

-- Привязка столешниц каталога к поставщикам и артикулам прайс-листа.
UPDATE kb_materials
SET supplier_id = 'egger', decor_code = 'TOP-PF-WHITE-38'
WHERE id = 'cat-top-postform-white-38';

UPDATE kb_materials
SET supplier_id = 'caesarstone', decor_code = 'TOP-QZ-GREY-20'
WHERE id = 'cat-top-quartz-grey-20';

UPDATE kb_materials
SET supplier_id = 'laplamell', decor_code = 'TOP-CER-12'
WHERE id = 'cat-top-ceramic-12';

-- Цены столешниц: лист 3000×600 / 3200×600, толщина совпадает с каталогом.
-- После 007_db_normalization колонка `type` в material_prices обязательна.
INSERT INTO material_prices (supplier_id, type, article, name, thickness_mm, price, currency, unit, note) VALUES
    ('egger', 'countertop', 'TOP-PF-WHITE-38', 'Столешница постформинг 38мм белая', 38, 70, 'EUR', 'sheet', 'Стартовое значение: дилер lakfiol.by, уточнить'),
    ('lamarty', 'countertop', 'TOP-PF-WHITE-38', 'Столешница постформинг 38мм белая', 38, 235, 'BYN', 'sheet', 'Стартовое значение, уточнить'),
    ('caesarstone', 'countertop', 'TOP-QZ-GREY-20', 'Столешница кварц 20мм серая', 20, 740, 'BYN', 'sheet', 'Стартовое значение, уточнить'),
    ('technistone', 'countertop', 'TOP-QZ-GREY-20', 'Столешница кварц 20мм серая', 20, 795, 'BYN', 'sheet', 'Стартовое значение, уточнить'),
    ('laplamell', 'countertop', 'TOP-CER-12', 'Керамическая столешница 12мм', 12, 590, 'BYN', 'sheet', 'Стартовое значение, уточнить'),
    ('kerama-marazzi', 'countertop', 'TOP-CER-12', 'Керамическая столешница 12мм', 12, 640, 'BYN', 'sheet', 'Стартовое значение, уточнить');
