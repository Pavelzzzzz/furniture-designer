use anyhow::Context;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    /// Implicit TLS (SMTPS, usually port 465); false = STARTTLS (usually port 587).
    pub tls_implicit: bool,
    pub username: Option<String>,
    pub password: Option<String>,
    pub from: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GoogleOAuthConfig {
    pub client_id: String,
    pub client_secret: String,
    pub redirect_uri: String,
}

#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub bind_addr: String,
    pub jwt_secret: String,
    /// Cross-origin browser clients allowed to call the API (comma-separated CORS_ORIGINS).
    /// Empty = no CORS (same-origin only).
    pub cors_origins: Vec<String>,
    /// Public origin of the web app (e.g. https://furniture.example.by). Used for OAuth redirects.
    pub public_base_url: Option<String>,
    /// SMTP relay for verification/reset emails; None = console transport (development).
    pub smtp: Option<SmtpConfig>,
    /// Google OAuth2 credentials; None = Google sign-in disabled.
    pub google_oauth: Option<GoogleOAuthConfig>,
    /// Development/e2e only: include freshly generated codes in API responses.
    pub expose_auth_codes: bool,
    /// Bootstrap admin emails (comma-separated ADMIN_EMAILS, lowercased).
    /// These users get `users.is_admin = TRUE` on sign-in and always pass the
    /// admin check even before the flag is persisted.
    pub admin_emails: Vec<String>,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    fn from_lookup(get: impl Fn(&str) -> Option<String>) -> anyhow::Result<Self> {
        let get = |key: &str| {
            get(key)
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };

        let jwt_secret = get("JWT_SECRET").context("JWT_SECRET not set")?;
        anyhow::ensure!(
            jwt_secret.len() >= 32,
            "JWT_SECRET must be at least 32 characters long"
        );
        let cors_origins = get("CORS_ORIGINS")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|o| !o.is_empty())
            .map(ToOwned::to_owned)
            .collect();

        let public_base_url = get("PUBLIC_BASE_URL").map(|u| u.trim_end_matches('/').to_string());

        let smtp = match get("SMTP_HOST") {
            Some(host) => {
                let port: u16 = get("SMTP_PORT")
                    .map(|p| p.parse().context("SMTP_PORT must be a port number"))
                    .transpose()?
                    .unwrap_or(587);
                Some(SmtpConfig {
                    host,
                    port,
                    tls_implicit: port == 465,
                    username: get("SMTP_USER"),
                    password: get("SMTP_PASSWORD"),
                    from: get("SMTP_FROM")
                        .unwrap_or_else(|| "Furniture Designer <no-reply@localhost>".into()),
                })
            }
            None => None,
        };

        let google_oauth = match (
            get("OAUTH_GOOGLE_CLIENT_ID"),
            get("OAUTH_GOOGLE_CLIENT_SECRET"),
        ) {
            (Some(client_id), Some(client_secret)) => {
                let redirect_uri = match get("OAUTH_GOOGLE_REDIRECT_URI") {
                    Some(uri) => uri,
                    None => {
                        let base = public_base_url.as_deref().context(
                            "Google OAuth requires PUBLIC_BASE_URL or OAUTH_GOOGLE_REDIRECT_URI",
                        )?;
                        format!("{base}/api/auth/oauth/google/callback")
                    }
                };
                Some(GoogleOAuthConfig {
                    client_id,
                    client_secret,
                    redirect_uri,
                })
            }
            _ => None,
        };
        anyhow::ensure!(
            google_oauth.is_none() || public_base_url.is_some(),
            "Google OAuth requires PUBLIC_BASE_URL (redirect target after sign-in)"
        );

        let expose_auth_codes = matches!(
            get("AUTH_DEV_EXPOSE_CODES").as_deref(),
            Some("1") | Some("true") | Some("yes")
        );

        let admin_emails = get("ADMIN_EMAILS")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|e| !e.is_empty())
            .map(|e| e.to_lowercase())
            .collect();

        Ok(Self {
            database_url: get("DATABASE_URL").context("DATABASE_URL not set")?,
            bind_addr: get("BIND_ADDR").unwrap_or_else(|| "0.0.0.0:3000".into()),
            jwt_secret,
            cors_origins,
            public_base_url,
            smtp,
            google_oauth,
            expose_auth_codes,
            admin_emails,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECRET: &str = "0123456789abcdef0123456789abcdef";

    fn lookup<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |key: &str| {
            pairs
                .iter()
                .find(|(k, _)| *k == key)
                .map(|(_, v)| (*v).to_string())
        }
    }

    fn base() -> Vec<(&'static str, &'static str)> {
        vec![("DATABASE_URL", "postgres://x"), ("JWT_SECRET", SECRET)]
    }

    #[test]
    fn defaults_without_optional_services() {
        let cfg = Config::from_lookup(lookup(&base())).unwrap();
        assert_eq!(cfg.bind_addr, "0.0.0.0:3000");
        assert!(cfg.smtp.is_none());
        assert!(cfg.google_oauth.is_none());
        assert!(!cfg.expose_auth_codes);
        assert!(cfg.public_base_url.is_none());
    }

    #[test]
    fn rejects_short_jwt_secret() {
        let err = Config::from_lookup(lookup(&[
            ("DATABASE_URL", "postgres://x"),
            ("JWT_SECRET", "short"),
        ]))
        .unwrap_err();
        assert!(err.to_string().contains("JWT_SECRET"));
    }

    #[test]
    fn parses_smtp_and_tls_mode() {
        let mut env = base();
        env.extend([
            ("SMTP_HOST", "smtp.example.by"),
            ("SMTP_PORT", "465"),
            ("SMTP_USER", "user"),
            ("SMTP_PASSWORD", "pass"),
            ("SMTP_FROM", "Designer <robot@example.by>"),
        ]);
        let cfg = Config::from_lookup(lookup(&env)).unwrap();
        let smtp = cfg.smtp.unwrap();
        assert_eq!(smtp.host, "smtp.example.by");
        assert_eq!(smtp.port, 465);
        assert!(smtp.tls_implicit);
        assert_eq!(smtp.from, "Designer <robot@example.by>");

        let mut env2 = base();
        env2.push(("SMTP_HOST", "smtp.example.by"));
        let smtp2 = Config::from_lookup(lookup(&env2)).unwrap().smtp.unwrap();
        assert_eq!(smtp2.port, 587);
        assert!(!smtp2.tls_implicit);
    }

    #[test]
    fn google_oauth_derives_redirect_uri_from_public_base() {
        let mut env = base();
        env.extend([
            ("PUBLIC_BASE_URL", "https://fd.example.by/"),
            ("OAUTH_GOOGLE_CLIENT_ID", "cid"),
            ("OAUTH_GOOGLE_CLIENT_SECRET", "csecret"),
        ]);
        let cfg = Config::from_lookup(lookup(&env)).unwrap();
        assert_eq!(
            cfg.public_base_url.as_deref(),
            Some("https://fd.example.by")
        );
        assert_eq!(
            cfg.google_oauth.unwrap().redirect_uri,
            "https://fd.example.by/api/auth/oauth/google/callback"
        );
    }

    #[test]
    fn google_oauth_requires_redirect_target() {
        let mut env = base();
        env.extend([
            ("OAUTH_GOOGLE_CLIENT_ID", "cid"),
            ("OAUTH_GOOGLE_CLIENT_SECRET", "csecret"),
        ]);
        assert!(Config::from_lookup(lookup(&env)).is_err());

        env.push(("OAUTH_GOOGLE_REDIRECT_URI", "http://localhost:4173/cb"));
        // The post-login redirect still needs PUBLIC_BASE_URL.
        assert!(Config::from_lookup(lookup(&env)).is_err());
        env.push(("PUBLIC_BASE_URL", "https://fd.example.by"));
        let cfg = Config::from_lookup(lookup(&env)).unwrap();
        assert_eq!(
            cfg.google_oauth.unwrap().redirect_uri,
            "http://localhost:4173/cb"
        );
    }

    #[test]
    fn parses_admin_emails_lowercase_and_trimmed() {
        let mut env = base();
        env.push(("ADMIN_EMAILS", " Admin@Example.by , second@example.com ,, "));
        let cfg = Config::from_lookup(lookup(&env)).unwrap();
        assert_eq!(
            cfg.admin_emails,
            vec![
                "admin@example.by".to_string(),
                "second@example.com".to_string()
            ]
        );

        // Absent ADMIN_EMAILS means no bootstrap admins.
        let cfg = Config::from_lookup(lookup(&base())).unwrap();
        assert!(cfg.admin_emails.is_empty());
    }

    #[test]
    fn expose_codes_flag_accepts_truthy_values() {
        let mut env = base();
        env.push(("AUTH_DEV_EXPOSE_CODES", "true"));
        assert!(Config::from_lookup(lookup(&env)).unwrap().expose_auth_codes);

        env[2] = ("AUTH_DEV_EXPOSE_CODES", "0");
        assert!(!Config::from_lookup(lookup(&env)).unwrap().expose_auth_codes);
    }
}
