use axum::extract::State;
use axum::Json;
use uuid::Uuid;
use std::sync::Arc;
use crate::{AppState, error::AppResult, models::*};

pub async fn list(
    State(state): State<Arc<AppState>>,
) -> AppResult<Json<Vec<Project>>> {
    let projects: Vec<Project> = sqlx::query_as(
        r#"SELECT id, name, data, created_at, updated_at FROM projects ORDER BY updated_at DESC"#
    )
    .fetch_all(state.db.pool())
    .await?;

    Ok(Json(projects))
}

pub async fn get(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<Uuid>,
) -> AppResult<Json<Project>> {
    let project: Option<Project> = sqlx::query_as(
        r#"SELECT id, name, data, created_at, updated_at FROM projects WHERE id = $1"#,
    )
    .bind(id)
    .fetch_optional(state.db.pool())
    .await?;

    Ok(Json(project.ok_or(crate::error::AppError::NotFound)?))
}

pub async fn create(
    State(state): State<Arc<AppState>>,
    Json(body): Json<CreateProject>,
) -> AppResult<Json<Project>> {
    let project: Project = sqlx::query_as(
        r#"INSERT INTO projects (name, data) VALUES ($1, $2) RETURNING id, name, data, created_at, updated_at"#,
    )
    .bind(body.name)
    .bind(body.data)
    .fetch_one(state.db.pool())
    .await?;

    Ok(Json(project))
}

pub async fn update(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<Uuid>,
    Json(body): Json<UpdateProject>,
) -> AppResult<Json<Project>> {
    let project: Option<Project> = sqlx::query_as(
        r#"UPDATE projects SET name = COALESCE($2, name), data = COALESCE($3, data), updated_at = NOW() WHERE id = $1 RETURNING id, name, data, created_at, updated_at"#,
    )
    .bind(id)
    .bind(body.name)
    .bind(body.data)
    .fetch_optional(state.db.pool())
    .await?;

    Ok(Json(project.ok_or(crate::error::AppError::NotFound)?))
}

pub async fn delete(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<Uuid>,
) -> AppResult<axum::http::StatusCode> {
    sqlx::query(r#"DELETE FROM projects WHERE id = $1"#)
        .bind(id)
        .execute(state.db.pool())
        .await?;

    Ok(axum::http::StatusCode::NO_CONTENT)
}