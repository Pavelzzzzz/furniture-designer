CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Case-insensitive unique email.
CREATE UNIQUE INDEX idx_users_email_lower ON users (lower(email));

ALTER TABLE projects
    ADD COLUMN user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX idx_projects_user_updated ON projects (user_id, updated_at DESC);
DROP INDEX IF EXISTS idx_projects_updated_at;
