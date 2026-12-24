//! DB-backed end-to-end tests of the community HTTP API (share links,
//! publishing, likes). Skipped when TEST_DATABASE_URL/DATABASE_URL is unset.

use std::sync::Arc;

use axum::{
    body::Body,
    http::{header, Method, Request, StatusCode},
    Router,
};
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::{config::Config, db::Db, email::Mailer, rate_limit::RateLimiter, AppState};

struct TestApp {
    router: Router,
    state: Arc<AppState>,
}

async fn test_app() -> Option<TestApp> {
    let url = std::env::var("TEST_DATABASE_URL")
        .or_else(|_| std::env::var("DATABASE_URL"))
        .ok()?;
    let db = Db::connect(&url)
        .await
        .expect("test database connect + migrations");
    let state = Arc::new(AppState {
        db,
        config: Config {
            database_url: url,
            bind_addr: "127.0.0.1:0".into(),
            jwt_secret: "test-jwt-secret-0123456789abcdef0123456789".into(),
            cors_origins: vec![],
            public_base_url: None,
            smtp: None,
            google_oauth: None,
            expose_auth_codes: true,
            admin_emails: vec![],
        },
        mailer: Mailer::Console,
        http: reqwest::Client::new(),
        code_rate: RateLimiter::new(100, std::time::Duration::from_secs(60)),
        verify_rate: RateLimiter::new(100, std::time::Duration::from_secs(60)),
    });
    let router = crate::build_router(state.clone());
    Some(TestApp { router, state })
}

impl TestApp {
    async fn request(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
        token: Option<&str>,
    ) -> (StatusCode, Value) {
        let mut builder = Request::builder().method(method).uri(path);
        if body.is_some() {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
        }
        if let Some(token) = token {
            builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        let request = builder
            .body(
                body.map(|b| Body::from(b.to_string()))
                    .unwrap_or_else(Body::empty),
            )
            .unwrap();
        let response = self.router.clone().oneshot(request).await.unwrap();
        let status = response.status();
        let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let json = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, json)
    }

    async fn register_user(&self, email: String) -> String {
        let (status, body) = self
            .request(
                Method::POST,
                "/api/auth/register",
                Some(json!({ "email": email.clone(), "password": "oldpassword1" })),
                None,
            )
            .await;
        assert_eq!(status, StatusCode::CREATED, "register failed: {body}");
        let code = body["dev_code"].as_str().unwrap().to_string();
        let (status, body) = self
            .request(
                Method::POST,
                "/api/auth/verify-email",
                Some(json!({ "email": email.clone(), "code": code })),
                None,
            )
            .await;
        assert_eq!(status, StatusCode::OK, "verify failed: {body}");
        body["token"].as_str().unwrap().to_string()
    }

    async fn cleanup_user(&self, email: &str) {
        sqlx::query("DELETE FROM users WHERE email = $1")
            .bind(email)
            .execute(self.state.db.pool())
            .await
            .unwrap();
    }
}

fn unique_email(tag: &str) -> String {
    format!("community-{tag}-{}@example.com", uuid::Uuid::new_v4())
}

