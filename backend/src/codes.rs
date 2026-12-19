use chrono::{Duration, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::auth;

/// Lifetime of verification/reset codes.
pub const CODE_TTL_MINUTES: i64 = 15;
/// Wrong guesses allowed per code before it is burned.
pub const MAX_CODE_ATTEMPTS: i32 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CodePurpose {
    VerifyEmail,
    PasswordReset,
}

impl CodePurpose {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::VerifyEmail => "verify_email",
            Self::PasswordReset => "password_reset",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "verify_email" => Some(Self::VerifyEmail),
            "password_reset" => Some(Self::PasswordReset),
            _ => None,
        }
    }
}

/// Six-digit numeric code derived from cryptographically random UUIDv4 bits.
pub fn generate_code() -> String {
    format!("{:06}", Uuid::new_v4().as_u128() % 1_000_000)
}

/// Stores a fresh code for `email`/`purpose`, replacing the previous one.
/// Returns the plaintext code to be delivered by email.
pub async fn issue_code(
    pool: &PgPool,
    email: &str,
    purpose: CodePurpose,
) -> anyhow::Result<String> {
    let code = generate_code();
    let hash = auth::hash_password(&code)?;
    let expires_at = Utc::now() + Duration::minutes(CODE_TTL_MINUTES);

    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM auth_codes WHERE expires_at < NOW()")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM auth_codes WHERE email = $1 AND purpose = $2")
        .bind(email)
        .bind(purpose.as_str())
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO auth_codes (email, code_hash, purpose, expires_at) VALUES ($1, $2, $3, $4)",
    )
    .bind(email)
    .bind(&hash)
    .bind(purpose.as_str())
    .bind(expires_at)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(code)
}

/// Verifies and consumes a code. Wrong guesses are counted; after
/// `MAX_CODE_ATTEMPTS` the code is invalidated. Returns `Ok(false)` when the
/// code is wrong, expired or missing.
pub async fn consume_code(
    pool: &PgPool,
    email: &str,
    purpose: CodePurpose,
    code: &str,
) -> sqlx::Result<bool> {
    let row: Option<(Uuid, String, i32)> = sqlx::query_as(
        r#"SELECT id, code_hash, attempts FROM auth_codes
           WHERE email = $1 AND purpose = $2 AND expires_at > NOW()
           ORDER BY created_at DESC LIMIT 1"#,
    )
    .bind(email)
    .bind(purpose.as_str())
    .fetch_optional(pool)
    .await?;

    let Some((id, code_hash, attempts)) = row else {
        return Ok(false);
    };
    if attempts >= MAX_CODE_ATTEMPTS {
        sqlx::query("DELETE FROM auth_codes WHERE id = $1")
            .bind(id)
            .execute(pool)
            .await?;
        return Ok(false);
    }
    if auth::verify_password(code, &code_hash) {
        clear_codes(pool, email, purpose).await?;
        Ok(true)
    } else {
        sqlx::query("UPDATE auth_codes SET attempts = attempts + 1 WHERE id = $1")
            .bind(id)
            .execute(pool)
            .await?;
        Ok(false)
    }
}

/// Removes all outstanding codes for the email and purpose.
pub async fn clear_codes(pool: &PgPool, email: &str, purpose: CodePurpose) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM auth_codes WHERE email = $1 AND purpose = $2")
        .bind(email)
        .bind(purpose.as_str())
        .execute(pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_code_is_six_digits() {
        for _ in 0..200 {
            let code = generate_code();
            assert_eq!(code.len(), 6);
            assert!(code.chars().all(|c| c.is_ascii_digit()));
        }
    }

    #[test]
    fn purpose_roundtrips() {
        for purpose in [CodePurpose::VerifyEmail, CodePurpose::PasswordReset] {
            assert_eq!(CodePurpose::parse(purpose.as_str()), Some(purpose));
        }
        assert_eq!(CodePurpose::parse("other"), None);
    }
}
