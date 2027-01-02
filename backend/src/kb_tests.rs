//! DB-backed end-to-end tests of the knowledge-base HTTP API.
//!
//! They run against `TEST_DATABASE_URL` (or `DATABASE_URL`) and are skipped
//! when neither is set. Every test uses unique ids and cleans up after
//! itself, so tests can run in parallel against a shared database.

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

    async fn get(&self, path: &str, token: Option<&str>) -> (StatusCode, Value) {
        self.request(Method::GET, path, None, token).await
    }

    async fn put(&self, path: &str, body: Value, token: Option<&str>) -> (StatusCode, Value) {
        self.request(Method::PUT, path, Some(body), token).await
    }

    async fn delete(&self, path: &str, token: Option<&str>) -> (StatusCode, Value) {
        self.request(Method::DELETE, path, None, token).await
    }

    /// Grants admin rights directly via `users.is_admin` (the extractor reads it per request).
    async fn grant_admin(&self, email: &str) {
        sqlx::query("UPDATE users SET is_admin = TRUE WHERE email = $1")
            .bind(email)
            .execute(self.state.db.pool())
            .await
            .unwrap();
    }

    /// Registers a verified user and returns its JWT.
    async fn register_user(&self, email: String) -> String {
        let (status, body) = self
            .request(
                Method::POST,
                "/api/auth/register",
                Some(json!({ "email": email.clone(), "password": "oldpassword1" })),
                None,
            )
            .await;
        if status != StatusCode::CREATED {
            panic!("register failed: {body}");
        }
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
}

fn unique_email(tag: &str) -> String {
    format!("kb-{tag}-{}@example.com", uuid::Uuid::new_v4())
}

fn sample_material() -> Value {
    json!({
        "section": "ldsp",
        "type": "ldsp",
        "name": "Тестовый материал",
        "thickness_mm": 16.0,
        "color": "#ffffff",
        "price_per_sheet": 42.5,
        "currency": "BYN",
        "sheet_width_mm": 2800,
        "sheet_height_mm": 2070,
        "vendor": "Lamarty",
        "supplier_id": "lamarty",
        "decor_code": "T-100"
    })
}

#[tokio::test]
async fn public_catalogs_are_readable() {
    let Some(app) = test_app().await else { return };
    for path in [
        "/api/kb/materials",
        "/api/kb/appliances",
        "/api/kb/hardware",
        "/api/kb/presets",
    ] {
        let (status, body) = app.get(path, None).await;
        assert_eq!(status, StatusCode::OK, "{path} failed: {body}");
        assert!(body.is_array(), "{path} must return an array");
        assert!(!body.as_array().unwrap().is_empty(), "{path} seeded empty");
    }
}

#[tokio::test]
async fn seeded_hinges_cover_multiple_brands() {
    let Some(app) = test_app().await else { return };
    let (status, body) = app.get("/api/kb/hardware", None).await;
    assert_eq!(status, StatusCode::OK);
    let hinges: Vec<&serde_json::Value> = body
        .as_array()
        .unwrap()
        .iter()
        .filter(|h| h["category"] == "hinge")
        .collect();
    for brand in ["blum", "hettich", "gtv", "boyard", "salice"] {
        assert!(
            hinges.iter().any(|h| h["brand"] == brand),
            "no seeded {brand} hinge"
        );
    }
}

#[tokio::test]
async fn kb_write_requires_admin() {
    let Some(app) = test_app().await else { return };
    // Anonymous write is rejected.
    let (status, _) = app
        .put("/api/kb/materials/test-x", sample_material(), None)
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // A regular verified user gets 403.
    let email = unique_email("plain");
    let token = app.register_user(email.clone()).await;
    let (status, body) = app
        .put("/api/kb/materials/test-x", sample_material(), Some(&token))
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "non-admin write: {body}");
}

