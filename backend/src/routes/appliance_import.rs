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
pub const ALLOWED_IMPORT_HOSTS: &[&str] =
    &["5element.by", "www.5element.by", "21vek.by", "www.21vek.by"];

/// Предел размера HTML страницы товара (защита памяти).
const MAX_HTML_BYTES: usize = 4 * 1024 * 1024;
const FETCH_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_REDIRECTS: usize = 5;
/// Количество попыток при временных ошибках (429/5xx/сеть): антибот
/// магазинов иногда отвечает 429/503 при первом заходе без куки.
const MAX_ATTEMPTS: usize = 3;
/// Базовая пауза перед повтором; растёт вдвое с каждой следующей попыткой.
const RETRY_BASE_DELAY: Duration = Duration::from_millis(300);
/// Потолок ожидания по заголовку Retry-After (защита от зависания запроса).
const RETRY_AFTER_CAP: Duration = Duration::from_secs(3);
const USER_AGENT: &str = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 \
    (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/// Временная ошибка попытки: запрос можно повторить.
struct RetryableError {
    message: String,
    retry_after: Option<Duration>,
}

enum FetchAttemptError {
    Retryable(RetryableError),
    Fatal(String),
}

impl FetchAttemptError {
    fn retryable(message: impl Into<String>) -> Self {
        Self::Retryable(RetryableError {
            message: message.into(),
            retry_after: None,
        })
    }
}

impl RetryableError {
    fn new(message: impl Into<String>, retry_after: Option<Duration>) -> Self {
        Self {
            message: message.into(),
            retry_after,
        }
    }
}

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
        // Магазины (21vek.by) выставляют антибот-куки и проверяют их на
        // редиректах и повторных запросах — храним cookie между попытками.
        .cookie_store(true)
        .build()
        .map_err(|e| format!("Не удалось создать HTTP-клиент: {e}"))?;

    let mut attempt = 1;
    loop {
        match fetch_page_once(&client, &url).await {
            Ok(page) => return Ok(page),
            Err(FetchAttemptError::Fatal(message)) => return Err(message),
            Err(FetchAttemptError::Retryable(err)) if attempt >= MAX_ATTEMPTS => {
                return Err(err.message);
            }
            Err(FetchAttemptError::Retryable(err)) => {
                let delay = retry_delay(attempt, err.retry_after);
                tracing::warn!(
                    attempt,
                    delay_ms = delay.as_millis() as u64,
                    error = %err.message,
                    "Повторная загрузка страницы магазина"
                );
                tokio::time::sleep(delay).await;
                attempt += 1;
            }
        }
    }
}

async fn fetch_page_once(
    client: &reqwest::Client,
    url: &reqwest::Url,
) -> Result<ImportPageResponse, FetchAttemptError> {
    let mut res = client
        .get(url.clone())
        .header(reqwest::header::ACCEPT, "text/html,application/xhtml+xml")
        .header(reqwest::header::ACCEPT_LANGUAGE, "ru,be;q=0.8,en;q=0.5")
        .send()
        .await
        .map_err(|e| {
            FetchAttemptError::retryable(format!("Не удалось загрузить страницу магазина: {e}"))
        })?;

    let status = res.status();
    if !status.is_success() {
        let message = format!("Магазин ответил статусом {}", status.as_u16());
        if should_retry_status(status) {
            return Err(FetchAttemptError::Retryable(RetryableError::new(
                message,
                parse_retry_after(res.headers()),
            )));
        }
        return Err(FetchAttemptError::Fatal(message));
    }
    // После редиректов хост тоже должен остаться в белом списке.
    let final_url = res.url().to_string();
    validate_import_url(&final_url).map_err(FetchAttemptError::Fatal)?;
    if let Some(len) = res.content_length() {
        if len as usize > MAX_HTML_BYTES {
            return Err(FetchAttemptError::Fatal(
                "Страница товара слишком большая".into(),
            ));
        }
    }

    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| {
        FetchAttemptError::retryable(format!("Не удалось прочитать ответ магазина: {e}"))
    })? {
        if bytes.len() + chunk.len() > MAX_HTML_BYTES {
            return Err(FetchAttemptError::Fatal(
                "Страница товара слишком большая".into(),
            ));
        }
        bytes.extend_from_slice(&chunk);
    }

    Ok(ImportPageResponse {
        url: final_url,
        html: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

/// Временные статусы, при которых магазин/антибот просит повторить запрос.
fn should_retry_status(status: reqwest::StatusCode) -> bool {
    status == reqwest::StatusCode::TOO_MANY_REQUESTS || status.is_server_error()
}

/// Задержка перед повтором: Retry-After (в секундах, с потолком) или
/// экспоненциальный бэкофф от RETRY_BASE_DELAY.
fn retry_delay(attempt: usize, retry_after: Option<Duration>) -> Duration {
    if let Some(after) = retry_after {
        return after.min(RETRY_AFTER_CAP);
    }
    let exp = attempt.saturating_sub(1).min(4) as u32;
    RETRY_BASE_DELAY * (1u32 << exp)
}

/// Retry-After в формате числа секунд (HTTP-date намеренно не парсим —
/// для магазинов достаточно секундной формы, остальное — через бэкофф).
fn parse_retry_after(headers: &reqwest::header::HeaderMap) -> Option<Duration> {
    headers
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok())
        .map(Duration::from_secs)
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

    #[test]
    fn retries_only_transient_statuses() {
        assert!(should_retry_status(reqwest::StatusCode::TOO_MANY_REQUESTS));
        assert!(should_retry_status(
            reqwest::StatusCode::INTERNAL_SERVER_ERROR
        ));
        assert!(should_retry_status(reqwest::StatusCode::BAD_GATEWAY));
        assert!(should_retry_status(
            reqwest::StatusCode::SERVICE_UNAVAILABLE
        ));
        assert!(!should_retry_status(reqwest::StatusCode::FORBIDDEN));
        assert!(!should_retry_status(reqwest::StatusCode::NOT_FOUND));
        assert!(!should_retry_status(reqwest::StatusCode::OK));
    }

    #[test]
    fn backs_off_exponentially_without_retry_after() {
        assert_eq!(retry_delay(1, None), Duration::from_millis(300));
        assert_eq!(retry_delay(2, None), Duration::from_millis(600));
        assert_eq!(retry_delay(3, None), Duration::from_millis(1200));
        assert_eq!(retry_delay(10, None), Duration::from_millis(4800));
    }

    #[test]
    fn honours_retry_after_with_a_cap() {
        assert_eq!(
            retry_delay(1, Some(Duration::from_secs(2))),
            Duration::from_secs(2)
        );
        assert_eq!(
            retry_delay(1, Some(Duration::from_secs(60))),
            RETRY_AFTER_CAP
        );
    }

    #[test]
    fn parses_numeric_retry_after_header() {
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert(reqwest::header::RETRY_AFTER, "5".parse().unwrap());
        assert_eq!(parse_retry_after(&headers), Some(Duration::from_secs(5)));

        headers.insert(reqwest::header::RETRY_AFTER, "oops".parse().unwrap());
        assert_eq!(parse_retry_after(&headers), None);
        assert_eq!(parse_retry_after(&reqwest::header::HeaderMap::new()), None);
    }
}
