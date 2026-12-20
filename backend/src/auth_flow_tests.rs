//! DB-backed end-to-end tests of the auth HTTP API.
//!
//! They run against `TEST_DATABASE_URL` (or `DATABASE_URL`) and are skipped
//! when neither is set. Every test uses unique emails and cleans up after
//! itself, so tests can run in parallel against a shared database.

use std::sync::Arc;
use std::time::Duration;

use axum::{
    body::Body,
    http::{header, Method, Request, StatusCode},
    Router,
};
use serde_json::{json, Value};
use tower::ServiceExt;
use uuid::Uuid;

use crate::{config::Config, db::Db, email::Mailer, oauth, rate_limit::RateLimiter, AppState};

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
            admin_emails: vec!["admin@example.com".to_string()],
        },
        mailer: Mailer::Console,
        http: reqwest::Client::new(),
        code_rate: RateLimiter::new(100, Duration::from_secs(60)),
        verify_rate: RateLimiter::new(100, Duration::from_secs(60)),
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

    async fn post(&self, path: &str, body: Value) -> (StatusCode, Value) {
        self.request(Method::POST, path, Some(body), None).await
    }

    async fn get(&self, path: &str, token: Option<&str>) -> (StatusCode, Value) {
        self.request(Method::GET, path, None, token).await
    }

    async fn cleanup(&self, email: &str) {
        let pool = self.state.db.pool();
        let _ = sqlx::query("DELETE FROM auth_codes WHERE email = $1")
            .bind(email)
            .execute(pool)
            .await;
        let _ = sqlx::query("DELETE FROM users WHERE lower(email) = $1")
            .bind(email)
            .execute(pool)
            .await;
    }
}

fn unique_email(tag: &str) -> String {
    format!("test-{tag}-{}@example.com", Uuid::new_v4())
}

async fn register(app: &TestApp, email: &str, password: &str) -> Value {
    let (status, body) = app
        .post(
            "/api/auth/register",
            json!({ "email": email, "password": password }),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "register failed: {body}");
    body
}

fn wrong_code_for(code: &str) -> &'static str {
    if code == "000000" {
        "000001"
    } else {
        "000000"
    }
}

