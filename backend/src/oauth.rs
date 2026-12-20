use anyhow::{anyhow, Context, Result};
use chrono::{Duration, Utc};
use reqwest::Url;
use serde::Deserialize;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{config::GoogleOAuthConfig, routes::auth::UserDto};

pub const PROVIDER_GOOGLE: &str = "google";

const AUTHORIZE_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const USERINFO_URL: &str = "https://openidconnect.googleapis.com/v1/userinfo";
/// Lifetime of a pending OAuth state value.
const STATE_TTL_MINUTES: i64 = 10;

/// Builds the Google authorization-code redirect URL.
pub fn authorize_url(cfg: &GoogleOAuthConfig, state: &str) -> Result<String> {
    let mut url = Url::parse(AUTHORIZE_URL)?;
    url.query_pairs_mut()
        .append_pair("client_id", &cfg.client_id)
        .append_pair("redirect_uri", &cfg.redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", "openid email profile")
        .append_pair("state", state)
        .append_pair("prompt", "select_account");
    Ok(url.to_string())
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

/// Exchanges the authorization code for an access token.
pub async fn exchange_code(
    http: &reqwest::Client,
    cfg: &GoogleOAuthConfig,
    code: &str,
) -> Result<String> {
    let res = http
        .post(TOKEN_URL)
        .form(&[
            ("code", code),
            ("client_id", cfg.client_id.as_str()),
            ("client_secret", cfg.client_secret.as_str()),
            ("redirect_uri", cfg.redirect_uri.as_str()),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await
        .context("Google token endpoint request failed")?;
    let status = res.status();
    let body: TokenResponse = res
        .json()
        .await
        .context("invalid Google token endpoint response")?;
    if !status.is_success() {
        return Err(anyhow!(
            "Google token endpoint returned {status}: {} {}",
            body.error.unwrap_or_default(),
            body.error_description.unwrap_or_default()
        ));
    }
    body.access_token
        .ok_or_else(|| anyhow!("Google token response has no access_token"))
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct GoogleUser {
    pub sub: String,
    pub email: Option<String>,
    #[serde(default)]
    pub email_verified: bool,
}

/// Fetches the OpenID Connect profile of the signed-in Google account.
pub async fn fetch_userinfo(http: &reqwest::Client, access_token: &str) -> Result<GoogleUser> {
    let res = http
        .get(USERINFO_URL)
        .bearer_auth(access_token)
        .send()
        .await
        .context("Google userinfo request failed")?;
    if !res.status().is_success() {
        return Err(anyhow!("Google userinfo returned {}", res.status()));
    }
    res.json().await.context("invalid Google userinfo response")
}

/// Creates a single-use OAuth state value bound to `provider`.
pub async fn create_state(pool: &PgPool, provider: &str) -> sqlx::Result<String> {
    let state = Uuid::new_v4().to_string();
    let expires_at = Utc::now() + Duration::minutes(STATE_TTL_MINUTES);
    sqlx::query("DELETE FROM oauth_states WHERE expires_at < NOW()")
        .execute(pool)
        .await?;
    sqlx::query("INSERT INTO oauth_states (state, provider, expires_at) VALUES ($1, $2, $3)")
        .bind(&state)
        .bind(provider)
        .bind(expires_at)
        .execute(pool)
        .await?;
    Ok(state)
}

/// Atomically consumes a state value; `false` when missing, expired or for
/// another provider.
pub async fn consume_state(pool: &PgPool, provider: &str, state: &str) -> sqlx::Result<bool> {
    let deleted: Option<String> = sqlx::query_scalar(
        r#"DELETE FROM oauth_states
           WHERE state = $1 AND provider = $2 AND expires_at > NOW()
           RETURNING state"#,
    )
    .bind(state)
    .bind(provider)
    .fetch_optional(pool)
    .await?;
    Ok(deleted.is_some())
}

/// Finds or creates the local user for a verified external identity.
/// Google-verified emails are trusted, so an existing password account with the
/// same email is linked automatically; new accounts have no local password.
pub async fn upsert_oauth_user(
    pool: &PgPool,
    provider: &str,
    oauth_id: &str,
    email: &str,
) -> sqlx::Result<UserDto> {
    let existing: Option<UserDto> = sqlx::query_as(
        "SELECT id, email, created_at, is_admin FROM users WHERE oauth_provider = $1 AND oauth_id = $2",
    )
    .bind(provider)
    .bind(oauth_id)
    .fetch_optional(pool)
    .await?;
    if let Some(user) = existing {
        return Ok(user);
    }

    let linked: Option<UserDto> = sqlx::query_as(
        r#"UPDATE users SET oauth_provider = $1, oauth_id = $2, email_verified = TRUE
           WHERE lower(email) = $3 AND (oauth_provider IS NULL OR oauth_provider = $1)
           RETURNING id, email, created_at, is_admin"#,
    )
    .bind(provider)
    .bind(oauth_id)
    .bind(email)
    .fetch_optional(pool)
    .await?;
    if let Some(user) = linked {
        return Ok(user);
    }

    let created: Option<UserDto> = sqlx::query_as(
        r#"INSERT INTO users (email, password_hash, email_verified, oauth_provider, oauth_id)
           VALUES ($1, NULL, TRUE, $2, $3)
           ON CONFLICT (lower(email)) DO NOTHING
           RETURNING id, email, created_at, is_admin"#,
    )
    .bind(email)
    .bind(provider)
    .bind(oauth_id)
    .fetch_optional(pool)
    .await?;
    if let Some(user) = created {
        return Ok(user);
    }

    // Lost a race on the email unique index: link the account that won.
    sqlx::query_as(
        r#"UPDATE users SET oauth_provider = $1, oauth_id = $2, email_verified = TRUE
           WHERE lower(email) = $3
           RETURNING id, email, created_at, is_admin"#,
    )
    .bind(provider)
    .bind(oauth_id)
    .bind(email)
    .fetch_one(pool)
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg() -> GoogleOAuthConfig {
        GoogleOAuthConfig {
            client_id: "client-123".into(),
            client_secret: "secret".into(),
            redirect_uri: "https://fd.example.by/api/auth/oauth/google/callback".into(),
        }
    }

    #[test]
    fn authorize_url_contains_required_params() {
        let url = authorize_url(&cfg(), "state-xyz").unwrap();
        assert!(url.starts_with(AUTHORIZE_URL));
        let parsed = Url::parse(&url).unwrap();
        let params: std::collections::HashMap<_, _> = parsed.query_pairs().into_owned().collect();
        assert_eq!(params["client_id"], "client-123");
        assert_eq!(
            params["redirect_uri"],
            "https://fd.example.by/api/auth/oauth/google/callback"
        );
        assert_eq!(params["response_type"], "code");
        assert_eq!(params["state"], "state-xyz");
        assert!(params["scope"].contains("email"));
        assert!(params["scope"].contains("openid"));
    }

    #[test]
    fn userinfo_json_parses_verified_and_unverified() {
        let verified: GoogleUser =
            serde_json::from_str(r#"{"sub":"123","email":"user@gmail.com","email_verified":true}"#)
                .unwrap();
        assert_eq!(verified.sub, "123");
        assert_eq!(verified.email.as_deref(), Some("user@gmail.com"));
        assert!(verified.email_verified);

        let unverified: GoogleUser =
            serde_json::from_str(r#"{"sub":"9","email":"x@gmail.com"}"#).unwrap();
        assert!(!unverified.email_verified);
    }
}
