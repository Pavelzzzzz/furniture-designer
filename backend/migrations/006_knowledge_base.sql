-- База знаний на бэкенде (отказ от Local-first): каталоги материалов, техники,
-- фурнитуры и пресеты модулей переезжают из захардкоженных констант фронтенда
-- в БД. Фронтенд получает их через GET /api/kb/*, админ — CRUD с проверкой роли.
-- Роль администратора: users.is_admin; первичные админы задаются env ADMIN_EMAILS.

ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE kb_materials (
    id              TEXT PRIMARY KEY,
    section         TEXT NOT NULL CHECK (section IN ('ldsp', 'mdf', 'facade', 'edge', 'countertop')),
    name            TEXT NOT NULL,
    type            TEXT NOT NULL CHECK (type IN ('ldsp', 'mdf', 'acrylic', 'glass', 'edge', 'countertop')),
    thickness_mm    DOUBLE PRECISION NOT NULL DEFAULT 16 CHECK (thickness_mm > 0),
    color           TEXT,
    price_per_sheet DOUBLE PRECISION CHECK (price_per_sheet IS NULL OR price_per_sheet >= 0),
    currency        TEXT CHECK (currency IN ('BYN', 'RUB', 'USD', 'EUR')),
    sheet_width_mm  INTEGER CHECK (sheet_width_mm IS NULL OR sheet_width_mm > 0),
    sheet_height_mm INTEGER CHECK (sheet_height_mm IS NULL OR sheet_height_mm > 0),
    vendor          TEXT,
    supplier_id     TEXT, -- ссылка на suppliers(id) без FK: каталог может опережать прайс-листы
    decor_code      TEXT,
    sort_order      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX kb_materials_section_idx ON kb_materials (section, sort_order);

CREATE TABLE kb_appliances (
    id           TEXT PRIMARY KEY,
    category     TEXT NOT NULL CHECK (category IN ('fridge', 'microwave', 'hob', 'oven', 'sink')),
    brand        TEXT NOT NULL,
    model        TEXT NOT NULL,
    name         TEXT NOT NULL,
    width_mm     INTEGER NOT NULL CHECK (width_mm > 0),
    height_mm    INTEGER NOT NULL CHECK (height_mm > 0),
    depth_mm     INTEGER NOT NULL CHECK (depth_mm > 0),
    finish       TEXT NOT NULL CHECK (finish IN ('white', 'steel', 'black')),
    energy_class TEXT,
    power_w      INTEGER CHECK (power_w IS NULL OR power_w >= 0),
    features     TEXT[] NOT NULL DEFAULT '{}',
    -- Низ корпуса над полом (мм); по умолчанию берётся из категории.
    elevation_mm INTEGER NOT NULL DEFAULT 0 CHECK (elevation_mm >= 0),
    -- Предложения магазинов: [{storeId, storeName, url, price, currency}].
    offers       JSONB NOT NULL DEFAULT '[]',
    sort_order   INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX kb_appliances_category_idx ON kb_appliances (category, sort_order);

CREATE TABLE kb_hardware (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    category        TEXT NOT NULL CHECK (category IN ('hinge', 'drawer_slide', 'lift_system', 'sliding_door', 'leg', 'connector', 'handle')),
    brand           TEXT NOT NULL CHECK (brand IN ('blum', 'hettich', 'gtv', 'boyard', 'generic')),
    article         TEXT NOT NULL DEFAULT '',
    specs           JSONB NOT NULL DEFAULT '{}',
    price           DOUBLE PRECISION CHECK (price IS NULL OR price >= 0),
    currency        TEXT CHECK (currency IN ('BYN', 'RUB', 'USD', 'EUR')),
    compatible_with TEXT[] NOT NULL DEFAULT '{}',
    sort_order      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX kb_hardware_category_idx ON kb_hardware (category, sort_order);

CREATE TABLE kb_module_presets (
    type         TEXT PRIMARY KEY,
    label        TEXT NOT NULL,
    icon         TEXT NOT NULL,
    width_mm     INTEGER NOT NULL CHECK (width_mm > 0),
    height_mm    INTEGER NOT NULL CHECK (height_mm > 0),
    depth_mm     INTEGER NOT NULL CHECK (depth_mm > 0),
    elevation_mm INTEGER NOT NULL DEFAULT 0 CHECK (elevation_mm >= 0),
    parameters   JSONB NOT NULL DEFAULT '{}',
    sort_order   INTEGER NOT NULL DEFAULT 0
);

-- === Сиды: текущие каталоги фронтенда переезжают как стартовые редактируемые данные ===

INSERT INTO kb_materials (id, section, name, type, thickness_mm, color, price_per_sheet, currency, sheet_width_mm, sheet_height_mm, vendor, supplier_id, decor_code, sort_order) VALUES('cat-egger-w980-16', 'ldsp', 'ЛДСП EGGER W980 Snow White 16мм', 'ldsp', 16, '#F5F5F2', 62, 'EUR', 2800, 2070, 'EGGER', 'egger', 'W980', 0),
('cat-egger-w980-18', 'ldsp', 'ЛДСП EGGER W980 Snow White 18мм', 'ldsp', 18, '#F5F5F2', 68, 'EUR', 2800, 2070, 'EGGER', 'egger', 'W980', 1),
('cat-egger-h1180-16', 'ldsp', 'ЛДСП EGGER H1180 Oak Natural 16мм', 'ldsp', 16, '#C89F6F', 65, 'EUR', 2800, 2070, 'EGGER', 'egger', 'H1180', 2),
('cat-egger-h1180-22', 'ldsp', 'ЛДСП EGGER H1180 Oak Natural 22мм', 'ldsp', 22, '#C89F6F', 84, 'EUR', 2800, 2070, 'EGGER', 'egger', 'H1180', 3),
('cat-egger-u961-16', 'ldsp', 'ЛДСП EGGER U961 Silver Grey 16мм', 'ldsp', 16, '#B8BCBE', 65, 'EUR', 2800, 2070, 'EGGER', 'egger', 'U961', 4),
('cat-kronospan-9682-16', 'ldsp', 'ЛДСП Kronospan 9682 Snow White 16мм', 'ldsp', 16, '#F5F5F2', 55, 'EUR', 2800, 2070, 'Kronospan', 'kronospan', '9682', 5),
('cat-kronospan-8683-16', 'ldsp', 'ЛДСП Kronospan 8683 Silver Grey 16мм', 'ldsp', 16, '#B8BCBE', 57, 'EUR', 2800, 2070, 'Kronospan', 'kronospan', '8683', 6),
('cat-kronospan-h3734-18', 'ldsp', 'ЛДСП Kronospan H3734 Rustic Oak 18мм', 'ldsp', 18, '#A97B4F', 63, 'EUR', 2800, 2070, 'Kronospan', 'kronospan', 'H3734', 7),
('cat-kronospan-k021-25', 'ldsp', 'ЛДСП Kronospan K021 White 25мм', 'ldsp', 25, '#FFFFFF', 78, 'EUR', 2800, 2070, 'Kronospan', 'kronospan', 'K021', 8),
('cat-lamarty-b01-16', 'ldsp', 'ЛДСП Lamarty Белый 16мм', 'ldsp', 16, '#FFFFFF', 118, 'BYN', 2800, 2070, 'Lamarty', 'lamarty', 'B01', 9),
('cat-lamarty-d04-16', 'ldsp', 'ЛДСП Lamarty Дуб Сонома 16мм', 'ldsp', 16, '#D9B88C', 124, 'BYN', 2800, 2070, 'Lamarty', 'lamarty', 'D04', 10),
('cat-lamarty-d04-18', 'ldsp', 'ЛДСП Lamarty Дуб Сонома 18мм', 'ldsp', 18, '#D9B88C', 137, 'BYN', 2800, 2070, 'Lamarty', 'lamarty', 'D04', 11),
('cat-lamarty-w01-10', 'ldsp', 'ЛДСП Lamarty Белый 10мм (задняя стенка)', 'ldsp', 10, '#FFFFFF', 76, 'BYN', 2800, 2070, 'Lamarty', 'lamarty', 'W01', 12),
('cat-swisspan-p01-16', 'ldsp', 'ЛДСП Swisspan Перламутр 16мм', 'ldsp', 16, '#EDEAE4', 112, 'BYN', 2800, 2070, 'Swisspan', 'swisspan', 'P01', 13),
('cat-swisspan-d12-22', 'ldsp', 'ЛДСП Swisspan Дуб Табак 22мм', 'ldsp', 22, '#7A5236', 156, 'BYN', 2800, 2070, 'Swisspan', 'swisspan', 'D12', 14),
('cat-mdf-paint-16', 'mdf', 'МДФ 16мм под покраску', 'mdf', 16, '#F0EAD8', 89, 'BYN', 2800, 2070, 'Lamarty', 'lamarty', NULL, 15),
('cat-mdf-lam-16', 'mdf', 'МДФ ламинированный 16мм белый', 'mdf', 16, '#FFFFFF', 104, 'BYN', 2800, 2070, 'Swisspan', 'swisspan', NULL, 16),
('cat-acrylic-white-18', 'facade', 'Акрил глянец белый 18мм', 'acrylic', 18, '#FFFFFF', 312, 'BYN', 2800, 1300, 'Гардена', NULL, NULL, 17),
('cat-acrylic-black-18', 'facade', 'Акрил глянец чёрный 18мм', 'acrylic', 18, '#1A1A1A', 329, 'BYN', 2800, 1300, 'Гардена', NULL, NULL, 18),
('cat-pet-grey-18', 'facade', 'PET сатин серый 18мм', 'acrylic', 18, '#8E9295', 268, 'BYN', 2800, 1300, 'Swisspan', 'swisspan', NULL, 19),
('cat-glass-clear-4', 'facade', 'Стекло float прозрачное 4мм', 'glass', 4, '#DFF3F5', 96, 'BYN', 1600, 2200, 'Салаватстекло', NULL, NULL, 20),
('cat-edge-pvh-white-2', 'edge', 'Кромка ПВХ 2мм белая (рулон 100м)', 'edge', 2, '#FFFFFF', 74, 'BYN', NULL, NULL, 'ÖkoNorm', NULL, NULL, 21),
('cat-edge-pvh-oak-2', 'edge', 'Кромка ПВХ 2мм дуб (рулон 100м)', 'edge', 2, '#C89F6F', 79, 'BYN', NULL, NULL, 'ÖkoNorm', NULL, NULL, 22),
('cat-edge-abs-white-1', 'edge', 'Кромка ABS 1мм белая (рулон 100м)', 'edge', 1, '#FFFFFF', 61, 'BYN', NULL, NULL, 'REHAU', NULL, NULL, 23),
('cat-edge-mel-white-08', 'edge', 'Кромка меламиновая 0.8мм белая (рулон 100м)', 'edge', 0.8, '#FFFFFF', 34, 'BYN', NULL, NULL, 'Papco', NULL, NULL, 24),
('cat-top-postform-white-38', 'countertop', 'Столешница постформинг 38мм белая', 'countertop', 38, '#FAFAF8', 70, 'EUR', 3000, 600, 'Egger', 'egger', NULL, 25),
('cat-top-quartz-grey-20', 'countertop', 'Столешница кварц 20мм серая', 'countertop', 20, '#9DA3A6', 740, 'BYN', 3200, 600, 'Caesarstone', NULL, NULL, 26),
('cat-top-ceramic-12', 'countertop', 'Керамическая столешница 12мм', 'countertop', 12, '#E8E6E1', 590, 'BYN', 3200, 600, 'Laplamell', NULL, NULL, 27)
ON CONFLICT (id) DO NOTHING;

INSERT INTO kb_appliances (id, category, brand, model, name, width_mm, height_mm, depth_mm, finish, energy_class, power_w, features, elevation_mm, offers, sort_order) VALUES
('samsung-rb34t602eww', 'fridge', 'Samsung', 'RB34T602EWW', 'Холодильник Samsung RB34T602EWW', 595, 1853, 658, 'white', 'A++', NULL, ARRAY['No Frost', 'Две камеры', 'Inverter']::text[], 0, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":1899,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":1949,"currency":"BYN"}]'::jsonb, 0),
('lg-ga-b509smum', 'fridge', 'LG', 'GA-B509SMUM', 'Холодильник LG GA-B509SMUM', 595, 2030, 682, 'steel', 'A++', NULL, ARRAY['Total No Frost', 'DoorCooling+', 'Smart Diagnosis']::text[], 0, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":2399,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":2329,"currency":"BYN"}]'::jsonb, 1),
('bosch-kgn39vw22u', 'fridge', 'Bosch', 'KGN39VW22U', 'Холодильник Bosch Serie 4 KGN39VW22U', 600, 2030, 665, 'white', 'A++', NULL, ARRAY['VitaFresh', 'No Frost', 'Multi Airflow']::text[], 0, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":2799,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":2899,"currency":"BYN"}]'::jsonb, 2),
('bosch-hbf014br0m', 'oven', 'Bosch', 'HBF014BR0M', 'Духовой шкаф Bosch Serie 4 HBF014BR0M', 594, 595, 570, 'black', 'A', 2990, ARRAY['Встраиваемый', '8 режимов', 'Гриль', 'Конвекция']::text[], 750, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":1399,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":1449,"currency":"BYN"}]'::jsonb, 3),
('electrolux-eof3h50bk', 'oven', 'Electrolux', 'EOF3H50BK', 'Духовой шкаф Electrolux EOF3H50BK', 594, 594, 570, 'black', 'A+', 2600, ARRAY['Встраиваемый', '7 режимов', 'Гриль']::text[], 750, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":1099,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":1059,"currency":"BYN"}]'::jsonb, 4),
('hansa-boew68111', 'oven', 'Hansa', 'BOEW68111', 'Духовой шкаф Hansa BOEW68111', 595, 595, 570, 'black', 'A', 2900, ARRAY['Встраиваемый', '8 режимов', 'Гриль', 'Конвекция']::text[], 750, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":749,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":719,"currency":"BYN"}]'::jsonb, 5),
('bosch-pue611bb1e', 'hob', 'Bosch', 'PUE611BB1E', 'Варочная панель Bosch Serie 4 PUE611BB1E', 592, 51, 522, 'black', NULL, 4600, ARRAY['Стеклокерамика', '4 зоны', 'TouchControl']::text[], 850, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":1099,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":1149,"currency":"BYN"}]'::jsonb, 6),
('electrolux-ehf6241fok', 'hob', 'Electrolux', 'EHF6241FOK', 'Варочная панель Electrolux EHF6241FOK', 590, 52, 520, 'black', NULL, 6000, ARRAY['Стеклокерамика', '4 зоны', 'Остаточное тепло']::text[], 850, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":849,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":819,"currency":"BYN"}]'::jsonb, 7),
('hansa-bhc66524', 'hob', 'Hansa', 'BHC66524', 'Варочная панель Hansa BHC66524', 580, 50, 510, 'black', NULL, 6000, ARRAY['Стеклокерамика', '4 зоны', 'Сенсорное управление']::text[], 850, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":469,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":449,"currency":"BYN"}]'::jsonb, 8),
('bosch-bfl523ms3', 'microwave', 'Bosch', 'BFL523MS3', 'Микроволновка Bosch Serie 6 BFL523MS3', 594, 388, 388, 'steel', NULL, 800, ARRAY['Встраиваемая', '8 программ', 'Гриль']::text[], 1350, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":999,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":1049,"currency":"BYN"}]'::jsonb, 9),
('samsung-ms23k3513ak', 'microwave', 'Samsung', 'MS23K3513AK', 'Микроволновка Samsung MS23K3513AK', 489, 275, 377, 'black', NULL, 800, ARRAY['Гриль', 'Био-керамическое покрытие']::text[], 1350, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":349,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":329,"currency":"BYN"}]'::jsonb, 10),
('lg-ms-2042db', 'microwave', 'LG', 'MS-2042DB', 'Микроволновка LG MS-2042DB', 451, 259, 353, 'black', NULL, 700, ARRAY['5 уровней мощности', 'Таймер']::text[], 1350, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":279,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":269,"currency":"BYN"}]'::jsonb, 11),
('franke-amf-7845-1b', 'sink', 'Franke', 'AMF 7845-1B', 'Мойка Franke AMF 7845-1B', 780, 200, 440, 'steel', NULL, NULL, ARRAY['Врезная', 'Нержавеющая сталь', 'Шумопоглощение']::text[], 650, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":219,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":235,"currency":"BYN"}]'::jsonb, 12),
('omo-kristo-78', 'sink', 'Omo', 'Kristo 78', 'Мойка Omo Kristo 78', 780, 200, 440, 'steel', NULL, NULL, ARRAY['Врезная', 'Нержавеющая сталь', 'Заглушка в комплекте']::text[], 650, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":149,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":139,"currency":"BYN"}]'::jsonb, 13),
('elba-verona-74', 'sink', 'Elba', 'Verona 74', 'Мойка Elba Verona 74', 740, 190, 430, 'steel', NULL, NULL, ARRAY['Врезная', 'Нержавеющая сталь', 'Компактная чаша']::text[], 650, '[{"storeId":"5element","storeName":"5element.by","url":"https://5element.by","price":165,"currency":"BYN"},{"storeId":"21vek","storeName":"21vek.by","url":"https://21vek.by","price":159,"currency":"BYN"}]'::jsonb, 14)
ON CONFLICT (id) DO NOTHING;

INSERT INTO kb_hardware (id, name, category, brand, article, specs, price, currency, compatible_with, sort_order) VALUES
('blum-clip-top-110', 'Петля Blum CLIP top 110°', 'hinge', 'blum', '71T3550', '{"angle":110,"softClose":true,"mounting":"screw-on"}'::jsonb, 120, 'EUR', ARRAY['door_swing']::text[], 0),
('blum-clip-top-170', 'Петля Blum CLIP top 170°', 'hinge', 'blum', '71T3650', '{"angle":170,"softClose":true,"mounting":"screw-on"}'::jsonb, 180, 'EUR', ARRAY['door_swing']::text[], 1),
('blum-tandem-50', 'Направляющие Blum TANDEM 500мм', 'drawer_slide', 'blum', '550H5000', '{"length":500,"load":30,"softClose":true,"type":"undermount"}'::jsonb, 450, 'EUR', ARRAY['drawer']::text[], 2),
('blum-tandem-45', 'Направляющие Blum TANDEM 450мм', 'drawer_slide', 'blum', '550H4500', '{"length":450,"load":30,"softClose":true,"type":"undermount"}'::jsonb, 420, 'EUR', ARRAY['drawer']::text[], 3),
('hettich-quadro-50', 'Направляющие Hettich Quadro V6 500мм', 'drawer_slide', 'hettich', '9158770', '{"length":500,"load":30,"softClose":true,"type":"undermount"}'::jsonb, 380, 'EUR', ARRAY['drawer']::text[], 4),
('confirmin-7x50', 'Конфирмат 7×50мм', 'connector', 'generic', 'CONF-7x50', '{"diameter":7,"length":50}'::jsonb, 2, 'BYN', ARRAY['cabinet', 'base_cabinet', 'wall_cabinet']::text[], 5),
('eccentric-15', 'Экцентрик 15мм', 'connector', 'generic', 'ECC-15', '{"diameter":15}'::jsonb, 3, 'BYN', ARRAY['cabinet', 'base_cabinet', 'wall_cabinet']::text[], 6),
('leg-adjustable-100', 'Ножка регулируемая 100мм', 'leg', 'generic', 'LEG-100', '{"height":100,"adjustment":30}'::jsonb, 45, 'BYN', ARRAY['base_cabinet']::text[], 7)
ON CONFLICT (id) DO NOTHING;

INSERT INTO kb_module_presets (type, label, icon, width_mm, height_mm, depth_mm, elevation_mm, parameters, sort_order) VALUES
('cabinet', 'Шкаф', '📦', 800, 2400, 600, 0, '{"thickness":16,"backThickness":3,"shelfCount":4,"doorCount":2}'::jsonb, 0),
('base_cabinet', 'Напольный', '🗄️', 800, 850, 600, 0, '{"thickness":16,"backThickness":3,"shelfCount":1,"doorCount":2}'::jsonb, 1),
('wall_cabinet', 'Навесной', '📐', 800, 700, 300, 1400, '{"thickness":16,"backThickness":3,"shelfCount":2,"doorCount":2}'::jsonb, 2),
('corner_cabinet', 'Угловой', '📐', 800, 850, 800, 0, '{"thickness":16,"backThickness":3,"shelfCount":1,"doorCount":1}'::jsonb, 3),
('corner_angled', 'Угловой скошенный', '🔺', 900, 850, 900, 0, '{"thickness":16,"backThickness":3,"shelfCount":1,"doorCount":1,"chamfer":500}'::jsonb, 4),
('drawer_unit', 'Тумба с ящиками', '🧰', 600, 850, 600, 0, '{"thickness":16,"backThickness":3,"shelfCount":0,"doorCount":0,"drawerCount":3}'::jsonb, 5),
('cargo', 'Карго', '🧺', 250, 2100, 600, 0, '{"thickness":16,"backThickness":3,"shelfCount":4,"doorCount":1}'::jsonb, 6),
('shelf', 'Полка', '📏', 800, 18, 300, 0, '{"thickness":18,"backThickness":0,"shelfCount":0,"doorCount":0}'::jsonb, 7),
('custom', 'Свой модуль', '🧩', 700, 900, 600, 0, '{"thickness":16,"backThickness":3,"shelfCount":0,"doorCount":0}'::jsonb, 8),
('appliance', 'Техника', '🔌', 594, 595, 570, 750, '{"category":"oven","applianceId":"bosch-hbf014br0m","finish":"black","thickness":0,"backThickness":0,"shelfCount":0,"doorCount":0}'::jsonb, 9)
ON CONFLICT (type) DO NOTHING;
