-- Фаза 1: каталог цен поставщиков и подрядчиков (Республика Беларусь).
-- Все seed-значения — стартовые редактируемые оценки с пометкой источника в note.

CREATE TABLE suppliers (
    id      TEXT PRIMARY KEY,
    name    TEXT NOT NULL,
    kind    TEXT NOT NULL CHECK (kind IN ('material', 'hardware', 'service')),
    currency TEXT NOT NULL CHECK (currency IN ('BYN', 'RUB', 'USD', 'EUR')),
    contact TEXT,
    note    TEXT
);

CREATE TABLE material_prices (
    id           BIGSERIAL PRIMARY KEY,
    supplier_id  TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    article      TEXT, -- декор/артикул, напр. EGGER W980
    name         TEXT NOT NULL,
    thickness_mm DOUBLE PRECISION NOT NULL DEFAULT 16,
    price        DOUBLE PRECISION NOT NULL CHECK (price >= 0),
    currency     TEXT NOT NULL CHECK (currency IN ('BYN', 'RUB', 'USD', 'EUR')),
    unit         TEXT NOT NULL DEFAULT 'sheet', -- sheet | m2
    note         TEXT
);

CREATE INDEX material_prices_supplier_idx ON material_prices (supplier_id);
CREATE INDEX material_prices_article_idx ON material_prices (article);

CREATE TABLE hardware_prices (
    id          BIGSERIAL PRIMARY KEY,
    supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    article     TEXT,
    name        TEXT NOT NULL,
    category    TEXT NOT NULL, -- hinge | drawer_slide | lift_system | ...
    price       DOUBLE PRECISION NOT NULL CHECK (price >= 0),
    currency    TEXT NOT NULL CHECK (currency IN ('BYN', 'RUB', 'USD', 'EUR')),
    unit        TEXT NOT NULL DEFAULT 'piece',
    note        TEXT
);

CREATE INDEX hardware_prices_supplier_idx ON hardware_prices (supplier_id);
CREATE INDEX hardware_prices_article_idx ON hardware_prices (article);

CREATE TABLE service_rates (
    id          BIGSERIAL PRIMARY KEY,
    supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    service     TEXT NOT NULL CHECK (service IN ('cutting', 'edge_banding', 'boring')),
    unit        TEXT NOT NULL, -- m2 | m | hole
    price       DOUBLE PRECISION NOT NULL CHECK (price >= 0),
    currency    TEXT NOT NULL CHECK (currency IN ('BYN', 'RUB', 'USD', 'EUR')),
    note        TEXT
);

CREATE INDEX service_rates_supplier_idx ON service_rates (supplier_id);

-- === Поставщики материалов ===
INSERT INTO suppliers (id, name, kind, currency, contact, note) VALUES
    ('egger', 'EGGER', 'material', 'EUR', 'https://lakfiol.by', 'Дилер в РБ: lakfiol.by; цены в EUR по каталогу дилера'),
    ('kronospan', 'Kronospan', 'material', 'EUR', 'https://pro100mebel.by', 'Продажа через pro100mebel.by и 21vek.by'),
    ('lamarty', 'Lamarty', 'material', 'BYN', NULL, 'ЛДСП российских производителей'),
    ('swisspan', 'Swisspan', 'material', 'BYN', NULL, 'ЛДСП'),
    -- Подрядчики распилу/кромки (услуги)
    ('proraspil', 'Прораспил (proraspil.by)', 'service', 'BYN', 'https://proraspil.by', 'Распил ЛДСП в РБ'),
    ('mebelkoff', 'Мебелькофф (mebelkoff.by)', 'service', 'BYN', 'https://mebelkoff.by', 'Распил ЛДСП в РБ'),
    ('skupe', 'С-Купе (s-kupe.by)', 'service', 'BYN', 'https://s-kupe.by', 'Распил ЛДСП в РБ'),
    ('hlz', 'ХЛЗ (hlz.by)', 'service', 'BYN', 'https://hlz.by', 'Распил ЛДСП; диапазон 1,87–2,90 BYN/м² по позициям'),
    ('raspil-dsp', 'РаспилДСП (raspil-dsp.by)', 'service', 'BYN', 'https://raspil-dsp.by', 'Распил ЛДСП в РБ'),
    ('ldsp', 'ЛДСП.бай (ldsp.by)', 'service', 'BYN', 'https://ldsp.by', 'Распил ЛДСП в РБ'),
    ('mile', 'Майл (mile.by)', 'service', 'BYN', 'https://mile.by', 'Распил/присадка в РБ'),
    -- Поставщики фурнитуры
    ('blum', 'Blum', 'hardware', 'EUR', NULL, 'Петли, подъёмники, направляющие'),
    ('hettich', 'Hettich', 'hardware', 'EUR', NULL, 'Направляющие Quadro и др.'),
    ('gtv', 'GTV', 'hardware', 'BYN', NULL, 'Фурнитура, бюджетный сегмент'),
    ('boyard', 'Boyard', 'hardware', 'BYN', NULL, 'Фурнитура, бюджетный сегмент');

