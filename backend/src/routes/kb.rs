//! База знаний: публичное чтение каталогов и CRUD для администратора.
//!
//! GET открыт всем авторизованным сценариям фронтенда (каталоги нужны в
//! редакторе), запись — только роли admin (`users.is_admin` или ADMIN_EMAILS).
//! Enum-поля валидируются на уровне запроса, чтобы получать 400, а не 500 от
//! CHECK-ограничений БД.
//!
//! Цены материалов не хранятся в `kb_materials`: единственный источник —
//! `material_prices` (строка прайс-листа связана с материалом через
//! `kb_material_id`). Предложения магазинов для техники лежат в нормализованной
//! таблице `kb_appliance_offers`, а не в JSONB.

use std::{collections::HashMap, sync::Arc};

use axum::{
    extract::{Path, State},
    Json,
};
use serde::Deserialize;
use sqlx::{PgPool, Postgres, Transaction};

use crate::{
    auth::AdminUser,
    error::{AppError, AppResult},
    models::*,
    AppState,
};

const MATERIAL_SECTIONS: &[&str] = &["ldsp", "mdf", "facade", "edge", "countertop"];
const MATERIAL_TYPES: &[&str] = &["ldsp", "mdf", "acrylic", "glass", "edge", "countertop"];
const APPLIANCE_CATEGORIES: &[&str] = &["fridge", "microwave", "hob", "oven", "sink"];
const APPLIANCE_FINISHES: &[&str] = &["white", "steel", "black"];
const HARDWARE_CATEGORIES: &[&str] = &[
    "hinge",
    "drawer_slide",
    "lift_system",
    "sliding_door",
    "leg",
    "connector",
    "handle",
];
const CURRENCIES: &[&str] = &["BYN", "RUB", "USD", "EUR"];

fn check_enum(field: &str, value: &str, allowed: &[&str]) -> AppResult<()> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(AppError::BadRequest(format!(
            "Поле «{field}»: допустимые значения — {}",
            allowed.join(", ")
        )))
    }
}

fn parse_currency(currency: Option<&str>) -> AppResult<Option<Currency>> {
    match currency {
        None => Ok(None),
        Some(value) => Currency::parse(value).map(Some).ok_or_else(|| {
            AppError::BadRequest(format!(
                "Поле «currency»: допустимые значения — {}",
                CURRENCIES.join(", ")
            ))
        }),
    }
}

// === Чтение (публичные каталоги) ===

/// Цена материала проецируется из прайс-листа через `material_prices.kb_material_id`.
const SELECT_MATERIALS: &str = r#"
    SELECT m.id, m.section, m.name, m.type, m.thickness_mm, m.color,
           p.price AS price_per_sheet, p.currency,
           m.sheet_width_mm, m.sheet_height_mm, m.vendor, m.supplier_id,
           m.decor_code, m.sort_order
    FROM kb_materials m
    LEFT JOIN material_prices p ON p.kb_material_id = m.id
"#;

async fn fetch_material(pool: &PgPool, id: &str) -> AppResult<KbMaterial> {
    let sql = format!("{SELECT_MATERIALS} WHERE m.id = $1");
    let row: KbMaterial = sqlx::query_as(&sql).bind(id).fetch_one(pool).await?;
    Ok(row)
}

pub async fn list_materials(
    State(state): State<Arc<AppState>>,
) -> AppResult<Json<Vec<KbMaterial>>> {
    let sql = format!("{SELECT_MATERIALS} ORDER BY m.section, m.sort_order, m.name");
    let rows: Vec<KbMaterial> = sqlx::query_as(&sql).fetch_all(state.db.pool()).await?;
    Ok(Json(rows))
}

const SELECT_APPLIANCES: &str = r#"
    SELECT id, category, brand, model, name, width_mm, height_mm, depth_mm,
           finish, energy_class, power_w, features, elevation_mm, sort_order
    FROM kb_appliances
"#;