#[tokio::test]
async fn admin_can_upsert_and_delete_material() {
    let Some(app) = test_app().await else { return };
    let email = unique_email("admin");
    let token = app.register_user(email.clone()).await;
    app.grant_admin(&email).await;
    let id = format!("kb-test-mat-{}", uuid::Uuid::new_v4());

    let (status, body) = app
        .put(
            &format!("/api/kb/materials/{id}"),
            sample_material(),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "upsert failed: {body}");
    assert_eq!(body["id"], id);

    // Upsert overwrites the same row.
    let mut updated = sample_material();
    updated["name"] = json!("Обновлённый материал");
    let (status, body) = app
        .put(&format!("/api/kb/materials/{id}"), updated, Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "re-upsert failed: {body}");
    assert_eq!(body["name"], "Обновлённый материал");

    let (status, _) = app
        .delete(&format!("/api/kb/materials/{id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    // Deleting twice is 404.
    let (status, _) = app
        .delete(&format!("/api/kb/materials/{id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Осиротевшая после удаления строка прайс-листа теста (SET NULL).
    sqlx::query(
        "DELETE FROM material_prices
         WHERE supplier_id = 'lamarty' AND type = 'ldsp' AND article = 'T-100'
           AND abs(thickness_mm - 16.0) < 0.01 AND kb_material_id IS NULL",
    )
    .execute(app.state.db.pool())
    .await
    .unwrap();
}

#[tokio::test]
async fn kb_validates_enum_fields() {
    let Some(app) = test_app().await else { return };
    let email = unique_email("enum");
    let token = app.register_user(email.clone()).await;
    app.grant_admin(&email).await;

    let mut bad = sample_material();
    bad["section"] = json!("nonsense");
    let (status, body) = app
        .put("/api/kb/materials/test-enum", bad, Some(&token))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "bad section: {body}");

    // Appliances reject non-positive dimensions.
    let mut appliance = json!({
        "category": "fridge", "brand": "ATLANT", "model": "X1", "name": "Тест",
        "width_mm": 0, "height_mm": 850, "depth_mm": 600, "finish": "white"
    });
    let (status, _) = app
        .put(
            "/api/kb/appliances/test-enum-ap",
            appliance.clone(),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    appliance["width_mm"] = json!(600);
    appliance["offers"] = json!([{"storeId": "5element"}]);
    let (status, body) = app
        .put("/api/kb/appliances/test-enum-ap", appliance, Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "appliance upsert: {body}");
    // Clean up the row left behind by the successful upsert.
    app.delete("/api/kb/appliances/test-enum-ap", Some(&token))
        .await;

    // Hardware: бренд — расширяемый slug, пустой/некорректный отклоняется,
    // а новый производитель (salice) сохраняется без миграции.
    let bad_brand = json!({
        "name": "Петля", "category": "hinge", "brand": "  ", "specs": {}
    });
    let (status, _) = app
        .put("/api/kb/hardware/test-enum-hw", bad_brand, Some(&token))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let new_brand = json!({
        "name": "Петля Salice", "category": "hinge", "brand": "Salice", "specs": {}
    });
    let (status, body) = app
        .put("/api/kb/hardware/test-enum-hw", new_brand, Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "new hardware brand: {body}");
    assert_eq!(body["brand"], "salice");
    app.delete("/api/kb/hardware/test-enum-hw", Some(&token))
        .await;

    // Presets reject non-object parameters.
    let preset = json!({
        "label": "Тест", "icon": "📦",
        "width_mm": 800, "height_mm": 2400, "depth_mm": 600,
        "parameters": []
    });
    let (status, _) = app
        .put("/api/kb/presets/test-enum-preset", preset, Some(&token))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn kb_hardware_rejects_non_positive_price() {
    let Some(app) = test_app().await else { return };
    let email = unique_email("hwprice");
    let token = app.register_user(email.clone()).await;
    app.grant_admin(&email).await;

    let mut body = json!({
        "name": "Петля тест", "category": "hinge", "brand": "testbrand",
        "specs": {}, "price": 0
    });
    let (status, resp) = app
        .put("/api/kb/hardware/test-price-hw", body.clone(), Some(&token))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "zero price: {resp}");

    body["price"] = json!(-1.5);
    let (status, resp) = app
        .put("/api/kb/hardware/test-price-hw", body.clone(), Some(&token))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "negative price: {resp}");

    // Положительная цена и отсутствие цены (NULL — «уточнить у поставщика») допустимы.
    body["price"] = json!(12.5);
    let (status, resp) = app
        .put("/api/kb/hardware/test-price-hw", body.clone(), Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "positive price: {resp}");
    assert_eq!(resp["price"], json!(12.5));

    body["price"] = Value::Null;
    let (status, resp) = app
        .put("/api/kb/hardware/test-price-hw", body, Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "null price: {resp}");
    assert!(resp["price"].is_null());
    app.delete("/api/kb/hardware/test-price-hw", Some(&token))
        .await;
}

#[tokio::test]
async fn seeded_countertops_have_suppliers_and_price_variants() {
    let Some(app) = test_app().await else { return };

    let (status, materials) = app.get("/api/kb/materials", None).await;
    assert_eq!(status, StatusCode::OK, "materials: {materials}");
    let countertops: Vec<&Value> = materials
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["section"] == "countertop")
        .collect();
    assert!(countertops.len() >= 3, "countertop seed missing");
    for material in &countertops {
        assert!(
            material["supplier_id"]
                .as_str()
                .is_some_and(|s| !s.is_empty()),
            "countertop supplier_id missing: {material}"
        );
        assert!(
            material["decor_code"]
                .as_str()
                .is_some_and(|s| !s.is_empty()),
            "countertop decor_code missing: {material}"
        );
    }

    let (status, book) = app.get("/api/prices", None).await;
    assert_eq!(status, StatusCode::OK, "prices: {book}");
    let suppliers: Vec<&str> = book["suppliers"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|s| s["id"].as_str())
        .collect();
    for id in ["caesarstone", "technistone", "laplamell", "kerama-marazzi"] {
        assert!(suppliers.contains(&id), "countertop supplier {id} missing");
    }
    let prices = book["material_prices"].as_array().unwrap();
    for article in ["TOP-PF-WHITE-38", "TOP-QZ-GREY-20", "TOP-CER-12"] {
        let rows: Vec<&Value> = prices
            .iter()
            .filter(|p| p["article"].as_str() == Some(article))
            .collect();
        assert!(
            rows.len() >= 2,
            "countertop {article} must have several supplier offers"
        );
    }
}

#[tokio::test]
async fn material_price_lives_in_price_book_and_projects_to_catalog() {
    let Some(app) = test_app().await else { return };
    let email = unique_email("matprice");
    let token = app.register_user(email.clone()).await;
    app.grant_admin(&email).await;
    let id = format!("kb-test-price-{}", uuid::Uuid::new_v4());
    let article = format!("TP-{}", uuid::Uuid::new_v4().simple());
    let mut material = sample_material();
    material["decor_code"] = json!(article);

    // Upsert создаёт строку прайс-листа со ссылкой kb_material_id.
    let (status, body) = app
        .put(
            &format!("/api/kb/materials/{id}"),
            material.clone(),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "upsert failed: {body}");
    assert_eq!(body["price_per_sheet"], json!(42.5));
    assert_eq!(body["currency"], json!("BYN"));

    let (price_id, linked): (i64, Option<String>) = sqlx::query_as(
        "SELECT id, kb_material_id FROM material_prices
         WHERE supplier_id = 'lamarty' AND type = 'ldsp' AND article = $1
           AND abs(thickness_mm - 16.0) < 0.01 AND unit = 'sheet'",
    )
    .bind(&article)
    .fetch_one(app.state.db.pool())
    .await
    .unwrap();
    assert_eq!(linked.as_deref(), Some(id.as_str()));

    // Обновление цены меняет ту же строку прайс-листа, не плодя дублей.
    material["price_per_sheet"] = json!(55.0);
    material["currency"] = json!("EUR");
    let (status, body) = app
        .put(
            &format!("/api/kb/materials/{id}"),
            material.clone(),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "price update failed: {body}");
    assert_eq!(body["price_per_sheet"], json!(55.0));
    assert_eq!(body["currency"], json!("EUR"));
    let rows: Vec<(i64, f64, String)> = sqlx::query_as(
        "SELECT id, price, currency::text FROM material_prices
         WHERE supplier_id = 'lamarty' AND type = 'ldsp' AND article = $1",
    )
    .bind(&article)
    .fetch_all(app.state.db.pool())
    .await
    .unwrap();
    assert_eq!(rows, vec![(price_id, 55.0, "EUR".to_string())]);

    // Публичный каталог тоже отдаёт цену из прайс-листа.
    let (status, list) = app.get("/api/kb/materials", None).await;
    assert_eq!(status, StatusCode::OK);
    let row = list
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["id"] == id.as_str())
        .unwrap();
    assert_eq!(row["price_per_sheet"], json!(55.0));
    assert_eq!(row["currency"], json!("EUR"));

    // Снятие цены отвязывает строку прайс-листа, но не удаляет её.
    material["price_per_sheet"] = Value::Null;
    material["currency"] = Value::Null;
    let (status, body) = app
        .put(
            &format!("/api/kb/materials/{id}"),
            material.clone(),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "price clear failed: {body}");
    assert!(body["price_per_sheet"].is_null());
    assert!(body["currency"].is_null());
    let linked: Option<String> =
        sqlx::query_scalar("SELECT kb_material_id FROM material_prices WHERE id = $1")
            .bind(price_id)
            .fetch_one(app.state.db.pool())
            .await
            .unwrap();
    assert!(linked.is_none());

    // Удаление материала не трогает строку прайс-листа (SET NULL).
    let (status, _) = app
        .delete(&format!("/api/kb/materials/{id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    sqlx::query("DELETE FROM material_prices WHERE id = $1")
        .bind(price_id)
        .execute(app.state.db.pool())
        .await
        .unwrap();
}

#[tokio::test]
async fn material_price_requires_known_supplier() {
    let Some(app) = test_app().await else { return };
    let email = unique_email("badsupplier");
    let token = app.register_user(email.clone()).await;
    app.grant_admin(&email).await;
    let mut material = sample_material();
    material["supplier_id"] = json!("no-such-supplier");
    let (status, body) = app
        .put(
            "/api/kb/materials/kb-test-badsupplier",
            material,
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "unknown supplier: {body}");
}

#[tokio::test]
async fn appliance_offers_are_normalized_and_cascade_on_delete() {
    let Some(app) = test_app().await else { return };
    let email = unique_email("offers");
    let token = app.register_user(email.clone()).await;
    app.grant_admin(&email).await;
    let id = format!("kb-test-ap-{}", uuid::Uuid::new_v4());

    let mut appliance = json!({
        "category": "fridge", "brand": "ATLANT", "model": "X2", "name": "Тест",
        "width_mm": 600, "height_mm": 1700, "depth_mm": 600, "finish": "white",
        "offers": [
            {"storeId": "5element", "storeName": "5element.by", "url": "https://5element.by/a",
             "price": 1399, "currency": "BYN"},
            {"storeId": "21vek", "storeName": "21vek.by", "url": "https://21vek.by/b",
             "price": 1299, "currency": "BYN"}
        ]
    });
    let (status, body) = app
        .put(
            &format!("/api/kb/appliances/{id}"),
            appliance.clone(),
            Some(&token),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "appliance upsert failed: {body}");
    let offers = body["offers"].as_array().unwrap();
    assert_eq!(offers.len(), 2);
    assert_eq!(offers[0]["storeId"], json!("5element"));
    assert_eq!(offers[1]["price"], json!(1299.0));

    let count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM kb_appliance_offers WHERE appliance_id = $1")
            .bind(&id)
            .fetch_one(app.state.db.pool())
            .await
            .unwrap();
    assert_eq!(count, 2);

    // Замена предложений перезаписывает строки таблицы.
    appliance["offers"] = json!([
        {"storeId": "21vek", "storeName": "21vek.by", "url": "", "price": 1250, "currency": "BYN"}
    ]);
    let (status, body) = app
        .put(&format!("/api/kb/appliances/{id}"), appliance, Some(&token))
        .await;
    assert_eq!(status, StatusCode::OK, "offers update failed: {body}");
    assert_eq!(body["offers"].as_array().unwrap().len(), 1);
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM kb_appliance_offers WHERE appliance_id = $1 AND price = 1250",
    )
    .bind(&id)
    .fetch_one(app.state.db.pool())
    .await
    .unwrap();
    assert_eq!(count, 1);

    // Неизвестная валюта предложения — 400, строка не создаётся.
    let bad = json!({
        "category": "fridge", "brand": "ATLANT", "model": "X2", "name": "Тест",
        "width_mm": 600, "height_mm": 1700, "depth_mm": 600, "finish": "white",
        "offers": [{"storeId": "21vek", "price": 1, "currency": "XXX"}]
    });
    let (status, body) = app
        .put(&format!("/api/kb/appliances/{id}"), bad, Some(&token))
        .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "bad offer currency: {body}"
    );

    // Удаление техники каскадно удаляет её предложения.
    let (status, _) = app
        .delete(&format!("/api/kb/appliances/{id}"), Some(&token))
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let count: i64 =
        sqlx::query_scalar("SELECT count(*) FROM kb_appliance_offers WHERE appliance_id = $1")
            .bind(&id)
            .fetch_one(app.state.db.pool())
            .await
            .unwrap();
    assert_eq!(count, 0);
}
