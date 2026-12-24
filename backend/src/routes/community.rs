//! Сообщество: публикация проектов, ссылки-приглашения и лайки.
//!
//! - Владелец управляет видимостью: `POST /api/projects/:id/share`,
//!   `DELETE /api/projects/:id/share`, `POST /api/projects/:id/publish`,
//!   `GET /api/projects/:id/visibility`.
//! - Публичное чтение: `GET /api/share/:token`, `GET /api/community`,
//!   `GET /api/community/:id`.
//! - Лайк-переключатель (авторизованный): `POST /api/community/:id/like`.

use std::sync::Arc;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    auth::{AuthUser, OptionalAuthUser},
    error::{AppError, AppResult},
    models::*,
    AppState,
};

const MAX_DESCRIPTION_LEN: usize = 2000;

#[derive(Debug, Deserialize)]
pub struct CommunityQuery {
    pub sort: Option<String>,
    pub q: Option<String>,
    pub limit: Option<i64>,
}

/// Создать (или вернуть существующую) ссылку-приглашение на проект.
pub async fn share(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ShareResponse>> {
    let new_token = Uuid::new_v4().simple().to_string();
    let row: Option<(Option<String>,)> = sqlx::query_as(
        r#"UPDATE projects
           SET share_token = COALESCE(share_token, $3)
           WHERE id = $1 AND user_id = $2
           RETURNING share_token"#,
    )
    .bind(id)
    .bind(user.id)
    .bind(&new_token)
    .fetch_optional(state.db.pool())
    .await?;

    let token = row
        .ok_or(AppError::NotFound)?
        .0
        .ok_or_else(|| AppError::Internal("share_token is NULL after share".into()))?;
    Ok(Json(ShareResponse { share_token: token }))
}

/// Отозвать ссылку-приглашение.
pub async fn unshare(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    let row: Option<(Uuid,)> = sqlx::query_as(
        r#"UPDATE projects SET share_token = NULL
           WHERE id = $1 AND user_id = $2
           RETURNING id"#,
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(state.db.pool())
    .await?;
    row.ok_or(AppError::NotFound)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Текущее состояние видимости проекта для владельца.
pub async fn visibility(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ProjectVisibility>> {
    let row: Option<ProjectVisibility> = sqlx::query_as(
        r#"SELECT share_token, is_public, description
           FROM projects WHERE id = $1 AND user_id = $2"#,
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(state.db.pool())
    .await?;
    Ok(Json(row.ok_or(AppError::NotFound)?))
}

/// Опубликовать/снять с публикации в галерее сообщества.
pub async fn publish(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<PublishRequest>,
) -> AppResult<Json<ProjectVisibility>> {
    if let Some(desc) = &body.description {
        if desc.chars().count() > MAX_DESCRIPTION_LEN {
            return Err(AppError::BadRequest(format!(
                "Description must be at most {MAX_DESCRIPTION_LEN} characters"
            )));
        }
    }
    let row: Option<ProjectVisibility> = sqlx::query_as(
        r#"UPDATE projects
           SET is_public = $3,
               description = COALESCE($4, description),
               published_at = CASE
                   WHEN $3 THEN COALESCE(published_at, NOW())
                   ELSE NULL
               END,
               updated_at = NOW()
           WHERE id = $1 AND user_id = $2
           RETURNING share_token, is_public, description"#,
    )
    .bind(id)
    .bind(user.id)
    .bind(body.published)
    .bind(body.description.as_deref())
    .fetch_optional(state.db.pool())
    .await?;
    Ok(Json(row.ok_or(AppError::NotFound)?))
}

/// Проект по ссылке-приглашению (read-only, без авторизации).
pub async fn get_shared(
    State(state): State<Arc<AppState>>,
    Path(token): Path<String>,
) -> AppResult<Json<SharedProject>> {
    let row: Option<SharedProject> = sqlx::query_as(
        r#"SELECT id, name, description, data, created_at, updated_at
           FROM projects WHERE share_token = $1"#,
    )
    .bind(token)
    .fetch_optional(state.db.pool())
    .await?;
    Ok(Json(row.ok_or(AppError::NotFound)?))
}

/// Галерея публичных проектов: сортировка `popular` (по умолчанию) или
/// `recent`, необязательный поиск `q` по названию/описанию.
pub async fn list(
    State(state): State<Arc<AppState>>,
    OptionalAuthUser { id: user_id }: OptionalAuthUser,
    Query(query): Query<CommunityQuery>,
) -> AppResult<Json<Vec<CommunityProject>>> {
    let order = if query.sort.as_deref() == Some("recent") {
        "p.updated_at DESC"
    } else {
        "like_count DESC, p.updated_at DESC"
    };
    let sql = format!(
        r#"SELECT p.id, p.name, p.description, p.data, p.created_at, p.updated_at,
                  (SELECT COUNT(*) FROM project_likes l WHERE l.project_id = p.id) AS like_count,
                  EXISTS(
                      SELECT 1 FROM project_likes l
                      WHERE l.project_id = p.id AND l.user_id = $1::uuid
                  ) AS liked_by_me
           FROM projects p
           WHERE p.is_public = TRUE
             AND ($2::text IS NULL
                  OR p.name ILIKE '%' || $2 || '%'
                  OR p.description ILIKE '%' || $2 || '%')
           ORDER BY {order}
           LIMIT $3"#
    );
    let limit = query.limit.unwrap_or(100).clamp(1, 200);
    let rows: Vec<CommunityProject> = sqlx::query_as(&sql)
        .bind(user_id)
        .bind(query.q.as_deref())
        .bind(limit)
        .fetch_all(state.db.pool())
        .await?;
    Ok(Json(rows))
}

/// Один публичный проект.
pub async fn get_one(
    State(state): State<Arc<AppState>>,
    OptionalAuthUser { id: user_id }: OptionalAuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<CommunityProject>> {
    let row: Option<CommunityProject> = sqlx::query_as(
        r#"SELECT p.id, p.name, p.description, p.data, p.created_at, p.updated_at,
                  (SELECT COUNT(*) FROM project_likes l WHERE l.project_id = p.id) AS like_count,
                  EXISTS(
                      SELECT 1 FROM project_likes l
                      WHERE l.project_id = p.id AND l.user_id = $1::uuid
                  ) AS liked_by_me
           FROM projects p
           WHERE p.id = $2 AND p.is_public = TRUE"#,
    )
    .bind(user_id)
    .bind(id)
    .fetch_optional(state.db.pool())
    .await?;
    Ok(Json(row.ok_or(AppError::NotFound)?))
}

/// Переключить лайк публичного проекта и вернуть новое состояние счётчика.
pub async fn toggle_like(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<LikeResponse>> {
    let exists: Option<(Uuid,)> =
        sqlx::query_as(r#"SELECT id FROM projects WHERE id = $1 AND is_public = TRUE"#)
            .bind(id)
            .fetch_optional(state.db.pool())
            .await?;
    if exists.is_none() {
        return Err(AppError::NotFound);
    }

    let deleted =
        sqlx::query(r#"DELETE FROM project_likes WHERE project_id = $1 AND user_id = $2"#)
            .bind(id)
            .bind(user.id)
            .execute(state.db.pool())
            .await?;

    let liked = if deleted.rows_affected() == 0 {
        sqlx::query(
            r#"INSERT INTO project_likes (project_id, user_id) VALUES ($1, $2)
               ON CONFLICT (project_id, user_id) DO NOTHING"#,
        )
        .bind(id)
        .bind(user.id)
        .execute(state.db.pool())
        .await?;
        true
    } else {
        false
    };

    let (like_count,): (i64,) =
        sqlx::query_as(r#"SELECT COUNT(*) FROM project_likes WHERE project_id = $1"#)
            .bind(id)
            .fetch_one(state.db.pool())
            .await?;

    Ok(Json(LikeResponse { liked, like_count }))
}