#[tokio::test]
async fn register_verify_login_flow() {
    let Some(app) = test_app().await else {
        return;
    };
    let email = unique_email("verify");
    let reg = register(&app, &email, "oldpassword1").await;
    assert_eq!(reg["verification_required"], true);
    assert_eq!(reg["email_sent"], true);
    let code = reg["dev_code"].as_str().unwrap().to_string();
    assert_eq!(code.len(), 6);

    // Login is blocked until the email is confirmed.
    let (status, body) = app
        .post(
            "/api/auth/login",
            json!({ "email": email, "password": "oldpassword1" }),
        )
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["error"], "Email not verified");

    // A wrong code does not verify the account.
    let (status, _) = app
        .post(
            "/api/auth/verify-email",
            json!({ "email": email, "code": wrong_code_for(&code) }),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, body) = app
        .post(
            "/api/auth/verify-email",
            json!({ "email": email, "code": code }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "verify failed: {body}");
    assert_eq!(body["user"]["email"], email);
    let token = body["token"].as_str().unwrap().to_string();

    // The code is single-use.
    let (status, _) = app
        .post(
            "/api/auth/verify-email",
            json!({ "email": email, "code": code }),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, me) = app.get("/api/auth/me", Some(&token)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me["email"], email);

    let (status, _) = app
        .post(
            "/api/auth/login",
            json!({ "email": email, "password": "oldpassword1" }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    app.cleanup(&email).await;
}

#[tokio::test]
async fn resend_replaces_previous_code() {
    let Some(app) = test_app().await else {
        return;
    };
    let email = unique_email("resend");
    let first = register(&app, &email, "oldpassword1").await["dev_code"]
        .as_str()
        .unwrap()
        .to_string();

    let (status, body) = app
        .post("/api/auth/resend-code", json!({ "email": email }))
        .await;
    assert_eq!(status, StatusCode::OK, "resend failed: {body}");
    let second = body["dev_code"].as_str().unwrap().to_string();
    assert_ne!(first, second);

    let (status, _) = app
        .post(
            "/api/auth/verify-email",
            json!({ "email": email, "code": first }),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _) = app
        .post(
            "/api/auth/verify-email",
            json!({ "email": email, "code": second }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    app.cleanup(&email).await;
}

#[tokio::test]
async fn wrong_attempts_burn_the_code() {
    let Some(app) = test_app().await else {
        return;
    };
    let email = unique_email("burn");
    let code = register(&app, &email, "oldpassword1").await["dev_code"]
        .as_str()
        .unwrap()
        .to_string();
    let wrong = wrong_code_for(&code);

    for _ in 0..crate::codes::MAX_CODE_ATTEMPTS {
        let (status, _) = app
            .post(
                "/api/auth/verify-email",
                json!({ "email": email, "code": wrong }),
            )
            .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
    // Even the correct code no longer works after too many wrong guesses.
    let (status, _) = app
        .post(
            "/api/auth/verify-email",
            json!({ "email": email, "code": code }),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Requesting a new code restores the flow.
    let (status, body) = app
        .post("/api/auth/resend-code", json!({ "email": email }))
        .await;
    assert_eq!(status, StatusCode::OK);
    let fresh = body["dev_code"].as_str().unwrap().to_string();
    let (status, _) = app
        .post(
            "/api/auth/verify-email",
            json!({ "email": email, "code": fresh }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    app.cleanup(&email).await;
}

#[tokio::test]
async fn password_reset_flow() {
    let Some(app) = test_app().await else {
        return;
    };
    let email = unique_email("reset");
    let code = register(&app, &email, "oldpassword1").await["dev_code"]
        .as_str()
        .unwrap()
        .to_string();
    let (status, _) = app
        .post(
            "/api/auth/verify-email",
            json!({ "email": email, "code": code }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);

    // Unknown email gets the same response but no code is created.
    let (status, body) = app
        .post(
            "/api/auth/forgot-password",
            json!({ "email": unique_email("unknown") }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["sent"], true);
    assert!(body.get("dev_code").is_none());

    let (status, body) = app
        .post("/api/auth/forgot-password", json!({ "email": email }))
        .await;
    assert_eq!(status, StatusCode::OK, "forgot failed: {body}");
    let reset_code = body["dev_code"].as_str().unwrap().to_string();

    let (status, _) = app
        .post(
            "/api/auth/reset-password",
            json!({
                "email": email,
                "code": wrong_code_for(&reset_code),
                "password": "newpassword2"
            }),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, body) = app
        .post(
            "/api/auth/reset-password",
            json!({ "email": email, "code": reset_code, "password": "newpassword2" }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "reset failed: {body}");
    assert!(body["token"].as_str().is_some());

    let (status, _) = app
        .post(
            "/api/auth/login",
            json!({ "email": email, "password": "oldpassword1" }),
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _) = app
        .post(
            "/api/auth/login",
            json!({ "email": email, "password": "newpassword2" }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);

    // The reset code is single-use.
    let (status, _) = app
        .post(
            "/api/auth/reset-password",
            json!({ "email": email, "code": reset_code, "password": "anotherpass3" }),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    app.cleanup(&email).await;
}

#[tokio::test]
async fn oauth_linking_and_single_use_state() {
    let Some(app) = test_app().await else {
        return;
    };
    let pool = app.state.db.pool();
    let email = unique_email("oauth");
    register(&app, &email, "oldpassword1").await;

    // An existing password account is linked to the Google identity and trusted.
    let linked = oauth::upsert_oauth_user(pool, oauth::PROVIDER_GOOGLE, "google-sub-1", &email)
        .await
        .unwrap();
    assert_eq!(linked.email, email);
    let verified: bool = sqlx::query_scalar("SELECT email_verified FROM users WHERE id = $1")
        .bind(linked.id)
        .fetch_one(pool)
        .await
        .unwrap();
    assert!(verified);

    // Repeated sign-in returns the same account.
    let again = oauth::upsert_oauth_user(pool, oauth::PROVIDER_GOOGLE, "google-sub-1", &email)
        .await
        .unwrap();
    assert_eq!(again.id, linked.id);

    // A new Google user gets a verified passwordless account.
    let fresh_email = unique_email("oauth-new");
    let created =
        oauth::upsert_oauth_user(pool, oauth::PROVIDER_GOOGLE, "google-sub-2", &fresh_email)
            .await
            .unwrap();
    let (password_hash, email_verified): (Option<String>, bool) =
        sqlx::query_as("SELECT password_hash, email_verified FROM users WHERE id = $1")
            .bind(created.id)
            .fetch_one(pool)
            .await
            .unwrap();
    assert!(password_hash.is_none());
    assert!(email_verified);

    // OAuth state values are single-use.
    let state = oauth::create_state(pool, oauth::PROVIDER_GOOGLE)
        .await
        .unwrap();
    assert!(oauth::consume_state(pool, oauth::PROVIDER_GOOGLE, &state)
        .await
        .unwrap());
    assert!(!oauth::consume_state(pool, oauth::PROVIDER_GOOGLE, &state)
        .await
        .unwrap());

    app.cleanup(&email).await;
    app.cleanup(&fresh_email).await;
}
