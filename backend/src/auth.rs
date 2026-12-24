use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts},
};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{error::AppError, AppState};

const TOKEN_TTL_SECS: u64 = 60 * 60 * 24 * 30; // 30 days

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub iat: usize,
    pub exp: usize,
}

pub fn hash_password(password: &str) -> anyhow::Result<String> {
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(|e| anyhow::anyhow!("password hashing failed: {e}"))?
        .to_string();
    Ok(hash)
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn issue_token(secret: &str, user_id: Uuid) -> anyhow::Result<String> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
    let claims = Claims {
        sub: user_id.to_string(),
        iat: now as usize,
        exp: (now + TOKEN_TTL_SECS) as usize,
    };
    let token = encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )?;
    Ok(token)
}

pub fn decode_token(secret: &str, token: &str) -> anyhow::Result<Uuid> {
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &Validation::default(),
    )?;
    let id = Uuid::parse_str(&data.claims.sub)?;
    Ok(id)
}

/// Authenticated user extracted from the `Authorization: Bearer <jwt>` header.
#[derive(Debug, Clone, Copy)]
pub struct AuthUser {
    pub id: Uuid,
}

#[axum::async_trait]
impl FromRequestParts<Arc<AppState>> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<AppState>,
    ) -> Result<Self, Self::Rejection> {
        let header = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or(AppError::Unauthorized)?;
        let token = header
            .strip_prefix("Bearer ")
            .ok_or(AppError::Unauthorized)?;
        let id =
            decode_token(&state.config.jwt_secret, token).map_err(|_| AppError::Unauthorized)?;
        Ok(AuthUser { id })
    }
}

/// Необязательный пользователь: отсутствующий/некорректный токен не ошибка.
/// Нужен публичным маршрутам сообщества (`liked_by_me` для авторизованных).
#[derive(Debug, Clone, Copy)]
pub struct OptionalAuthUser {
    pub id: Option<Uuid>,
}

#[axum::async_trait]
impl FromRequestParts<Arc<AppState>> for OptionalAuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<AppState>,
    ) -> Result<Self, Self::Rejection> {
        let id = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|h| h.strip_prefix("Bearer "))
            .and_then(|token| decode_token(&state.config.jwt_secret, token).ok());
        Ok(OptionalAuthUser { id })
    }
}

/// True when the persisted admin flag is set or the email is listed in
/// ADMIN_EMAILS (bootstrap admins pass even before the flag is synced on sign-in).
pub fn effective_is_admin(state: &AppState, is_admin: bool, email: &str) -> bool {
    let email = email.to_lowercase();
    is_admin || state.config.admin_emails.contains(&email)
}

/// Authenticated user with admin rights (`users.is_admin` or ADMIN_EMAILS).
#[derive(Debug, Clone, Copy)]
pub struct AdminUser;

#[axum::async_trait]
impl FromRequestParts<Arc<AppState>> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<AppState>,
    ) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        let row: Option<(bool, String)> =
            sqlx::query_as("SELECT is_admin, lower(email) FROM users WHERE id = $1")
                .bind(user.id)
                .fetch_optional(state.db.pool())
                .await
                .map_err(|e| AppError::Internal(e.to_string()))?;
        let Some((is_admin, email)) = row else {
            return Err(AppError::Unauthorized);
        };
        if !effective_is_admin(state, is_admin, &email) {
            return Err(AppError::Forbidden("Admin access required".into()));
        }
        Ok(AdminUser)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECRET: &str = "0123456789abcdef0123456789abcdef";

    #[test]
    fn password_hash_roundtrip() {
        let hash = hash_password("correct horse battery staple").unwrap();
        assert!(verify_password("correct horse battery staple", &hash));
        assert!(!verify_password("wrong password", &hash));
        assert!(!verify_password(
            "correct horse battery staple",
            "not-a-hash"
        ));
    }

    #[test]
    fn token_roundtrip() {
        let id = Uuid::new_v4();
        let token = issue_token(SECRET, id).unwrap();
        assert_eq!(decode_token(SECRET, &token).unwrap(), id);
    }

    #[test]
    fn token_with_wrong_secret_is_rejected() {
        let token = issue_token(SECRET, Uuid::new_v4()).unwrap();
        assert!(decode_token("another-secret-0123456789abcdef0123", &token).is_err());
        assert!(decode_token(SECRET, "garbage").is_err());
    }
}
