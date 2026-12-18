-- Фаза 6: каталог бытовой техники (реальные модели магазинов РБ).
-- Строки категории `appliance:<id модели>` сопоставляются в смете так же,
-- как фурнитура: по category. Цены стартовые (BYN), уточнять в магазинах.
-- Уникальный индекс делает миграцию идемпотентной (ON CONFLICT DO NOTHING).
CREATE UNIQUE INDEX IF NOT EXISTS hardware_prices_supplier_article_category
    ON hardware_prices (supplier_id, article, category);

INSERT INTO suppliers (id, name, kind, currency, contact, note) VALUES
    ('5element', '5element.by', 'hardware', 'BYN', 'https://5element.by', 'Магазин техники, Минск'),
    ('21vek', '21vek.by', 'hardware', 'BYN', 'https://21vek.by', 'Онлайн-гипермаркет, Минск')
ON CONFLICT (id) DO NOTHING;

INSERT INTO hardware_prices (supplier_id, article, name, category, price, currency, unit, note) VALUES
    -- Холодильники
    ('5element', 'RB34T602EWW', 'Холодильник Samsung RB34T602EWW', 'appliance:samsung-rb34t602eww', 1899, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'RB34T602EWW', 'Холодильник Samsung RB34T602EWW', 'appliance:samsung-rb34t602eww', 1949, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('5element', 'GA-B509SMUM', 'Холодильник LG GA-B509SMUM', 'appliance:lg-ga-b509smum', 2399, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'GA-B509SMUM', 'Холодильник LG GA-B509SMUM', 'appliance:lg-ga-b509smum', 2329, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('5element', 'KGN39VW22U', 'Холодильник Bosch Serie 4 KGN39VW22U', 'appliance:bosch-kgn39vw22u', 2799, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'KGN39VW22U', 'Холодильник Bosch Serie 4 KGN39VW22U', 'appliance:bosch-kgn39vw22u', 2899, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    -- Духовые шкафы
    ('5element', 'HBF014BR0M', 'Духовой шкаф Bosch Serie 4 HBF014BR0M', 'appliance:bosch-hbf014br0m', 1399, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'HBF014BR0M', 'Духовой шкаф Bosch Serie 4 HBF014BR0M', 'appliance:bosch-hbf014br0m', 1449, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('5element', 'EOF3H50BK', 'Духовой шкаф Electrolux EOF3H50BK', 'appliance:electrolux-eof3h50bk', 1099, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'EOF3H50BK', 'Духовой шкаф Electrolux EOF3H50BK', 'appliance:electrolux-eof3h50bk', 1059, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('5element', 'BOEW68111', 'Духовой шкаф Hansa BOEW68111', 'appliance:hansa-boew68111', 749, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'BOEW68111', 'Духовой шкаф Hansa BOEW68111', 'appliance:hansa-boew68111', 719, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    -- Варочные панели
    ('5element', 'PUE611BB1E', 'Варочная панель Bosch Serie 4 PUE611BB1E', 'appliance:bosch-pue611bb1e', 1099, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'PUE611BB1E', 'Варочная панель Bosch Serie 4 PUE611BB1E', 'appliance:bosch-pue611bb1e', 1149, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('5element', 'EHF6241FOK', 'Варочная панель Electrolux EHF6241FOK', 'appliance:electrolux-ehf6241fok', 849, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'EHF6241FOK', 'Варочная панель Electrolux EHF6241FOK', 'appliance:electrolux-ehf6241fok', 819, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('5element', 'BHC66524', 'Варочная панель Hansa BHC66524', 'appliance:hansa-bhc66524', 469, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'BHC66524', 'Варочная панель Hansa BHC66524', 'appliance:hansa-bhc66524', 449, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    -- Микроволновки
    ('5element', 'BFL523MS3', 'Микроволновка Bosch Serie 6 BFL523MS3', 'appliance:bosch-bfl523ms3', 999, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'BFL523MS3', 'Микроволновка Bosch Serie 6 BFL523MS3', 'appliance:bosch-bfl523ms3', 1049, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('5element', 'MS23K3513AK', 'Микроволновка Samsung MS23K3513AK', 'appliance:samsung-ms23k3513ak', 349, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'MS23K3513AK', 'Микроволновка Samsung MS23K3513AK', 'appliance:samsung-ms23k3513ak', 329, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('5element', 'MS-2042DB', 'Микроволновка LG MS-2042DB', 'appliance:lg-ms-2042db', 279, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине'),
    ('21vek', 'MS-2042DB', 'Микроволновка LG MS-2042DB', 'appliance:lg-ms-2042db', 269, 'BYN', 'piece', 'Стартовая цена, уточнить в магазине')
ON CONFLICT DO NOTHING;
