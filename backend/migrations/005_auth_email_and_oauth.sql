-- Email verification, password reset and OAuth2 sign-in.

-- OAuth-only accounts have no local password.
ALTER TABLE users
    ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE users
    ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN oauth_provider TEXT,
    ADD COLUMN oauth_id TEXT;

-- Accounts created before email verification existed are trusted as verified.
UPDATE users SET email_verified = TRUE;

CREATE UNIQUE INDEX idx_users_oauth_identity
    ON users (oauth_provider, oauth_id)
    WHERE oauth_provider IS NOT NULL AND oauth_id IS NOT NULL;

-- One-time numeric codes for email verification / password reset.
CREATE TABLE auth_codes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'password_reset')),
    attempts INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_auth_codes_email_purpose
    ON auth_codes (email, purpose, created_at DESC);

-- Short-lived, single-use OAuth2 state values (CSRF protection).
CREATE TABLE oauth_states (
    state TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