-- === Цены материалов (стартовые значения, лист 2800×2070) ===
INSERT INTO material_prices (supplier_id, article, name, thickness_mm, price, currency, unit, note) VALUES
    ('egger', 'W980', 'ЛДСП EGGER 16мм W980 Белый', 16, 340, 'BYN', 'sheet', 'Стартовое значение: дилер lakfiol.by, уточнить'),
    ('egger', 'U104', 'ЛДСП EGGER 16мм U104 Серый', 16, 345, 'BYN', 'sheet', 'Стартовое значение: дилер lakfiol.by, уточнить'),
    ('kronospan', 'D01', 'ЛДСП Kronospan 18мм Дуб натуральный', 18, 310, 'BYN', 'sheet', 'Стартовое значение: pro100mebel.by/21vek.by, уточнить'),
    ('lamarty', NULL, 'ЛДСП Lamarty 16мм', 16, 285, 'BYN', 'sheet', 'Стартовое значение, уточнить'),
    ('swisspan', NULL, 'ЛДСП Swisspan 16мм', 16, 360, 'BYN', 'sheet', 'Стартовое значение, уточнить'),
    ('egger', NULL, 'МДФ EGGER 16мм под покраску', 16, 480, 'BYN', 'sheet', 'Стартовое значение, уточнить');

-- === Цены фурнитуры (стартовые значения) ===
INSERT INTO hardware_prices (supplier_id, article, name, category, price, currency, unit, note) VALUES
    ('blum', '71B3550', 'Петля Blum CLIP top 110°', 'hinge', 9.5, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('blum', '71B3650', 'Петля Blum CLIP top 170°', 'hinge', 13.0, 'EUR', 'piece', 'Стартовое значение, уточнить у поставщика'),
    ('blum', '550H5000', 'Направляющие Blum TANDEM 500мм', 'drawer_slide', 85.0, 'EUR', 'pair', 'Стартовое значение, уточнить у поставщика'),
    ('hettich', '9158770', 'Направляющие Hettich Quadro V6 500мм', 'drawer_slide', 72.0, 'EUR', 'pair', 'Стартовое значение, уточнить у поставщика'),
    ('gtv', NULL, 'Направляющие GTV тумбы 450мм', 'drawer_slide', 18.0, 'BYN', 'pair', 'Стартовое значение, уточнить у поставщика'),
    ('boyard', NULL, 'Направляющие Boyard тумбы 450мм', 'drawer_slide', 15.0, 'BYN', 'pair', 'Стартовое значение, уточнить у поставщика');

-- === Ставки услуг распил/кромка/присадка (РБ) ===
INSERT INTO service_rates (supplier_id, service, unit, price, currency, note) VALUES
    ('proraspil', 'cutting', 'm2', 0.90, 'BYN', 'Стартовое значение ~0,9 BYN/м², уточнить'),
    ('mebelkoff', 'cutting', 'm2', 0.60, 'BYN', 'Стартовое значение ~0,60 BYN/м², уточнить'),
    ('skupe', 'cutting', 'm2', 0.68, 'BYN', 'Стартовое значение, уточнить'),
    ('hlz', 'cutting', 'm2', 1.87, 'BYN', 'Диапазон 1,87–2,90 BYN/м² по позициям'),
    ('proraspil', 'edge_banding', 'm', 1.50, 'BYN', 'Кромка ПВХ ~1,5 BYN/п.м, стартовое значение'),
    ('mebelkoff', 'edge_banding', 'm', 1.50, 'BYN', 'Кромка ПВХ ~1,5 BYN/п.м, стартовое значение'),
    ('skupe', 'edge_banding', 'm', 1.60, 'BYN', 'Стартовое значение, уточнить'),
    -- Присадка (обычно включена в распил или считается за отверстие)
    ('proraspil', 'boring', 'hole', 0.50, 'BYN', 'Стартовое значение, уточнить'),
    ('mebelkoff', 'boring', 'hole', 0.40, 'BYN', 'Стартовое значение, уточнить'),
    ('mile', 'boring', 'hole', 0.45, 'BYN', 'Стартовое значение, уточнить');