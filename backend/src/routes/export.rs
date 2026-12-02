use axum::extract::{State, Path};
use std::sync::Arc;
use crate::{AppState, error::AppResult};

pub async fn export(
    State(_state): State<Arc<AppState>>,
    Path(format): Path<String>,
) -> AppResult<String> {
    match format.as_str() {
        "csv" => Ok("id;name;width;height;quantity\n".into()),
        "dxf" => Ok("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n".into()),
        "json" => Ok("{\"parts\":[]}".into()),
        _ => Err(crate::error::AppError::BadRequest(format!("Unknown format: {}", format))),
    }
}