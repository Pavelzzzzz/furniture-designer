//! База знаний: публичное чтение каталогов и CRUD для администратора.
//!
//! GET открыт всем авторизованным сценариям фронтенда (каталоги нужны в
//! редакторе), запись — только роли admin (`users.is_admin` или ADMIN_EMAILS).
//! Enum-поля валидируются на уровне запроса, чтобы получать 400, а не 500 от
//! CHECK-ограничений БД.

use std::sync::Arc;

use axum::{extract::State, Json};
use serde::Deserialize;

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
const HARDWARE_BRANDS: &[&str] = &["blum", "hettich", "gtv", "boyard", "generic"];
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

fn check_currency(currency: Option<&str>) -> AppResult<()> {
    match currency {
        Some(c) => check_enum("currency", c, CURRENCIES),
        None => Ok(()),
    }
}

// === Чтение (публичные каталоги) ===

pub async fn list_materials(
    State(state): State<Arc<AppState>>,
) -> AppResult<Json<Vec<KbMaterial>>> {
    let rows: Vec<KbMaterial> =
        sqlx::query_as("SELECT * FROM kb_materials ORDER BY section, sort_order, name")
            .fetch_all(state.db.pool())
            .await?;
    Ok(Json(rows))
}

pub async fn list_appliances(
    State(state): State<Arc<AppState>>,
) -> AppResult<Json<Vec<KbAppliance>>> {
    let rows: Vec<KbAppliance> =
        sqlx::query_as("SELECT * FROM kb_appliances ORDER BY category, sort_order, name")
            .fetch_all(state.db.pool())
            .await?;
    Ok(Json(rows))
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
        check_currency(self.currency.as_deref())?;
        if self.thickness_mm <= 0.0 {
            return Err(AppError::BadRequest(
                "Поле «thickness_mm» должно быть больше нуля".into(),
            ));
        }
        Ok(())
    }
}

pub async fn upsert_material(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(body): Json<UpsertMaterial>,
) -> AppResult<Json<KbMaterial>> {
    body.validate()?;
    let id = id.trim();
    if id.is_empty() || id.len() > 128 {
        return Err(AppError::BadRequest("Некорректный идентификатор".into()));
    }
    let row: KbMaterial = sqlx::query_as(
        r#"INSERT INTO kb_materials (id, section, name, type, thickness_mm, color, price_per_sheet,
                                     currency, sheet_width_mm, sheet_height_mm, vendor, supplier_id,
                                     decor_code, sort_order)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            ON CONFLICT (id) DO UPDATE SET
                section = EXCLUDED.section, name = EXCLUDED.name, type = EXCLUDED.type,
                thickness_mm = EXCLUDED.thickness_mm, color = EXCLUDED.color,
                price_per_sheet = EXCLUDED.price_per_sheet, currency = EXCLUDED.currency,
                sheet_width_mm = EXCLUDED.sheet_width_mm, sheet_height_mm = EXCLUDED.sheet_height_mm,
                vendor = EXCLUDED.vendor, supplier_id = EXCLUDED.supplier_id,
                decor_code = EXCLUDED.decor_code, sort_order = EXCLUDED.sort_order
            RETURNING *"#,
    )
    .bind(id)
    .bind(&body.section)
    .bind(&body.name)
    .bind(&body.material_type)
    .bind(body.thickness_mm)
    .bind(&body.color)
    .bind(body.price_per_sheet)
    .bind(&body.currency)
    .bind(body.sheet_width_mm)
    .bind(body.sheet_height_mm)
    .bind(&body.vendor)
    .bind(&body.supplier_id)
    .bind(&body.decor_code)
    .bind(body.sort_order)
    .fetch_one(state.db.pool())
    .await?;
    Ok(Json(row))
}

pub async fn delete_material(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> AppResult<axum::http::StatusCode> {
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
}

pub async fn upsert_appliance(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(body): Json<UpsertAppliance>,
) -> AppResult<Json<KbAppliance>> {
    body.validate()?;
    let id = id.trim();
    if id.is_empty() || id.len() > 128 {
        return Err(AppError::BadRequest("Некорректный идентификатор".into()));
    }
    let row: KbAppliance = sqlx::query_as(
        r#"INSERT INTO kb_appliances (id, category, brand, model, name, width_mm, height_mm, depth_mm,
                                      finish, energy_class, power_w, features, elevation_mm, offers, sort_order)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            ON CONFLICT (id) DO UPDATE SET
                category = EXCLUDED.category, brand = EXCLUDED.brand, model = EXCLUDED.model,
                name = EXCLUDED.name, width_mm = EXCLUDED.width_mm, height_mm = EXCLUDED.height_mm,
                depth_mm = EXCLUDED.depth_mm, finish = EXCLUDED.finish,
                energy_class = EXCLUDED.energy_class, power_w = EXCLUDED.power_w,
                features = EXCLUDED.features, elevation_mm = EXCLUDED.elevation_mm,
                offers = EXCLUDED.offers, sort_order = EXCLUDED.sort_order
            RETURNING *"#,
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
    .bind(&body.offers)
    .bind(body.sort_order)
    .fetch_one(state.db.pool())
    .await?;
    Ok(Json(row))
}

pub async fn delete_appliance(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    axum::extract::Path(id): axum::extract::Path<String>,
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
    fn validate(&self) -> AppResult<()> {
        check_enum("category", &self.category, HARDWARE_CATEGORIES)?;
        check_enum("brand", &self.brand, HARDWARE_BRANDS)?;
        check_currency(self.currency.as_deref())?;
        if !self.specs.is_object() {
            return Err(AppError::BadRequest(
                "Поле «specs» должно быть объектом характеристик".into(),
            ));
        }
        Ok(())
    }
}

pub async fn upsert_hardware(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(body): Json<UpsertHardware>,
) -> AppResult<Json<KbHardware>> {
    body.validate()?;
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
    .bind(&body.brand)
    .bind(&body.article)
    .bind(&body.specs)
    .bind(body.price)
    .bind(&body.currency)
    .bind(&body.compatible_with)
    .bind(body.sort_order)
    .fetch_one(state.db.pool())
    .await?;
    Ok(Json(row))
}

pub async fn delete_hardware(
    State(state): State<Arc<AppState>>,
    _admin: AdminUser,
    axum::extract::Path(id): axum::extract::Path<String>,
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
    axum::extract::Path(r#type): axum::extract::Path<String>,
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
    axum::extract::Path(r#type): axum::extract::Path<String>,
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
