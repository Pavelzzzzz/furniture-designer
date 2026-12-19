use std::sync::Arc;

use axum::{extract::State, http::StatusCode, Json};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    auth::{self, AuthUser},
    codes::{self, CodePurpose},
    error::{AppError, AppResult},
    AppState,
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
           RETURNING id, email, created_at"#,
    )
    .bind(&email)
    .fetch_optional(state.db.pool())
    .await?;
    let Some(user) = user else {
        return Err(AppError::BadRequest("Invalid or expired code".into()));
    };

    let token = issue_token(&state, user.id)?;
    Ok(Json(AuthResponse { token, user }))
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
           RETURNING id, email, created_at"#,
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

    let token = issue_token(&state, user.id)?;
    Ok(Json(AuthResponse { token, user }))
}

pub async fn login(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AuthRequest>,
) -> AppResult<Json<AuthResponse>> {
    let email = normalize_email(&body.email)?;

    let row: Option<LoginUser> = sqlx::query_as(
        r#"SELECT id, email, password_hash, created_at, email_verified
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

    let token = issue_token(&state, row.id)?;
    Ok(Json(AuthResponse {
        token,
        user: UserDto {
            id: row.id,
            email: row.email,
            created_at: row.created_at,
        },
    }))
}

pub async fn me(State(state): State<Arc<AppState>>, user: AuthUser) -> AppResult<Json<UserDto>> {
    let user: UserDto = sqlx::query_as(r#"SELECT id, email, created_at FROM users WHERE id = $1"#)
        .bind(user.id)
        .fetch_optional(state.db.pool())
        .await?
        .ok_or(AppError::Unauthorized)?;
    Ok(Json(user))
}
