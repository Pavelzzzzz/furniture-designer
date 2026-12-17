use crate::{error::AppResult, models::*, AppState};
use axum::extract::State;
use axum::Json;
use std::sync::Arc;

pub async fn nest(
    State(_state): State<Arc<AppState>>,
    Json(body): Json<NestRequest>,
) -> AppResult<Json<NestResponse>> {
    // Simple guillotine nesting (same as frontend)
    let mut expanded: Vec<(u32, u32, String)> = Vec::new();
    for p in &body.parts {
        for _ in 0..p.quantity {
            expanded.push((p.width, p.height, p.name.clone()));
        }
    }

    // Sort by height desc
    expanded.sort_by_key(|a| std::cmp::Reverse(a.1));

    let mut sheets = 0u32;
    let mut current_x = 0u32;
    let mut current_y = 0u32;
    let mut shelf_height = 0u32;
    let mut current_sheet_used = 0u32;

    for (w, h, _) in &expanded {
        let (mut w, mut h) = (*w, *h);
        if body.allow_rotation && w > h {
            std::mem::swap(&mut w, &mut h);
        }

        if current_x + w > body.sheet_width {
            current_x = 0;
            current_y += shelf_height + body.kerf;
            shelf_height = 0;
        }

        if current_y + h > body.sheet_height {
            sheets += 1;
            current_x = 0;
            current_y = 0;
            shelf_height = 0;
            current_sheet_used = 0;
        }

        if current_sheet_used == 0 {
            // new sheet started
        }

        current_x += w + body.kerf;
        shelf_height = shelf_height.max(h);
        current_sheet_used += w * h;
    }

    if current_sheet_used > 0 || sheets == 0 {
        sheets += 1;
    }

    let total_part_area: u32 = expanded.iter().map(|(w, h, _)| w * h).sum();
    let total_sheet_area = sheets * body.sheet_width * body.sheet_height;
    let utilization = if total_sheet_area > 0 {
        total_part_area as f64 / total_sheet_area as f64 * 100.0
    } else {
        0.0
    };

    Ok(Json(NestResponse {
        sheets,
        utilization,
        algorithm: body.algorithm,
    }))
}