#[derive(Debug, sqlx::FromRow)]
struct KbApplianceRow {
    id: String,
    category: String,
    brand: String,
    model: String,
    name: String,
    width_mm: i32,
    height_mm: i32,
    depth_mm: i32,
    finish: String,
    energy_class: Option<String>,
    power_w: Option<i32>,
    features: Vec<String>,
    elevation_mm: i32,
    sort_order: i32,
}

impl KbApplianceRow {
    fn with_offers(self, offers: Vec<KbApplianceOffer>) -> KbAppliance {
        KbAppliance {
            id: self.id,
            category: self.category,
            brand: self.brand,
            model: self.model,
            name: self.name,
            width_mm: self.width_mm,
            height_mm: self.height_mm,
            depth_mm: self.depth_mm,
            finish: self.finish,
            energy_class: self.energy_class,
            power_w: self.power_w,
            features: self.features,
            elevation_mm: self.elevation_mm,
            offers,
            sort_order: self.sort_order,
        }
    }
}

#[derive(Debug, sqlx::FromRow)]
struct KbApplianceOfferRow {
    appliance_id: String,
    store_id: String,
    store_name: String,
    url: String,
    price: Option<f64>,
    currency: Option<Currency>,
}

async fn load_offers_map(pool: &PgPool) -> AppResult<HashMap<String, Vec<KbApplianceOffer>>> {
    let rows: Vec<KbApplianceOfferRow> = sqlx::query_as(
        "SELECT appliance_id, store_id, store_name, url, price, currency
         FROM kb_appliance_offers ORDER BY appliance_id, sort_order, id",
    )
    .fetch_all(pool)
    .await?;
    let mut map: HashMap<String, Vec<KbApplianceOffer>> = HashMap::new();
    for row in rows {
        map.entry(row.appliance_id)
            .or_default()
            .push(KbApplianceOffer {
                store_id: row.store_id,
                store_name: row.store_name,
                url: row.url,
                price: row.price,
                currency: row.currency,
            });
    }
    Ok(map)
}

async fn fetch_appliance(pool: &PgPool, id: &str) -> AppResult<KbAppliance> {
    let sql = format!("{SELECT_APPLIANCES} WHERE id = $1");
    let row: KbApplianceRow = sqlx::query_as(&sql).bind(id).fetch_one(pool).await?;
    let offers: Vec<KbApplianceOffer> = sqlx::query_as(
        "SELECT store_id, store_name, url, price, currency
         FROM kb_appliance_offers WHERE appliance_id = $1 ORDER BY sort_order, id",
    )
    .bind(id)
    .fetch_all(pool)
    .await?;
    Ok(row.with_offers(offers))
}

pub async fn list_appliances(
    State(state): State<Arc<AppState>>,
) -> AppResult<Json<Vec<KbAppliance>>> {
    let sql = format!("{SELECT_APPLIANCES} ORDER BY category, sort_order, name");
    let rows: Vec<KbApplianceRow> = sqlx::query_as(&sql).fetch_all(state.db.pool()).await?;
    let mut offers = load_offers_map(state.db.pool()).await?;
    let appliances = rows
        .into_iter()
        .map(|row| {
            let list = offers.remove(&row.id).unwrap_or_default();
            row.with_offers(list)
        })
        .collect();
    Ok(Json(appliances))
}

pub async fn list_hardware(State(state): State<Arc<AppState>>) -> AppResult<Json<Vec<KbHardware>>> {
    let rows: Vec<KbHardware> =
        sqlx::query_as("SELECT * FROM kb_hardware ORDER BY category, sort_order, name")
            .fetch_all(state.db.pool())
            .await?;
    Ok(Json(rows))
}

pub async fn list_presets(
    State(state): State<Arc<AppState>>,
) -> AppResult<Json<Vec<KbModulePreset>>> {
    let rows: Vec<KbModulePreset> =
        sqlx::query_as("SELECT * FROM kb_module_presets ORDER BY sort_order, type")
            .fetch_all(state.db.pool())
            .await?;
    Ok(Json(rows))
}

