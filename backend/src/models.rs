use serde::{Deserialize, Serialize};
use uuid::Uuid;
use chrono::{DateTime, Utc};

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Project {
    pub id: Uuid,
    pub name: String,
    pub data: serde_json::Value,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct CreateProject {
    pub name: String,
    pub data: serde_json::Value,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProject {
    pub name: Option<String>,
    pub data: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
pub struct NestRequest {
    pub parts: Vec<Part>,
    pub sheet_width: u32,
    pub sheet_height: u32,
    pub kerf: u32,
    pub algorithm: String,
    pub allow_rotation: bool,
}

#[derive(Debug, Deserialize)]
pub struct Part {
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub quantity: u32,
}

#[derive(Debug, Serialize)]
pub struct NestResponse {
    pub sheets: u32,
    pub utilization: f64,
    pub algorithm: String,
}