#[tokio::test]
async fn share_links_publish_likes_and_permissions() {
    let Some(app) = test_app().await else {
        return;
    };
    let email_a = unique_email("owner");
    let email_b = unique_email("viewer");
    let token_a = app.register_user(email_a.clone()).await;
    let token_b = app.register_user(email_b.clone()).await;

    // Владелец создаёт проект.
    let (status, project) = app
        .request(
            Method::POST,
            "/api/projects",
            Some(json!({ "name": "Кухня сообщества", "data": { "modules": [] } })),
            Some(&token_a),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "create failed: {project}");
    let id = project["id"].as_str().unwrap().to_string();
    let share_url = format!("/api/projects/{id}/share");
    let publish_url = format!("/api/projects/{id}/publish");
    let visibility_url = format!("/api/projects/{id}/visibility");

    // Изначально проект приватный, ссылки нет.
    let (status, vis) = app
        .request(Method::GET, &visibility_url, None, Some(&token_a))
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(vis["is_public"], false);
    assert!(vis["share_token"].is_null());

    // Чужой не может управлять видимостью.
    let (status, _) = app
        .request(Method::POST, &share_url, None, Some(&token_b))
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Ссылка-приглашение создаётся один раз и переиспользуется.
    let (status, share1) = app
        .request(Method::POST, &share_url, None, Some(&token_a))
        .await;
    assert_eq!(status, StatusCode::OK, "share failed: {share1}");
    let share_token = share1["share_token"].as_str().unwrap().to_string();
    let (status, share2) = app
        .request(Method::POST, &share_url, None, Some(&token_a))
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(share2["share_token"], share_token);

    // Публичное чтение по ссылке без авторизации.
    let (status, shared) = app
        .request(
            Method::GET,
            &format!("/api/share/{share_token}"),
            None,
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "shared read failed: {shared}");
    assert_eq!(shared["name"], "Кухня сообщества");

    // Отзыв ссылки.
    let (status, _) = app
        .request(Method::DELETE, &share_url, None, Some(&token_a))
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = app
        .request(
            Method::GET,
            &format!("/api/share/{share_token}"),
            None,
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Слишком длинное описание отклоняется.
    let long_desc = "x".repeat(2001);
    let (status, _) = app
        .request(
            Method::POST,
            &publish_url,
            Some(json!({ "published": true, "description": long_desc })),
            Some(&token_a),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Публикация.
    let (status, published) = app
        .request(
            Method::POST,
            &publish_url,
            Some(json!({ "published": true, "description": "Проект кухни 5 м²" })),
            Some(&token_a),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "publish failed: {published}");
    assert_eq!(published["is_public"], true);
    assert_eq!(published["description"], "Проект кухни 5 м²");

    // Галерея и поиск.
    let (status, list) = app.request(Method::GET, "/api/community", None, None).await;
    assert_eq!(status, StatusCode::OK);
    let items = list.as_array().unwrap();
    let item = items
        .iter()
        .find(|p| p["id"] == id)
        .expect("published project in gallery");
    assert_eq!(item["like_count"], 0);
    assert_eq!(item["liked_by_me"], false);

    let (status, filtered) = app
        .request(
            Method::GET,
            "/api/community?q=%D0%BA%D1%83%D1%85%D0%BD%D0%B8",
            None,
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert!(filtered.as_array().unwrap().iter().any(|p| p["id"] == id));
    let (_, empty) = app
        .request(Method::GET, "/api/community?q=zzz-no-match", None, None)
        .await;
    assert!(!empty.as_array().unwrap().iter().any(|p| p["id"] == id));

    let (status, one) = app
        .request(Method::GET, &format!("/api/community/{id}"), None, None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(one["name"], "Кухня сообщества");

    // Лайк-переключатель (второй пользователь).
    let like_url = format!("/api/community/{id}/like");
    let (status, liked) = app
        .request(Method::POST, &like_url, None, Some(&token_b))
        .await;
    assert_eq!(status, StatusCode::OK, "like failed: {liked}");
    assert_eq!(liked["liked"], true);
    assert_eq!(liked["like_count"], 1);

    let (status, one_authed) = app
        .request(
            Method::GET,
            &format!("/api/community/{id}"),
            None,
            Some(&token_b),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(one_authed["liked_by_me"], true);
    assert_eq!(one_authed["like_count"], 1);

    // Повторный вызов снимает лайк.
    let (status, unliked) = app
        .request(Method::POST, &like_url, None, Some(&token_b))
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(unliked["liked"], false);
    assert_eq!(unliked["like_count"], 0);

    // Снятие с публикации скрывает из галереи и запрещает лайки.
    let (status, unpublished) = app
        .request(
            Method::POST,
            &publish_url,
            Some(json!({ "published": false })),
            Some(&token_a),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(unpublished["is_public"], false);
    assert_eq!(unpublished["description"], "Проект кухни 5 м²");

    let (status, _) = app
        .request(Method::GET, &format!("/api/community/{id}"), None, None)
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = app
        .request(Method::POST, &like_url, None, Some(&token_b))
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    app.cleanup_user(&email_a).await;
    app.cleanup_user(&email_b).await;
}

#[tokio::test]
async fn community_endpoints_require_auth_for_mutations() {
    let Some(app) = test_app().await else {
        return;
    };
    let fake_id = uuid::Uuid::new_v4();
    let (status, _) = app
        .request(
            Method::POST,
            &format!("/api/projects/{fake_id}/share"),
            None,
            None,
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _) = app
        .request(
            Method::POST,
            &format!("/api/community/{fake_id}/like"),
            None,
            None,
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    // Несуществующая ссылка — 404, не 500.
    let (status, _) = app
        .request(Method::GET, "/api/share/nonexistent-token", None, None)
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}