// === Материалы: upsert/delete для админа ===

#[derive(Debug, Deserialize)]
pub struct UpsertMaterial {
    pub section: String,
    #[serde(rename = "type")]
    pub material_type: String,
    pub name: String,
    pub thickness_mm: f64,
    pub color: Option<String>,
    pub price_per_sheet: Option<f64>,
    pub currency: Option<String>,
    pub sheet_width_mm: Option<i32>,
    pub sheet_height_mm: Option<i32>,
    pub vendor: Option<String>,
    pub supplier_id: Option<String>,
    pub decor_code: Option<String>,
    #[serde(default)]
    pub sort_order: i32,
}

impl UpsertMaterial {
    fn validate(&self) -> AppResult<()> {
        check_enum("section", &self.section, MATERIAL_SECTIONS)?;
        check_enum("type", &self.material_type, MATERIAL_TYPES)?;
        parse_currency(self.currency.as_deref())?;
        if self.thickness_mm <= 0.0 {
            return Err(AppError::BadRequest(
                "Поле «thickness_mm» должно быть больше нуля".into(),
            ));
        }
        if self.price_per_sheet.is_some_and(|price| price < 0.0) {
            return Err(AppError::BadRequest(
                "Поле «price_per_sheet» не может быть отрицательным".into(),
            ));
        }
        Ok(())
    }
}

/// Ключ материала для поиска подходящей строки прайс-листа.
struct MaterialPriceKey {
    supplier_id: String,
    material_type: String,
    article: Option<String>,
    thickness_mm: f64,
}

impl MaterialPriceKey {
    fn new(
        supplier_id: Option<String>,
        material_type: String,
        article: Option<String>,
        thickness_mm: f64,
    ) -> Option<Self> {
        let supplier_id = supplier_id?.trim().to_string();
        if supplier_id.is_empty() {
            return None;
        }
        Some(Self {
            supplier_id,
            material_type,
            article,
            thickness_mm,
        })
    }
}

async fn find_unlinked_material_price_id(
    tx: &mut Transaction<'_, Postgres>,
    key: &MaterialPriceKey,
) -> AppResult<Option<i64>> {
    let row: Option<(i64,)> = sqlx::query_as(
        r#"SELECT id FROM material_prices
           WHERE kb_material_id IS NULL
             AND supplier_id = $1 AND type = $2
             AND article IS NOT DISTINCT FROM $3
             AND abs(thickness_mm - $4) < 0.01
             AND unit = 'sheet'
           ORDER BY id
           LIMIT 1"#,
    )
    .bind(&key.supplier_id)
    .bind(&key.material_type)
    .bind(&key.article)
    .bind(key.thickness_mm)
    .fetch_optional(&mut **tx)
    .await?;
    Ok(row.map(|(id,)| id))
}

