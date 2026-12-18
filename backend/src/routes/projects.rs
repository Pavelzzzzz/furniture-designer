use crate::{
    auth::AuthUser,
    error::{AppError, AppResult},
    models::*,
    AppState,
};
use axum::extract::State;
use axum::Json;
use std::sync::Arc;
use uuid::Uuid;

pub async fn list(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
) -> AppResult<Json<Vec<Project>>> {
    let projects: Vec<Project> = sqlx::query_as(
        r#"SELECT id, name, data, created_at, updated_at
           FROM projects WHERE user_id = $1 ORDER BY updated_at DESC"#,
    )
    .bind(user.id)
    .fetch_all(state.db.pool())
    .await?;

    Ok(Json(projects))
}

pub async fn get(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    axum::extract::Path(id): axum::extract::Path<Uuid>,
) -> AppResult<Json<Project>> {
    let project: Option<Project> = sqlx::query_as(
        r#"SELECT id, name, data, created_at, updated_at
           FROM projects WHERE id = $1 AND user_id = $2"#,
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(state.db.pool())
    .await?;

    Ok(Json(project.ok_or(AppError::NotFound)?))
}

pub async fn create(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    Json(body): Json<CreateProject>,
) -> AppResult<Json<Project>> {
    let project: Project = sqlx::query_as(
        r#"INSERT INTO projects (name, data, user_id) VALUES ($1, $2, $3)
           RETURNING id, name, data, created_at, updated_at"#,
    )
    .bind(body.name)
    .bind(body.data)
    .bind(user.id)
    .fetch_one(state.db.pool())
    .await?;

    Ok(Json(project))
}

pub async fn update(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    axum::extract::Path(id): axum::extract::Path<Uuid>,
    Json(body): Json<UpdateProject>,
) -> AppResult<Json<Project>> {
    let project: Option<Project> = sqlx::query_as(
        r#"UPDATE projects SET name = COALESCE($2, name), data = COALESCE($3, data), updated_at = NOW()
           WHERE id = $1 AND user_id = $4
           RETURNING id, name, data, created_at, updated_at"#,
    )
    .bind(id)
    .bind(body.name)
    .bind(body.data)
    .bind(user.id)
    .fetch_optional(state.db.pool())
    .await?;

    Ok(Json(project.ok_or(AppError::NotFound)?))
}

pub async fn delete(
    State(state): State<Arc<AppState>>,
    user: AuthUser,
    axum::extract::Path(id): axum::extract::Path<Uuid>,
) -> AppResult<axum::http::StatusCode> {
    let result = sqlx::query(r#"DELETE FROM projects WHERE id = $1 AND user_id = $2"#)
        .bind(id)
        .bind(user.id)
        .execute(state.db.pool())
        .await?;

    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(axum::http::StatusCode::NO_CONTENT)
}
