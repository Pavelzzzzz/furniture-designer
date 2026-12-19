use anyhow::{Context, Result};
use lettre::{
    message::{header::ContentType, Mailbox},
    transport::smtp::authentication::Credentials,
    Message, SmtpTransport, Transport,
};

use crate::codes::{CodePurpose, CODE_TTL_MINUTES};
use crate::config::{Config, SmtpConfig};

/// Email delivery: SMTP relay when configured, console log fallback otherwise.
pub enum Mailer {
    Smtp {
        transport: SmtpTransport,
        from: Mailbox,
    },
    Console,
}

impl Mailer {
    pub fn from_config(config: &Config) -> Result<Self> {
        match &config.smtp {
            Some(smtp) => Self::from_smtp(smtp),
            None => {
                tracing::warn!(
                    "SMTP_HOST is not configured: verification/reset codes are written to the log (development mode)"
                );
                Ok(Self::Console)
            }
        }
    }

    fn from_smtp(cfg: &SmtpConfig) -> Result<Self> {
        let builder = if cfg.tls_implicit {
            SmtpTransport::relay(&cfg.host)?
        } else {
            SmtpTransport::starttls_relay(&cfg.host)?
        };
        let mut builder = builder.port(cfg.port);
        if let (Some(user), Some(password)) = (&cfg.username, &cfg.password) {
            builder = builder.credentials(Credentials::new(user.clone(), password.clone()));
        }
        let from: Mailbox = cfg
            .from
            .parse()
            .with_context(|| format!("invalid SMTP_FROM address: {}", cfg.from))?;
        Ok(Self::Smtp {
            transport: builder.build(),
            from,
        })
    }

    /// Sends a verification/reset code. Returns `false` (and logs the error)
    /// when delivery fails; never panics.
    pub async fn send_code(&self, to: &str, purpose: CodePurpose, code: &str) -> bool {
        match self {
            Self::Console => {
                tracing::warn!(
                    to = %to,
                    purpose = purpose.as_str(),
                    code = %code,
                    "email delivery is disabled (SMTP_HOST not set): code printed to log"
                );
                true
            }
            Self::Smtp { transport, from } => {
                let (subject, body) = code_email(purpose, code);
                let message = match build_message(from, to, &subject, &body) {
                    Ok(m) => m,
                    Err(e) => {
                        tracing::error!("failed to build {} email for {to}: {e}", purpose.as_str());
                        return false;
                    }
                };
                let transport = transport.clone();
                let result = tokio::task::spawn_blocking(move || transport.send(&message)).await;
                match result {
                    Ok(Ok(_)) => {
                        tracing::info!("sent {} email to {to}", purpose.as_str());
                        true
                    }
                    Ok(Err(e)) => {
                        tracing::error!("failed to send {} email to {to}: {e}", purpose.as_str());
                        false
                    }
                    Err(e) => {
                        tracing::error!("email task failed for {to}: {e}");
                        false
                    }
                }
            }
        }
    }
}

fn build_message(from: &Mailbox, to: &str, subject: &str, body: &str) -> Result<Message> {
    let to: Mailbox = to.parse().context("invalid recipient address")?;
    Ok(Message::builder()
        .from(from.clone())
        .to(to)
        .subject(subject)
        .header(ContentType::TEXT_PLAIN)
        .body(body.to_string())?)
}

/// Subject and plain-text body for a code email.
pub fn code_email(purpose: CodePurpose, code: &str) -> (String, String) {
    let (subject, intro, action) = match purpose {
        CodePurpose::VerifyEmail => (
            "Подтверждение email — Furniture Designer",
            "Вы зарегистрировались в Furniture Designer.",
            "Введите этот код в приложении, чтобы подтвердить email:",
        ),
        CodePurpose::PasswordReset => (
            "Восстановление пароля — Furniture Designer",
            "Поступил запрос на восстановление пароля в Furniture Designer.",
            "Введите этот код в приложении и задайте новый пароль:",
        ),
    };
    let body = format!(
        "Здравствуйте!\n\n{intro}\n\n{action}\n\n    {code}\n\nКод действует {CODE_TTL_MINUTES} минут. Если вы ничего не запрашивали, просто проигнорируйте это письмо.\n\n— Furniture Designer\n"
    );
    (subject.to_string(), body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_email_contains_code_and_ttl() {
        let (subject, body) = code_email(CodePurpose::VerifyEmail, "042123");
        assert!(subject.contains("Подтверждение email"));
        assert!(body.contains("042123"));
        assert!(body.contains("15 минут"));

        let (subject, body) = code_email(CodePurpose::PasswordReset, "999999");
        assert!(subject.contains("Восстановление пароля"));
        assert!(body.contains("999999"));
    }

    #[test]
    fn build_message_sets_recipient_and_subject() {
        let from: Mailbox = "Furniture Designer <no-reply@example.by>".parse().unwrap();
        let msg = build_message(&from, "user@example.com", "Subject", "Code 123456").unwrap();
        let raw = String::from_utf8(msg.formatted()).unwrap();
        assert!(raw.contains("user@example.com"));
        assert!(raw.contains("no-reply@example.by"));
        assert!(raw.contains("Code 123456"));
        assert!(build_message(&from, "not-an-email", "s", "b").is_err());
    }
}