pub async fn upsert_material(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    Path(id): Path<String>,
    Json(body): Json<UpsertMaterial>,
) -> AppResult<Json<KbMaterial>> {
    body.validate()?;
    let id = id.trim();
    if id.is_empty() || id.len() > 128 {
        return Err(AppError::BadRequest("Некорректный идентификатор".into()));
    }
    let supplier_id = body
        .supplier_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let decor_code = body
        .decor_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let requested_currency = parse_currency(body.currency.as_deref())?;
    if body.price_per_sheet.is_some() && supplier_id.is_none() {
        return Err(AppError::BadRequest(
            "Для цены материала укажите supplier_id — цена хранится в прайс-листе".into(),
        ));
    }

    let mut tx = state.db.pool().begin().await?;

    // FK kb_materials.supplier_id → suppliers(id): поставщик должен существовать.
    let supplier_currency = match &supplier_id {
        Some(sid) => {
            let row: Option<(Currency,)> =
                sqlx::query_as("SELECT currency FROM suppliers WHERE id = $1")
                    .bind(sid)
                    .fetch_optional(&mut *tx)
                    .await?;
            match row {
                Some((currency,)) => Some(currency),
                None => {
                    return Err(AppError::BadRequest(format!(
                        "Неизвестный поставщик «{sid}»"
                    )));
                }
            }
        }
        None => None,
    };

    sqlx::query(
        r#"INSERT INTO kb_materials (id, section, name, type, thickness_mm, color,
                                     sheet_width_mm, sheet_height_mm, vendor, supplier_id,
                                     decor_code, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO UPDATE SET
               section = EXCLUDED.section, name = EXCLUDED.name, type = EXCLUDED.type,
               thickness_mm = EXCLUDED.thickness_mm, color = EXCLUDED.color,
               sheet_width_mm = EXCLUDED.sheet_width_mm, sheet_height_mm = EXCLUDED.sheet_height_mm,
               vendor = EXCLUDED.vendor, supplier_id = EXCLUDED.supplier_id,
               decor_code = EXCLUDED.decor_code, sort_order = EXCLUDED.sort_order"#,
    )
    .bind(id)
    .bind(&body.section)
    .bind(&body.name)
    .bind(&body.material_type)
    .bind(body.thickness_mm)
    .bind(&body.color)
    .bind(body.sheet_width_mm)
    .bind(body.sheet_height_mm)
    .bind(&body.vendor)
    .bind(&supplier_id)
    .bind(&decor_code)
    .bind(body.sort_order)
    .execute(&mut *tx)
    .await?;

    match body.price_per_sheet {
        Some(price) => {
            let key = MaterialPriceKey::new(
                supplier_id.clone(),
                body.material_type.clone(),
                decor_code.clone(),
                body.thickness_mm,
            )
            .ok_or_else(|| {
                AppError::BadRequest(
                    "Для цены материала укажите supplier_id — цена хранится в прайс-листе".into(),
                )
            })?;
            let currency =
                requested_currency.unwrap_or_else(|| supplier_currency.unwrap_or(Currency::BYN));
            let linked: Option<(i64,)> =
                sqlx::query_as("SELECT id FROM material_prices WHERE kb_material_id = $1")
                    .bind(id)
                    .fetch_optional(&mut *tx)
                    .await?;
            if let Some((pid,)) = linked {
                sqlx::query(
                    r#"UPDATE material_prices
                       SET supplier_id = $1, type = $2, article = $3, thickness_mm = $4,
                           name = $5, price = $6, currency = $7
                       WHERE id = $8"#,
                )
                .bind(&key.supplier_id)
                .bind(&key.material_type)
                .bind(&key.article)
                .bind(key.thickness_mm)
                .bind(&body.name)
                .bind(price)
                .bind(currency)
                .bind(pid)
                .execute(&mut *tx)
                .await?;
            } else if let Some(pid) = find_unlinked_material_price_id(&mut tx, &key).await? {
                sqlx::query(
                    r#"UPDATE material_prices
                       SET kb_material_id = $1, name = $2, unit = 'sheet',
                           price = $3, currency = $4
                       WHERE id = $5"#,
                )
                .bind(id)
                .bind(&body.name)
                .bind(price)
                .bind(currency)
                .bind(pid)
                .execute(&mut *tx)
                .await?;
            } else {
                sqlx::query(
                    r#"INSERT INTO material_prices (supplier_id, kb_material_id, article, name,
                                                    type, thickness_mm, price, currency, unit, note)
                       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'sheet', $9)"#,
                )
                .bind(&key.supplier_id)
                .bind(id)
                .bind(&key.article)
                .bind(&body.name)
                .bind(&key.material_type)
                .bind(key.thickness_mm)
                .bind(price)
                .bind(currency)
                .bind("Каталог материалов (админка)")
                .execute(&mut *tx)
                .await?;
            }
        }
        None => {
            // Цена снята: отвязываем строку прайс-листа; сам оффер остаётся
            // в прайс-листе (цена — его свойство, а не каталога).
            sqlx::query(
                "UPDATE material_prices SET kb_material_id = NULL WHERE kb_material_id = $1",
            )
            .bind(id)
            .execute(&mut *tx)
            .await?;
        }
    }

    tx.commit().await?;
    Ok(Json(fetch_material(state.db.pool(), id).await?))
}

