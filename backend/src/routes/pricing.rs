//! Фаза 1: цены поставщиков и сметы.
//!
//! - `GET  /api/prices` — полный прайс-бук (поставщики + цены + ставки услуг).
//! - `POST /api/quote`  — расчёт сметы по прайс-буку с вариантами закупки.

use crate::{
    error::AppResult,
    models::*,
    pricing::calculate_quote,
    AppState,
};
use axum::extract::State;
use axum::Json;
use std::sync::Arc;

/// Загружает весь прайс-бук из БД.
pub async fn load_price_book(pool: &sqlx::PgPool) -> AppResult<PriceBook> {
    let suppliers = sqlx::query_as::<_, Supplier>(
        "SELECT id, name, kind, currency, contact, note FROM suppliers ORDER BY kind, name",
    )
    .fetch_all(pool)
    .await?;

    let material_prices = sqlx::query_as::<_, MaterialPrice>(
        "SELECT id, supplier_id, article, name, thickness_mm, price, currency, unit, note
         FROM material_prices ORDER BY supplier_id, name",
    )
    .fetch_all(pool)
    .await?;

    let hardware_prices = sqlx::query_as::<_, HardwarePrice>(
        "SELECT id, supplier_id, article, name, category, price, currency, unit, note
         FROM hardware_prices ORDER BY supplier_id, name",
    )
    .fetch_all(pool)
    .await?;

    let service_rates = sqlx::query_as::<_, ServiceRate>(
        "SELECT id, supplier_id, service, unit, price, currency, note
         FROM service_rates ORDER BY supplier_id, service",
    )
    .fetch_all(pool)
    .await?;

    Ok(PriceBook {
        suppliers,
        material_prices,
        hardware_prices,
        service_rates,
    })
}

/// GET /api/prices
pub async fn get_prices(State(state): State<Arc<AppState>>) -> AppResult<Json<PriceBook>> {
    let book = load_price_book(state.db.pool()).await?;
    Ok(Json(book))
}

/// POST /api/quote — сравнение вариантов закупки, суммы в BYN.
pub async fn quote(
    State(state): State<Arc<AppState>>,
    Json(body): Json<QuoteRequest>,
) -> AppResult<Json<QuoteResponse>> {
    let book = load_price_book(state.db.pool()).await?;
    let resp = calculate_quote(&body, &book);
    Ok(Json(resp))
}