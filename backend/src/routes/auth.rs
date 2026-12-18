use std::sync::Arc;

use axum::{extract::State, http::StatusCode, Json};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    auth::{self, AuthUser},
    error::{AppError, AppResult},
    AppState,
};

#[derive(Debug, Deserialize)]
pub struct AuthRequest {
    pub email: String,
    pub password: String,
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

pub async fn register(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AuthRequest>,
) -> AppResult<(StatusCode, Json<AuthResponse>)> {
    let email = normalize_email(&body.email)?;
    validate_password(&body.password)?;
    let password_hash =
        auth::hash_password(&body.password).map_err(|e| AppError::Internal(e.to_string()))?;

    let user: UserDto = sqlx::query_as(
        r#"INSERT INTO users (email, password_hash) VALUES ($1, $2)
           RETURNING id, email, created_at"#,
    )
    .bind(&email)
    .bind(&password_hash)
    .fetch_one(state.db.pool())
    .await
    .map_err(|e| match &e {
        sqlx::Error::Database(db) if db.is_unique_violation() => {
            AppError::Conflict("Email already registered".into())
        }
        _ => AppError::Db(e),
    })?;

    let token = auth::issue_token(&state.config.jwt_secret, user.id)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok((StatusCode::CREATED, Json(AuthResponse { token, user })))
}

pub async fn login(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AuthRequest>,
) -> AppResult<Json<AuthResponse>> {
    let email = normalize_email(&body.email)?;

    let row: Option<(Uuid, String, String, DateTime<Utc>)> = sqlx::query_as(
        r#"SELECT id, email, password_hash, created_at FROM users WHERE lower(email) = $1"#,
    )
    .bind(&email)
    .fetch_optional(state.db.pool())
    .await?;

    let Some((id, email, password_hash, created_at)) = row else {
        return Err(AppError::Unauthorized);
    };
    if !auth::verify_password(&body.password, &password_hash) {
        return Err(AppError::Unauthorized);
    }

    let token = auth::issue_token(&state.config.jwt_secret, id)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(Json(AuthResponse {
        token,
        user: UserDto {
            id,
            email,
            created_at,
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