pub async fn delete_material(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    Path(id): Path<String>,
) -> AppResult<axum::http::StatusCode> {
    // Ссылка material_prices.kb_material_id обнулится по ON DELETE SET NULL.
    let result = sqlx::query("DELETE FROM kb_materials WHERE id = $1")
        .bind(&id)
        .execute(state.db.pool())
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(axum::http::StatusCode::NO_CONTENT)
}

// === Техника: upsert/delete для админа ===

#[derive(Debug, Deserialize)]
pub struct UpsertAppliance {
    pub category: String,
    pub brand: String,
    pub model: String,
    pub name: String,
    pub width_mm: i32,
    pub height_mm: i32,
    pub depth_mm: i32,
    pub finish: String,
    pub energy_class: Option<String>,
    pub power_w: Option<i32>,
    #[serde(default)]
    pub features: Vec<String>,
    #[serde(default)]
    pub elevation_mm: i32,
    #[serde(default)]
    pub offers: serde_json::Value,
    #[serde(default)]
    pub sort_order: i32,
}

impl UpsertAppliance {
    fn validate(&self) -> AppResult<()> {
        check_enum("category", &self.category, APPLIANCE_CATEGORIES)?;
        check_enum("finish", &self.finish, APPLIANCE_FINISHES)?;
        for (field, value) in [
            ("width_mm", self.width_mm),
            ("height_mm", self.height_mm),
            ("depth_mm", self.depth_mm),
        ] {
            if value <= 0 {
                return Err(AppError::BadRequest(format!(
                    "Поле «{field}» должно быть больше нуля"
                )));
            }
        }
        if !self.offers.is_array() {
            return Err(AppError::BadRequest(
                "Поле «offers» должно быть массивом предложений".into(),
            ));
        }
        Ok(())
    }

    fn parsed_offers(&self) -> AppResult<Vec<KbApplianceOffer>> {
        let offers: Vec<KbApplianceOffer> =
            serde_json::from_value(self.offers.clone()).map_err(|e| {
                AppError::BadRequest(format!("Некорректные предложения магазинов: {e}"))
            })?;
        if offers
            .iter()
            .any(|offer| offer.price.is_some_and(|price| price < 0.0))
        {
            return Err(AppError::BadRequest(
                "Цена предложения не может быть отрицательной".into(),
            ));
        }
        Ok(offers)
    }
}

pub async fn upsert_appliance(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    Path(id): Path<String>,
    Json(body): Json<UpsertAppliance>,
) -> AppResult<Json<KbAppliance>> {
    body.validate()?;
    let offers = body.parsed_offers()?;
    let id = id.trim();
    if id.is_empty() || id.len() > 128 {
        return Err(AppError::BadRequest("Некорректный идентификатор".into()));
    }

    let mut tx = state.db.pool().begin().await?;
    sqlx::query(
        r#"INSERT INTO kb_appliances (id, category, brand, model, name, width_mm, height_mm, depth_mm,
                                      finish, energy_class, power_w, features, elevation_mm, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (id) DO UPDATE SET
               category = EXCLUDED.category, brand = EXCLUDED.brand, model = EXCLUDED.model,
               name = EXCLUDED.name, width_mm = EXCLUDED.width_mm, height_mm = EXCLUDED.height_mm,
               depth_mm = EXCLUDED.depth_mm, finish = EXCLUDED.finish,
               energy_class = EXCLUDED.energy_class, power_w = EXCLUDED.power_w,
               features = EXCLUDED.features, elevation_mm = EXCLUDED.elevation_mm,
               sort_order = EXCLUDED.sort_order"#,
    )
    .bind(id)
    .bind(&body.category)
    .bind(&body.brand)
    .bind(&body.model)
    .bind(&body.name)
    .bind(body.width_mm)
    .bind(body.height_mm)
    .bind(body.depth_mm)
    .bind(&body.finish)
    .bind(&body.energy_class)
    .bind(body.power_w)
    .bind(&body.features)
    .bind(body.elevation_mm)
    .bind(body.sort_order)
    .execute(&mut *tx)
    .await?;

    sqlx::query("DELETE FROM kb_appliance_offers WHERE appliance_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for (index, offer) in offers.iter().enumerate() {
        sqlx::query(
            r#"INSERT INTO kb_appliance_offers (appliance_id, store_id, store_name, url,
                                                price, currency, sort_order)
               VALUES ($1, $2, $3, $4, $5, $6, $7)"#,
        )
        .bind(id)
        .bind(&offer.store_id)
        .bind(&offer.store_name)
        .bind(&offer.url)
        .bind(offer.price)
        .bind(offer.currency)
        .bind(index as i32)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;
    Ok(Json(fetch_appliance(state.db.pool(), id).await?))
}

