use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::fmt;
use uuid::Uuid;

/// Валюты прайс-листа и каталогов (PostgreSQL ENUM `currency_code`).
/// Варианты намеренно верхним регистром — это коды валют ISO 4217.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[sqlx(type_name = "currency_code")]
#[allow(non_camel_case_types, clippy::upper_case_acronyms)]
pub enum Currency {
    BYN,
    RUB,
    USD,
    EUR,
}

impl Currency {
    pub fn as_str(self) -> &'static str {
        match self {
            Currency::BYN => "BYN",
            Currency::RUB => "RUB",
            Currency::USD => "USD",
            Currency::EUR => "EUR",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "BYN" => Some(Currency::BYN),
            "RUB" => Some(Currency::RUB),
            "USD" => Some(Currency::USD),
            "EUR" => Some(Currency::EUR),
            _ => None,
        }
    }
}

impl fmt::Display for Currency {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Project {
    pub id: Uuid,
    pub name: String,
    pub data: serde_json::Value,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct CreateProject {
    pub name: String,
    pub data: serde_json::Value,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProject {
    pub name: Option<String>,
    pub data: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
pub struct NestRequest {
    pub parts: Vec<Part>,
    pub sheet_width: u32,
    pub sheet_height: u32,
    pub kerf: u32,
    pub algorithm: String,
    pub allow_rotation: bool,
}

#[derive(Debug, Deserialize)]
pub struct Part {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub quantity: u32,
}

#[derive(Debug, Serialize)]
pub struct NestResponse {
    pub sheets: u32,
    pub utilization: f64,
    pub algorithm: String,
}

// === Фаза 1: каталог цен (поставщики материалов/фурнитуры, ставки услуг) ===

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct Supplier {
    pub id: String,
    pub name: String,
    /// material | hardware | service
    pub kind: String,
    pub currency: Currency,
    pub contact: Option<String>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct MaterialPrice {
    pub id: i64,
    pub supplier_id: String,
    /// Декор/артикул, напр. EGGER W980
    pub article: Option<String>,
    pub name: String,
    /// ldsp | mdf | acrylic | glass | edge | countertop
    #[serde(rename = "type")]
    #[sqlx(rename = "type")]
    pub material_type: String,
    pub thickness_mm: f64,
    pub price: f64,
    pub currency: Currency,
    /// sheet | m2
    pub unit: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct HardwarePrice {
    pub id: i64,
    pub supplier_id: String,
    pub article: Option<String>,
    pub name: String,
    /// hinge | drawer_slide | lift_system | ...
    pub category: String,
    pub price: f64,
    pub currency: Currency,
    /// piece | pair | set
    pub unit: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct ServiceRate {
    pub id: i64,
    pub supplier_id: String,
    /// cutting | edge_banding | boring
    pub service: String,
    /// m2 | m | hole
    pub unit: String,
    pub price: f64,
    pub currency: Currency,
    pub note: Option<String>,
}

/// Полный прайс-бук: GET /api/prices
#[derive(Debug, Clone, Default, Serialize)]
pub struct PriceBook {
    pub suppliers: Vec<Supplier>,
    pub material_prices: Vec<MaterialPrice>,
    pub hardware_prices: Vec<HardwarePrice>,
    pub service_rates: Vec<ServiceRate>,
}

// === База знаний: каталоги материалов, техники, фурнитуры и пресетов ===

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct KbMaterial {
    pub id: String,
    /// ldsp | mdf | facade | edge | countertop
    pub section: String,
    pub name: String,
    /// ldsp | mdf | acrylic | glass | edge | countertop
    #[serde(rename = "type")]
    #[sqlx(rename = "type")]
    pub material_type: String,
    pub thickness_mm: f64,
    pub color: Option<String>,
    /// Цена проецируется из `material_prices` (ссылка kb_material_id), не хранится в kb_materials.
    pub price_per_sheet: Option<f64>,
    pub currency: Option<Currency>,
    pub sheet_width_mm: Option<i32>,
    pub sheet_height_mm: Option<i32>,
    pub vendor: Option<String>,
    pub supplier_id: Option<String>,
    pub decor_code: Option<String>,
    pub sort_order: i32,
}

/// Предложение магазина для модели техники (таблица `kb_appliance_offers`).
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct KbApplianceOffer {
    #[serde(default)]
    pub store_id: String,
    #[serde(default)]
    pub store_name: String,
    #[serde(default)]
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub price: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub currency: Option<Currency>,
}

#[derive(Debug, Clone, Serialize)]
pub struct KbAppliance {
    pub id: String,
    /// fridge | microwave | hob | oven | sink
    pub category: String,
    pub brand: String,
    pub model: String,
    pub name: String,
    pub width_mm: i32,
    pub height_mm: i32,
    pub depth_mm: i32,
    /// white | steel | black
    pub finish: String,
    pub energy_class: Option<String>,
    pub power_w: Option<i32>,
    pub features: Vec<String>,
    pub elevation_mm: i32,
    pub offers: Vec<KbApplianceOffer>,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct KbHardware {
    pub id: String,
    pub name: String,
    /// hinge | drawer_slide | lift_system | sliding_door | leg | connector | handle
    pub category: String,
    /// Расширяемый slug производителя (blum, hettich, gtv, boyard, salice, …).
    pub brand: String,
    pub article: String,
    pub specs: serde_json::Value,
    pub price: Option<f64>,
    pub currency: Option<Currency>,
    pub compatible_with: Vec<String>,
    pub sort_order: i32,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct KbModulePreset {
    pub r#type: String,
    pub label: String,
    pub icon: String,
    pub width_mm: i32,
    pub height_mm: i32,
    pub depth_mm: i32,
    pub elevation_mm: i32,
    pub parameters: serde_json::Value,
    pub sort_order: i32,
}

// === Запрос/ответ сметы (POST /api/quote) ===

#[derive(Debug, Deserialize)]
pub struct QuoteRequest {
    #[serde(default)]
    pub materials: Vec<QuoteMaterialLine>,
    #[serde(default)]
    pub hardware: Vec<QuoteHardwareLine>,
    #[serde(default)]
    pub services: QuoteServiceLines,
    /// Курсы пересчёта в BYN: { "USD": 3.05, "EUR": 3.35, "BYN": 1.0 }.
    /// Отсутствующие валюты считаются по курсу 1.0.
    #[serde(default)]
    pub rates: std::collections::HashMap<String, f64>,
}

#[derive(Debug, Deserialize)]
pub struct QuoteMaterialLine {
    /// Декор/артикул для точного сопоставления с прайсом
    pub article: Option<String>,
    pub name: String,
    #[serde(default)]
    pub thickness_mm: Option<f64>,
    /// Количество листов
    pub sheets: f64,
}

#[derive(Debug, Deserialize)]
pub struct QuoteHardwareLine {
    /// Категория фурнитуры: hinge, drawer_slide, ...
    pub category: String,
    /// Артикул выбранной модели: если задан, цены подбираются только по нему.
    #[serde(default)]
    pub article: Option<String>,
    pub quantity: f64,
}

#[derive(Debug, Deserialize, Default)]
pub struct QuoteServiceLines {
    /// Площадь распил, м²
    #[serde(default)]
    pub cutting_m2: f64,
    /// Длина кромки, п.м
    #[serde(default)]
    pub edge_banding_m: f64,
    /// Количество присадочных отверстий
    #[serde(default)]
    pub boring_holes: f64,
}

/// Один вариант цены от поставщика (пересчитан в BYN)
#[derive(Debug, Clone, Serialize)]
pub struct PriceVariant {
    pub supplier_id: String,
    pub supplier_name: String,
    /// Цена в исходной валюте поставщика
    pub price: f64,
    pub currency: String,
    /// Цена, пересчитанная в BYN
    pub price_byn: f64,
    /// Итого за количество (price_byn * qty)
    pub total: f64,
    pub is_best: bool,
    pub note: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct MaterialQuoteLine {
    pub name: String,
    pub article: Option<String>,
    pub sheets: f64,
    pub variants: Vec<PriceVariant>,
    /// Лучшая сумма по строке (0, если цен не найдено)
    pub best_total: f64,
}

#[derive(Debug, Serialize)]
pub struct HardwareQuoteLine {
    pub category: String,
    pub quantity: f64,
    pub variants: Vec<PriceVariant>,
    pub best_total: f64,
}

#[derive(Debug, Serialize)]
pub struct ServiceQuoteLine {
    /// cutting | edge_banding | boring
    pub service: String,
    pub quantity: f64,
    pub unit: String,
    pub variants: Vec<PriceVariant>,
    pub best_total: f64,
}

#[derive(Debug, Serialize)]
pub struct QuoteResponse {
    /// Валюта всех сумм в ответе
    pub currency: String,
    pub materials: Vec<MaterialQuoteLine>,
    pub hardware: Vec<HardwareQuoteLine>,
    pub services: Vec<ServiceQuoteLine>,
    /// Сумма лучших вариантов по всем позициям
    pub best_total: f64,
}

// === Сообщество: публикация, ссылки и лайки ===

#[derive(Debug, Serialize)]
pub struct ShareResponse {
    pub share_token: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ProjectVisibility {
    pub share_token: Option<String>,
    pub is_public: bool,
    pub description: String,
}

#[derive(Debug, Deserialize)]
pub struct PublishRequest {
    pub published: bool,
    pub description: Option<String>,
}

/// Проект по прямой ссылке-приглашению (read-only, без авторизации).
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct SharedProject {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub data: serde_json::Value,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Публичная карточка проекта в галерее сообщества.
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct CommunityProject {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub data: serde_json::Value,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub like_count: i64,
    pub liked_by_me: bool,
}

#[derive(Debug, Serialize)]
pub struct LikeResponse {
    pub liked: bool,
    pub like_count: i64,
}
