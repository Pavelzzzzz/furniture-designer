-- Сообщество: публичные проекты, ссылки-приглашения и лайки.
-- Атрибуты видимости — 1:1 с проектом (projects), лайки — отдельная
-- таблица связи many-to-many (project_likes) без денормализации счётчиков.

ALTER TABLE projects
    ADD COLUMN is_public BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN description TEXT NOT NULL DEFAULT '',
    ADD COLUMN share_token TEXT,
    ADD COLUMN published_at TIMESTAMPTZ;

CREATE UNIQUE INDEX idx_projects_share_token
    ON projects (share_token)
    WHERE share_token IS NOT NULL;

CREATE INDEX idx_projects_public_updated
    ON projects (updated_at DESC)
    WHERE is_public = TRUE;

CREATE TABLE project_likes (
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (project_id, user_id)
);

CREATE INDEX idx_project_likes_project ON project_likes (project_id);
CREATE INDEX idx_project_likes_user ON project_likes (user_id);