pub async fn delete_appliance(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    Path(id): Path<String>,
) -> AppResult<axum::http::StatusCode> {
    let result = sqlx::query("DELETE FROM kb_appliances WHERE id = $1")
        .bind(&id)
        .execute(state.db.pool())
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(axum::http::StatusCode::NO_CONTENT)
}

// === Фурнитура: upsert/delete для админа ===

#[derive(Debug, Deserialize)]
pub struct UpsertHardware {
    pub name: String,
    pub category: String,
    pub brand: String,
    #[serde(default)]
    pub article: String,
    #[serde(default)]
    pub specs: serde_json::Value,
    pub price: Option<f64>,
    pub currency: Option<String>,
    #[serde(default)]
    pub compatible_with: Vec<String>,
    #[serde(default)]
    pub sort_order: i32,
}

impl UpsertHardware {
    /// Бренд — расширяемый slug (blum, hettich, salice, …), а не закрытый список:
    /// новые производители добавляются через админку без миграции.
    fn normalized_brand(&self) -> AppResult<String> {
        let brand = self.brand.trim().to_lowercase();
        let valid = !brand.is_empty()
            && brand.len() <= 64
            && brand
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_');
        if !valid {
            return Err(AppError::BadRequest(
                "Поле «brand»: укажите непустой slug из латинских букв, цифр, дефиса или подчёркивания".into(),
            ));
        }
        Ok(brand)
    }

    /// Проверить поля и вернуть нормализованные бренд и валюту,
    /// чтобы хендлер не повторял нормализацию.
    fn validate(&self) -> AppResult<(String, Option<Currency>)> {
        check_enum("category", &self.category, HARDWARE_CATEGORIES)?;
        let brand = self.normalized_brand()?;
        let currency = parse_currency(self.currency.as_deref())?;
        // Нулевая цена означала бы «бесплатно» в смете; неизвестная цена — NULL.
        if self
            .price
            .is_some_and(|price| !price.is_finite() || price <= 0.0)
        {
            return Err(AppError::BadRequest(
                "Поле «price» должно быть положительным (или пустым, если цена неизвестна)".into(),
            ));
        }
        if !self.specs.is_object() {
            return Err(AppError::BadRequest(
                "Поле «specs» должно быть объектом характеристик".into(),
            ));
        }
        Ok((brand, currency))
    }
}

