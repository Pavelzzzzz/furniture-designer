use std::sync::Arc;

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::Redirect,
    Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    auth::{self, AuthUser},
    codes::{self, CodePurpose},
    error::{AppError, AppResult},
    oauth, AppState,
};

#[derive(Debug, Deserialize)]
pub struct AuthRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct EmailRequest {
    pub email: String,
}

#[derive(Debug, Deserialize)]
pub struct VerifyEmailRequest {
    pub email: String,
    pub code: String,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct UserDto {
    pub id: Uuid,
    pub email: String,
    pub created_at: DateTime<Utc>,
    /// Admin rights for the knowledge-base CRUD API and admin UI.
    pub is_admin: bool,
}

/// Returns a copy of `user` with the effective admin flag applied (persisted
/// flag OR membership in ADMIN_EMAILS), so responses never lag behind config.
fn with_effective_admin(state: &AppState, mut user: UserDto) -> UserDto {
    user.is_admin = auth::effective_is_admin(state, user.is_admin, &user.email);
    user
}

#[derive(Debug, Serialize)]
pub struct AuthResponse {
    pub token: String,
    pub user: UserDto,
}

/// Registration now only starts email verification: the client receives a
/// token after `POST /api/auth/verify-email` succeeds.
#[derive(Debug, Serialize)]
pub struct RegisterResponse {
    pub email: String,
    pub verification_required: bool,
    /// False when the mail relay failed; the client can request a new code.
    pub email_sent: bool,
    /// Only present when AUTH_DEV_EXPOSE_CODES is enabled (development/e2e).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dev_code: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CodeSentResponse {
    /// Always true: whether the email exists is never disclosed.
    pub sent: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dev_code: Option<String>,
}

fn normalize_email(email: &str) -> Result<String, AppError> {
    let email = email.trim().to_lowercase();
    let valid_chars = !email.is_empty()
        && email.len() <= 254
        && email.contains('@')
        && !email.starts_with('@')
        && !email.ends_with('@')
        && !email.contains(char::is_whitespace);
    if !valid_chars {
        return Err(AppError::BadRequest("Invalid email".into()));
    }
    Ok(email)
}

fn validate_password(password: &str) -> Result<(), AppError> {
    if !(8..=128).contains(&password.len()) {
        return Err(AppError::BadRequest(
            "Password must be 8-128 characters long".into(),
        ));
    }
    Ok(())
}

/// Creates a code, delivers it by email and returns `(email_sent, dev_code)`.
async fn issue_and_send(
    state: &AppState,
    email: &str,
    purpose: CodePurpose,
) -> AppResult<(bool, Option<String>)> {
    let code = codes::issue_code(state.db.pool(), email, purpose)
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let email_sent = state.mailer.send_code(email, purpose, &code).await;
    let dev_code = state.config.expose_auth_codes.then(|| code.clone());
    Ok((email_sent, dev_code))
}

fn issue_token(state: &AppState, user_id: Uuid) -> AppResult<String> {
    auth::issue_token(&state.config.jwt_secret, user_id)
        .map_err(|e| AppError::Internal(e.to_string()))
}

/// Persists the admin flag for bootstrap admins from ADMIN_EMAILS on sign-in.
async fn sync_admin_flag(state: &AppState, user_id: Uuid) -> sqlx::Result<()> {
    if state.config.admin_emails.is_empty() {
        return Ok(());
    }
    sqlx::query(
        r#"UPDATE users SET is_admin = TRUE
           WHERE id = $1 AND lower(email) = ANY($2)"#,
    )
    .bind(user_id)
    .bind(&state.config.admin_emails)
    .execute(state.db.pool())
    .await?;
    Ok(())
}

pub async fn register(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AuthRequest>,
) -> AppResult<(StatusCode, Json<RegisterResponse>)> {
    let email = normalize_email(&body.email)?;
    validate_password(&body.password)?;
    let password_hash =
        auth::hash_password(&body.password).map_err(|e| AppError::Internal(e.to_string()))?;

    let inserted: Option<Uuid> = sqlx::query_scalar(
        r#"INSERT INTO users (email, password_hash) VALUES ($1, $2)
           ON CONFLICT (lower(email)) DO NOTHING
           RETURNING id"#,
    )
    .bind(&email)
    .bind(&password_hash)
    .fetch_optional(state.db.pool())
    .await?;
    if inserted.is_none() {
        return Err(AppError::Conflict("Email already registered".into()));
    }

    let (email_sent, dev_code) = issue_and_send(&state, &email, CodePurpose::VerifyEmail).await?;
    Ok((
        StatusCode::CREATED,
        Json(RegisterResponse {
            email,
            verification_required: true,
            email_sent,
            dev_code,
        }),
    ))
}

/// Confirms the email with the code from the registration email and logs in.
pub async fn verify_email(
    State(state): State<Arc<AppState>>,
    Json(body): Json<VerifyEmailRequest>,
) -> AppResult<Json<AuthResponse>> {
    let email = normalize_email(&body.email)?;
    let code = body.code.trim().to_string();
    if code.is_empty() || code.len() > 12 {
        return Err(AppError::BadRequest("Invalid or expired code".into()));
    }
    if !state.verify_rate.check(&format!("verify:{email}")) {
        return Err(AppError::TooManyRequests);
    }

    let valid =
        codes::consume_code(state.db.pool(), &email, CodePurpose::VerifyEmail, &code).await?;
    if !valid {
        return Err(AppError::BadRequest("Invalid or expired code".into()));
    }

    let user: Option<UserDto> = sqlx::query_as(
        r#"UPDATE users SET email_verified = TRUE WHERE lower(email) = $1
           RETURNING id, email, created_at, is_admin"#,
    )
    .bind(&email)
    .fetch_optional(state.db.pool())
    .await?;
    let Some(user) = user else {
        return Err(AppError::BadRequest("Invalid or expired code".into()));
    };

    sync_admin_flag(&state, user.id).await?;
    let token = issue_token(&state, user.id)?;
    Ok(Json(AuthResponse {
        token,
        user: with_effective_admin(&state, user),
    }))
}

/// Re-sends the email verification code. Unknown/already verified emails get
/// the same response so account existence is not disclosed.
pub async fn resend_code(
    State(state): State<Arc<AppState>>,
    Json(body): Json<EmailRequest>,
) -> AppResult<Json<CodeSentResponse>> {
    let email = normalize_email(&body.email)?;
    if !state.code_rate.check(&format!("code:{email}")) {
        return Err(AppError::TooManyRequests);
    }

    let user: Option<(bool,)> =
        sqlx::query_as("SELECT email_verified FROM users WHERE lower(email) = $1")
            .bind(&email)
            .fetch_optional(state.db.pool())
            .await?;
    let Some((verified,)) = user else {
        return Ok(Json(CodeSentResponse {
            sent: true,
            dev_code: None,
        }));
    };
    if verified {
        return Ok(Json(CodeSentResponse {
            sent: true,
            dev_code: None,
        }));
    }

    let (_, dev_code) = issue_and_send(&state, &email, CodePurpose::VerifyEmail).await?;
    Ok(Json(CodeSentResponse {
        sent: true,
        dev_code,
    }))
}

#[derive(sqlx::FromRow)]
struct LoginUser {
    id: Uuid,
    email: String,
    password_hash: Option<String>,
    created_at: DateTime<Utc>,
    email_verified: bool,
    is_admin: bool,
}

#[derive(Debug, Deserialize)]
pub struct ResetPasswordRequest {
    pub email: String,
    pub code: String,
    pub password: String,
}

/// Sends a password reset code. Unknown emails get the same response so
/// account existence is not disclosed.
pub async fn forgot_password(
    State(state): State<Arc<AppState>>,
    Json(body): Json<EmailRequest>,
) -> AppResult<Json<CodeSentResponse>> {
    let email = normalize_email(&body.email)?;
    if !state.code_rate.check(&format!("code:{email}")) {
        return Err(AppError::TooManyRequests);
    }

    let exists: Option<Uuid> = sqlx::query_scalar("SELECT id FROM users WHERE lower(email) = $1")
        .bind(&email)
        .fetch_optional(state.db.pool())
        .await?;
    if exists.is_none() {
        return Ok(Json(CodeSentResponse {
            sent: true,
            dev_code: None,
        }));
    }

    let (_, dev_code) = issue_and_send(&state, &email, CodePurpose::PasswordReset).await?;
    Ok(Json(CodeSentResponse {
        sent: true,
        dev_code,
    }))
}

/// Sets a new password after verifying the reset code and logs the user in.
/// A successful reset also proves email ownership, so the email is marked verified.
pub async fn reset_password(
    State(state): State<Arc<AppState>>,
    Json(body): Json<ResetPasswordRequest>,
) -> AppResult<Json<AuthResponse>> {
    let email = normalize_email(&body.email)?;
    validate_password(&body.password)?;
    let code = body.code.trim().to_string();
    if code.is_empty() || code.len() > 12 {
        return Err(AppError::BadRequest("Invalid or expired code".into()));
    }
    if !state.verify_rate.check(&format!("verify:{email}")) {
        return Err(AppError::TooManyRequests);
    }

    let valid =
        codes::consume_code(state.db.pool(), &email, CodePurpose::PasswordReset, &code).await?;
    if !valid {
        return Err(AppError::BadRequest("Invalid or expired code".into()));
    }

    let password_hash =
        auth::hash_password(&body.password).map_err(|e| AppError::Internal(e.to_string()))?;
    let user: Option<UserDto> = sqlx::query_as(
        r#"UPDATE users SET password_hash = $2, email_verified = TRUE
           WHERE lower(email) = $1
           RETURNING id, email, created_at, is_admin"#,
    )
    .bind(&email)
    .bind(&password_hash)
    .fetch_optional(state.db.pool())
    .await?;
    let Some(user) = user else {
        return Err(AppError::BadRequest("Invalid or expired code".into()));
    };

    // No other outstanding code (e.g. an old verification one) survives a reset.
    sqlx::query("DELETE FROM auth_codes WHERE email = $1")
        .bind(&email)
        .execute(state.db.pool())
        .await?;

    sync_admin_flag(&state, user.id).await?;
    let token = issue_token(&state, user.id)?;
    Ok(Json(AuthResponse {
        token,
        user: with_effective_admin(&state, user),
    }))
}

pub async fn login(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AuthRequest>,
) -> AppResult<Json<AuthResponse>> {
    let email = normalize_email(&body.email)?;

    let row: Option<LoginUser> = sqlx::query_as(
        r#"SELECT id, email, password_hash, created_at, email_verified, is_admin
           FROM users WHERE lower(email) = $1"#,
    )
    .bind(&email)
    .fetch_optional(state.db.pool())
    .await?;

    let Some(row) = row else {
        return Err(AppError::Unauthorized);
    };
    let Some(password_hash) = row.password_hash else {
        // OAuth-only account: there is no local password to verify.
        return Err(AppError::Unauthorized);
    };
    if !auth::verify_password(&body.password, &password_hash) {
        return Err(AppError::Unauthorized);
    }
    if !row.email_verified {
        return Err(AppError::Forbidden("Email not verified".into()));
    }

    sync_admin_flag(&state, row.id).await?;
    let token = issue_token(&state, row.id)?;
    let is_admin = auth::effective_is_admin(&state, row.is_admin, &row.email);
    Ok(Json(AuthResponse {
        token,
        user: UserDto {
            id: row.id,
            email: row.email,
            created_at: row.created_at,
            is_admin,
        },
    }))
}

#[derive(Debug, Serialize)]
pub struct ProvidersResponse {
    pub google: bool,
}

/// Public sign-in capabilities used by the UI to show OAuth buttons.
pub async fn providers(State(state): State<Arc<AppState>>) -> Json<ProvidersResponse> {
    Json(ProvidersResponse {
        google: state.config.google_oauth.is_some(),
    })
}

pub async fn oauth_google_start(State(state): State<Arc<AppState>>) -> AppResult<Redirect> {
    let Some(cfg) = state.config.google_oauth.as_ref() else {
        return Err(AppError::NotFound);
    };
    let state_value = oauth::create_state(state.db.pool(), oauth::PROVIDER_GOOGLE).await?;
    let url =
        oauth::authorize_url(cfg, &state_value).map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(Redirect::temporary(&url))
}

#[derive(Debug, Deserialize)]
pub struct OAuthCallbackQuery {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

pub async fn oauth_google_callback(
    State(state): State<Arc<AppState>>,
    Query(query): Query<OAuthCallbackQuery>,
) -> AppResult<Redirect> {
    let Some(cfg) = state.config.google_oauth.as_ref() else {
        return Err(AppError::NotFound);
    };
    let Some(base) = state.config.public_base_url.as_deref() else {
        return Err(AppError::NotFound);
    };
    // The result is handed to the SPA in the URL fragment: fragments are not
    // sent to servers or written to access logs.
    let redirect = |fragment: &str| Redirect::temporary(&format!("{base}/settings#{fragment}"));

    if let Some(error) = query.error {
        tracing::warn!("Google OAuth was rejected: {error}");
        return Ok(redirect("oauth-error=access_denied"));
    }
    let (Some(code), Some(state_value)) = (query.code, query.state) else {
        return Ok(redirect("oauth-error=invalid_request"));
    };
    let valid_state =
        oauth::consume_state(state.db.pool(), oauth::PROVIDER_GOOGLE, &state_value).await?;
    if !valid_state {
        return Ok(redirect("oauth-error=invalid_state"));
    }

    let access_token = match oauth::exchange_code(&state.http, cfg, &code).await {
        Ok(token) => token,
        Err(e) => {
            tracing::error!("Google token exchange failed: {e}");
            return Ok(redirect("oauth-error=token_exchange_failed"));
        }
    };
    let google_user = match oauth::fetch_userinfo(&state.http, &access_token).await {
        Ok(user) => user,
        Err(e) => {
            tracing::error!("Google userinfo request failed: {e}");
            return Ok(redirect("oauth-error=userinfo_failed"));
        }
    };
    let Some(email) = google_user
        .email
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty())
    else {
        return Ok(redirect("oauth-error=email_missing"));
    };
    if !google_user.email_verified {
        return Ok(redirect("oauth-error=email_not_verified"));
    }
    let Ok(email) = normalize_email(email) else {
        return Ok(redirect("oauth-error=invalid_email"));
    };

    let user = oauth::upsert_oauth_user(
        state.db.pool(),
        oauth::PROVIDER_GOOGLE,
        &google_user.sub,
        &email,
    )
    .await?;
    let token = issue_token(&state, user.id)?;
    Ok(redirect(&format!("oauth-token={token}")))
}

pub async fn me(State(state): State<Arc<AppState>>, user: AuthUser) -> AppResult<Json<UserDto>> {
    let user: UserDto =
        sqlx::query_as(r#"SELECT id, email, created_at, is_admin FROM users WHERE id = $1"#)
            .bind(user.id)
            .fetch_optional(state.db.pool())
            .await?
            .ok_or(AppError::Unauthorized)?;
    Ok(Json(with_effective_admin(&state, user)))
}
