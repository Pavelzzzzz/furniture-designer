use axum::{
    http::{HeaderValue, Method},
    routing::{get, post},
    Router,
};
use std::sync::Arc;
use std::time::Duration;
use tower_http::cors::{AllowOrigin, Any, CorsLayer};
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

mod auth;
#[cfg(test)]
mod auth_flow_tests;
mod codes;
#[cfg(test)]
mod community_tests;
mod config;
mod db;
mod email;
mod error;
#[cfg(test)]
mod kb_tests;
mod models;
mod oauth;
mod pricing;
mod rate_limit;
mod routes;

use config::Config;
use db::Db;
use rate_limit::RateLimiter;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Load .env
    dotenvy::dotenv().ok();

    // Init tracing
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "furniture_backend=debug,tower_http=debug".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = Config::from_env()?;
    let bind_addr = config.bind_addr.clone();
    let db = Db::connect(&config.database_url).await?;

    let cors = build_cors(&config.cors_origins)?;
    let mailer = email::Mailer::from_config(&config)?;
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()?;
    let state = Arc::new(AppState {
        db,
        config,
        mailer,
        http,
        code_rate: RateLimiter::new(5, Duration::from_secs(15 * 60)),
        verify_rate: RateLimiter::new(10, Duration::from_secs(15 * 60)),
    });

    let app = build_router(state).layer(cors);

    let listener = tokio::net::TcpListener::bind(&bind_addr).await?;
    tracing::info!("Listening on {}", bind_addr);
    axum::serve(listener, app).await?;

    Ok(())
}

pub(crate) fn build_router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/api/health", get(health))
        .route("/api/auth/register", post(routes::auth::register))
        .route("/api/auth/verify-email", post(routes::auth::verify_email))
        .route("/api/auth/resend-code", post(routes::auth::resend_code))
        .route(
            "/api/auth/forgot-password",
            post(routes::auth::forgot_password),
        )
        .route(
            "/api/auth/reset-password",
            post(routes::auth::reset_password),
        )
        .route("/api/auth/login", post(routes::auth::login))
        .route("/api/auth/me", get(routes::auth::me))
        .route("/api/auth/providers", get(routes::auth::providers))
        .route(
            "/api/auth/oauth/google/start",
            get(routes::auth::oauth_google_start),
        )
        .route(
            "/api/auth/oauth/google/callback",
            get(routes::auth::oauth_google_callback),
        )
        .route(
            "/api/projects",
            get(routes::projects::list).post(routes::projects::create),
        )
        .route(
            "/api/projects/:id",
            get(routes::projects::get)
                .put(routes::projects::update)
                .delete(routes::projects::delete),
        )
        .route(
            "/api/projects/:id/share",
            post(routes::community::share).delete(routes::community::unshare),
        )
        .route(
            "/api/projects/:id/visibility",
            get(routes::community::visibility),
        )
        .route(
            "/api/projects/:id/publish",
            post(routes::community::publish),
        )
        .route("/api/share/:token", get(routes::community::get_shared))
        .route("/api/community", get(routes::community::list))
        .route("/api/community/:id", get(routes::community::get_one))
        .route(
            "/api/community/:id/like",
            post(routes::community::toggle_like),
        )
        .route("/api/nest", post(routes::nesting::nest))
        .route("/api/export/:format", post(routes::export::export))
        .route("/api/prices", get(routes::pricing::get_prices))
        .route("/api/quote", post(routes::pricing::quote))
        .route("/api/kb/materials", get(routes::kb::list_materials))
        .route("/api/kb/appliances", get(routes::kb::list_appliances))
        .route("/api/kb/hardware", get(routes::kb::list_hardware))
        .route("/api/kb/presets", get(routes::kb::list_presets))
        .route(
            "/api/kb/materials/:id",
            axum::routing::put(routes::kb::upsert_material).delete(routes::kb::delete_material),
        )
        .route(
            "/api/kb/appliances/:id",
            axum::routing::put(routes::kb::upsert_appliance).delete(routes::kb::delete_appliance),
        )
        .route(
            "/api/kb/hardware/:id",
            axum::routing::put(routes::kb::upsert_hardware).delete(routes::kb::delete_hardware),
        )
        .route(
            "/api/kb/presets/:type",
            axum::routing::put(routes::kb::upsert_preset).delete(routes::kb::delete_preset),
        )
        .route(
            "/api/import/appliance",
            post(routes::appliance_import::import_appliance),
        )
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

pub struct AppState {
    pub db: Db,
    pub config: Config,
    pub mailer: email::Mailer,
    pub http: reqwest::Client,
    /// Sliding-window limits for code requests and code verification attempts.
    pub code_rate: RateLimiter,
    pub verify_rate: RateLimiter,
}

/// Same-origin only unless CORS_ORIGINS explicitly lists allowed origins.
fn build_cors(origins: &[String]) -> anyhow::Result<CorsLayer> {
    if origins.is_empty() {
        return Ok(CorsLayer::new());
    }
    let origins = origins
        .iter()
        .map(|o| HeaderValue::from_str(o))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| anyhow::anyhow!("invalid origin in CORS_ORIGINS: {e}"))?;
    Ok(CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE])
        .allow_headers(Any))
}

async fn health() -> &'static str {
    "ok"
}