pub async fn upsert_hardware(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    Path(id): Path<String>,
    Json(body): Json<UpsertHardware>,
) -> AppResult<Json<KbHardware>> {
    let (brand, currency) = body.validate()?;
    let id = id.trim();
    if id.is_empty() || id.len() > 128 {
        return Err(AppError::BadRequest("Некорректный идентификатор".into()));
    }
    let row: KbHardware = sqlx::query_as(
        r#"INSERT INTO kb_hardware (id, name, category, brand, article, specs, price, currency,
                                    compatible_with, sort_order)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (id) DO UPDATE SET
                name = EXCLUDED.name, category = EXCLUDED.category, brand = EXCLUDED.brand,
                article = EXCLUDED.article, specs = EXCLUDED.specs, price = EXCLUDED.price,
                currency = EXCLUDED.currency, compatible_with = EXCLUDED.compatible_with,
                sort_order = EXCLUDED.sort_order
            RETURNING *"#,
    )
    .bind(id)
    .bind(&body.name)
    .bind(&body.category)
    .bind(&brand)
    .bind(&body.article)
    .bind(&body.specs)
    .bind(body.price)
    .bind(currency)
    .bind(&body.compatible_with)
    .bind(body.sort_order)
    .fetch_one(state.db.pool())
    .await?;
    Ok(Json(row))
}

pub async fn delete_hardware(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    Path(id): Path<String>,
) -> AppResult<axum::http::StatusCode> {
    let result = sqlx::query("DELETE FROM kb_hardware WHERE id = $1")
        .bind(&id)
        .execute(state.db.pool())
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(axum::http::StatusCode::NO_CONTENT)
}

// === Пресеты модулей: upsert/delete для админа ===

#[derive(Debug, Deserialize)]
pub struct UpsertPreset {
    pub label: String,
    pub icon: String,
    pub width_mm: i32,
    pub height_mm: i32,
    pub depth_mm: i32,
    #[serde(default)]
    pub elevation_mm: i32,
    #[serde(default)]
    pub parameters: serde_json::Value,
    #[serde(default)]
    pub sort_order: i32,
}

impl UpsertPreset {
    fn validate(&self) -> AppResult<()> {
        for (field, value) in [
            ("width_mm", self.width_mm),
            ("height_mm", self.height_mm),
            ("depth_mm", self.depth_mm),
        ] {
            if value <= 0 {
                return Err(AppError::BadRequest(format!(
                    "Поле «{field}» должно быть больше нуля"
                )));
            }
        }
        if !self.parameters.is_object() {
            return Err(AppError::BadRequest(
                "Поле «parameters» должно быть объектом параметров".into(),
            ));
        }
        Ok(())
    }
}

pub async fn upsert_preset(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    Path(r#type): Path<String>,
    Json(body): Json<UpsertPreset>,
) -> AppResult<Json<KbModulePreset>> {
    body.validate()?;
    let r#type = r#type.trim();
    if r#type.is_empty() || r#type.len() > 64 {
        return Err(AppError::BadRequest("Некорректный тип модуля".into()));
    }
    let row: KbModulePreset = sqlx::query_as(
        r#"INSERT INTO kb_module_presets (type, label, icon, width_mm, height_mm, depth_mm,
                                          elevation_mm, parameters, sort_order)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (type) DO UPDATE SET
                label = EXCLUDED.label, icon = EXCLUDED.icon, width_mm = EXCLUDED.width_mm,
                height_mm = EXCLUDED.height_mm, depth_mm = EXCLUDED.depth_mm,
                elevation_mm = EXCLUDED.elevation_mm, parameters = EXCLUDED.parameters,
                sort_order = EXCLUDED.sort_order
            RETURNING *"#,
    )
    .bind(r#type)
    .bind(&body.label)
    .bind(&body.icon)
    .bind(body.width_mm)
    .bind(body.height_mm)
    .bind(body.depth_mm)
    .bind(body.elevation_mm)
    .bind(&body.parameters)
    .bind(body.sort_order)
    .fetch_one(state.db.pool())
    .await?;
    Ok(Json(row))
}

pub async fn delete_preset(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    Path(r#type): Path<String>,
) -> AppResult<axum::http::StatusCode> {
    let result = sqlx::query("DELETE FROM kb_module_presets WHERE type = $1")
        .bind(&r#type)
        .execute(state.db.pool())
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(axum::http::StatusCode::NO_CONTENT)
}
