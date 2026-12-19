//! Фаза 7: импорт техники по ссылке.
//!
//! Браузер не может напрямую прочитать страницу товара магазина (CORS),
//! поэтому бэкенд выступает прокси-загрузчиком: `POST /api/import/appliance`
//! с `{ url }` скачивает HTML и возвращает `{ url, html }`, а разбор
//! schema.org JSON-LD / meta-тегов и адаптеры магазинов живут на фронтенде
//! (`apps/web/src/engine/appliances/import.ts`).
//!
//! Безопасность: сервер ходит в сеть по ссылке пользователя, поэтому
//! разрешены только http/https без логина/пароля и только хосты магазинов
//! из белого списка (защита от SSRF во внутреннюю сеть).

use crate::{
    error::{AppError, AppResult},
    AppState,
};
use axum::extract::State;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::Duration;

/// Хосты магазинов, страницы товаров которых разрешено загружать.
pub const ALLOWED_IMPORT_HOSTS: &[&str] = &[
    "5element.by",
    "www.5element.by",
    "21vek.by",
    "www.21vek.by",
];

/// Предел размера HTML страницы товара (защита памяти).
const MAX_HTML_BYTES: usize = 4 * 1024 * 1024;
const FETCH_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_REDIRECTS: usize = 5;
const USER_AGENT: &str = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 \
    (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

#[derive(Debug, Deserialize)]
pub struct ImportPageRequest {
    pub url: String,
}

#[derive(Debug, Serialize)]
pub struct ImportPageResponse {
    /// Итоговый URL после редиректов (по нему фронтенд выбирает адаптер).
    pub url: String,
    pub html: String,
}

/// Проверить ссылку до сетевого запроса: http/https, без credentials,
/// хост только из белого списка магазинов.
pub fn validate_import_url(raw: &str) -> Result<reqwest::Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Пустая ссылка".into());
    }
    let url = reqwest::Url::parse(trimmed).map_err(|_| "Некорректная ссылка".to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Поддерживаются только http/https ссылки".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Ссылка не должна содержать логин или пароль".into());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "В ссылке нет хоста".to_string())?
        .to_ascii_lowercase();
    if !ALLOWED_IMPORT_HOSTS.contains(&host.as_str()) {
        return Err("Импорт доступен только для ссылок на товары 5element.by и 21vek.by".into());
    }
    Ok(url)
}

pub async fn import_appliance(
    State(_state): State<Arc<AppState>>,
    Json(body): Json<ImportPageRequest>,
) -> AppResult<Json<ImportPageResponse>> {
    let url = validate_import_url(&body.url).map_err(AppError::BadRequest)?;
    let page = fetch_page(url).await.map_err(AppError::BadGateway)?;
    Ok(Json(page))
}

async fn fetch_page(url: reqwest::Url) -> Result<ImportPageResponse, String> {
    let client = reqwest::Client::builder()
        .timeout(FETCH_TIMEOUT)
        .redirect(reqwest::redirect::Policy::limited(MAX_REDIRECTS))
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| format!("Не удалось создать HTTP-клиент: {e}"))?;

    let mut res = client
        .get(url)
        .header(reqwest::header::ACCEPT, "text/html,application/xhtml+xml")
        .header(reqwest::header::ACCEPT_LANGUAGE, "ru,be;q=0.8,en;q=0.5")
        .send()
        .await
        .map_err(|e| format!("Не удалось загрузить страницу магазина: {e}"))?;

    if !res.status().is_success() {
        return Err(format!(
            "Магазин ответил статусом {}",
            res.status().as_u16()
        ));
    }
    // После редиректов хост тоже должен остаться в белом списке.
    let final_url = res.url().to_string();
    validate_import_url(&final_url)?;
    if let Some(len) = res.content_length() {
        if len as usize > MAX_HTML_BYTES {
            return Err("Страница товара слишком большая".into());
        }
    }

    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|e| format!("Не удалось прочитать ответ магазина: {e}"))?
    {
        if bytes.len() + chunk.len() > MAX_HTML_BYTES {
            return Err("Страница товара слишком большая".into());
        }
        bytes.extend_from_slice(&chunk);
    }

    Ok(ImportPageResponse {
        url: final_url,
        html: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_store_product_links() {
        for raw in [
            "https://5element.by/products/483961-holodilnik-atlant-hm-4624-101",
            "http://www.5element.by/products/1",
            "https://21vek.by/refrigerators/atlant_282280.html",
            "https://www.21vek.by/refrigerators/atlant_282280.html",
            "  https://5element.by/products/483961-holodilnik  ",
        ] {
            let url = validate_import_url(raw).unwrap_or_else(|e| panic!("{raw}: {e}"));
            assert!(url.host_str().is_some());
        }
    }

    #[test]
    fn trims_whitespace_in_links() {
        let url = validate_import_url("  https://21vek.by/a.html \n").unwrap();
        assert_eq!(url.as_str(), "https://21vek.by/a.html");
    }

    #[test]
    fn rejects_empty_and_malformed_links() {
        for raw in ["", "   ", "not a url", "https://", "://5element.by"] {
            assert!(validate_import_url(raw).is_err(), "{raw:?} must fail");
        }
    }

    #[test]
    fn rejects_non_http_schemes_and_credentials() {
        for raw in [
            "ftp://5element.by/products/1",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "https://user:pass@5element.by/products/1",
        ] {
            assert!(validate_import_url(raw).is_err(), "{raw:?} must fail");
        }
    }

    #[test]
    fn rejects_foreign_and_internal_hosts() {
        for raw in [
            "https://example.com/product",
            "https://5element.by.evil.com/products/1",
            "https://sub.5element.by/products/1",
            "http://127.0.0.1:3000/api/prices",
            "http://localhost/",
            "http://[::1]/",
            "http://169.254.169.254/latest/meta-data/",
        ] {
            assert!(validate_import_url(raw).is_err(), "{raw:?} must fail");
        }
    }
}
