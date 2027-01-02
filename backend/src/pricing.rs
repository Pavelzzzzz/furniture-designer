//! Фаза 1: калькулятор сметы — чистая функция без обращения к БД.
//!
//! Сопоставление строк запроса с прайсом:
//! - материалы: по `article` (если задан) либо по точному совпадению `name`
//!   (case-insensitive, trim);
//! - фурнитура: по `category`;
//! - услуги: по имени услуги (cutting / edge_banding / boring).
//!
//! Все суммы пересчитываются в BYN по курсам из запроса (отсутствующие
//! валюты — курс 1.0). В каждом списке вариантов помечается лучший
//! (минимальная цена в BYN); при равенстве — первый encountered.

use crate::models::*;
use std::collections::HashMap;

/// Округление до копеек; нормализует -0.0 в +0.0 (иначе JSON отдаёт -0.0).
fn round2(x: f64) -> f64 {
    let r = (x * 100.0).round() / 100.0;
    if r == 0.0 {
        0.0
    } else {
        r
    }
}

fn normalize(s: &str) -> String {
    s.trim().to_lowercase()
}

/// Курс валюты к BYN; неизвестная валюта → 1.0.
fn rate_to_byn(rates: &HashMap<String, f64>, currency: &str) -> f64 {
    rates
        .get(currency)
        .copied()
        .filter(|r| *r > 0.0)
        .unwrap_or(1.0)
}

/// Собирает варианты цены для одной позиции и помечает лучший.
fn build_variants<T>(
    rows: &[T],
    matches: impl Fn(&T) -> bool,
    supplier_name: impl Fn(&str) -> String,
    price_of: impl Fn(&T) -> (f64, String, Option<String>, String),
    qty: f64,
    rates: &HashMap<String, f64>,
) -> Vec<PriceVariant>
where
    T: Clone,
{
    let mut variants: Vec<PriceVariant> = rows
        .iter()
        .filter(|r| matches(r))
        .map(|r| {
            let (price, currency, note, supplier_id) = price_of(r);
            let price_byn = price * rate_to_byn(rates, &currency);
            PriceVariant {
                supplier_name: supplier_name(&supplier_id),
                supplier_id,
                price,
                currency,
                price_byn: round2(price_byn),
                total: round2(price_byn * qty),
                is_best: false,
                note,
            }
        })
        .collect();

    // Лучший вариант — минимальная цена в BYN; при равенстве — первый.
    if let Some((best_idx, _)) = variants.iter().enumerate().min_by(|a, b| {
        a.1.price_byn
            .partial_cmp(&b.1.price_byn)
            .unwrap_or(std::cmp::Ordering::Equal)
    }) {
        variants[best_idx].is_best = true;
    }

    variants
}

/// Расчёт сметы по прайс-буку. Чистая функция: без I/O.
pub fn calculate_quote(req: &QuoteRequest, book: &PriceBook) -> QuoteResponse {
    let supplier_name = |id: &str| -> String {
        book.suppliers
            .iter()
            .find(|s| s.id == id)
            .map(|s| s.name.clone())
            .unwrap_or_else(|| id.to_string())
    };

    // === Материалы ===
    let materials: Vec<MaterialQuoteLine> = req
        .materials
        .iter()
        .map(|line| {
            let variants = build_variants(
                &book.material_prices,
                |p| {
                    let identity_ok = if let Some(article) = &line.article {
                        p.article.as_deref().map(normalize) == Some(normalize(article))
                    } else {
                        normalize(&p.name) == normalize(&line.name)
                    };
                    let thickness_ok = match line.thickness_mm {
                        Some(t) => (p.thickness_mm - t).abs() < 0.01,
                        None => true,
                    };
                    identity_ok && thickness_ok
                },
                supplier_name,
                |p| {
                    (
                        p.price,
                        p.currency.to_string(),
                        p.note.clone(),
                        p.supplier_id.clone(),
                    )
                },
                line.sheets,
                &req.rates,
            );
            let best_total = variants
                .iter()
                .filter(|v| v.is_best)
                .map(|v| v.total)
                .sum::<f64>();
            MaterialQuoteLine {
                name: line.name.clone(),
                article: line.article.clone(),
                sheets: line.sheets,
                variants,
                best_total: round2(best_total),
            }
        })
        .collect();

    // === Фурнитура ===
    let hardware: Vec<HardwareQuoteLine> = req
        .hardware
        .iter()
        .map(|line| {
            let article = line
                .article
                .as_deref()
                .map(str::trim)
                .filter(|a| !a.is_empty())
                .map(normalize);
            let variants = build_variants(
                &book.hardware_prices,
                |p| {
                    let category_ok = normalize(&p.category) == normalize(&line.category);
                    let model_ok = match &article {
                        Some(article) => {
                            p.article.as_deref().map(normalize).as_deref() == Some(article.as_str())
                        }
                        None => true,
                    };
                    category_ok && model_ok
                },
                supplier_name,
                |p| {
                    (
                        p.price,
                        p.currency.to_string(),
                        p.note.clone(),
                        p.supplier_id.clone(),
                    )
                },
                line.quantity,
                &req.rates,
            );
            let best_total = variants
                .iter()
                .filter(|v| v.is_best)
                .map(|v| v.total)
                .sum::<f64>();
            HardwareQuoteLine {
                category: line.category.clone(),
                quantity: line.quantity,
                variants,
                best_total: round2(best_total),
            }
        })
        .collect();

    // === Услуги ===
    let service_rows: Vec<(&str, f64, &str)> = vec![
        ("cutting", req.services.cutting_m2, "m2"),
        ("edge_banding", req.services.edge_banding_m, "m"),
        ("boring", req.services.boring_holes, "hole"),
    ];
    let services: Vec<ServiceQuoteLine> = service_rows
        .into_iter()
        .filter(|(_, qty, _)| *qty > 0.0)
        .map(|(service, qty, unit)| {
            let variants = build_variants(
                &book.service_rates,
                |p| normalize(&p.service) == service,
                supplier_name,
                |p| {
                    (
                        p.price,
                        p.currency.to_string(),
                        p.note.clone(),
                        p.supplier_id.clone(),
                    )
                },
                qty,
                &req.rates,
            );
            let best_total = variants
                .iter()
                .filter(|v| v.is_best)
                .map(|v| v.total)
                .sum::<f64>();
            ServiceQuoteLine {
                service: service.to_string(),
                quantity: qty,
                unit: unit.to_string(),
                variants,
                best_total: round2(best_total),
            }
        })
        .collect();

    let best_total = round2(
        materials
            .iter()
            .map(|l| l.best_total)
            .chain(hardware.iter().map(|l| l.best_total))
            .chain(services.iter().map(|l| l.best_total))
            .sum::<f64>(),
    );

    QuoteResponse {
        currency: "BYN".into(),
        materials,
        hardware,
        services,
        best_total,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn book() -> PriceBook {
        PriceBook {
            suppliers: vec![
                Supplier {
                    id: "egger".into(),
                    name: "EGGER".into(),
                    kind: "material".into(),
                    currency: Currency::EUR,
                    contact: None,
                    note: None,
                },
                Supplier {
                    id: "lamarty".into(),
                    name: "Lamarty".into(),
                    kind: "material".into(),
                    currency: Currency::BYN,
                    contact: None,
                    note: None,
                },
                Supplier {
                    id: "blum".into(),
                    name: "Blum".into(),
                    kind: "hardware".into(),
                    currency: Currency::EUR,
                    contact: None,
                    note: None,
                },
                Supplier {
                    id: "gtv".into(),
                    name: "GTV".into(),
                    kind: "hardware".into(),
                    currency: Currency::BYN,
                    contact: None,
                    note: None,
                },
                Supplier {
                    id: "proraspil".into(),
                    name: "Прораспил".into(),
                    kind: "service".into(),
                    currency: Currency::BYN,
                    contact: None,
                    note: None,
                },
                Supplier {
                    id: "mebelkoff".into(),
                    name: "Мебелькофф".into(),
                    kind: "service".into(),
                    currency: Currency::BYN,
                    contact: None,
                    note: None,
                },
            ],
            material_prices: vec![
                MaterialPrice {
                    id: 1,
                    supplier_id: "egger".into(),
                    article: Some("W980".into()),
                    name: "ЛДСП EGGER 16мм W980 Белый".into(),
                    material_type: "ldsp".into(),
                    thickness_mm: 16.0,
                    price: 100.0, // EUR
                    currency: Currency::EUR,
                    unit: "sheet".into(),
                    note: None,
                },
                MaterialPrice {
                    id: 2,
                    supplier_id: "lamarty".into(),
                    article: None,
                    name: "ЛДСП EGGER 16мм W980 Белый".into(),
                    material_type: "ldsp".into(),
                    thickness_mm: 16.0,
                    price: 280.0, // BYN
                    currency: Currency::BYN,
                    unit: "sheet".into(),
                    note: None,
                },
            ],
            hardware_prices: vec![
                HardwarePrice {
                    id: 1,
                    supplier_id: "blum".into(),
                    article: Some("blum-hinge".into()),
                    name: "Петля Blum".into(),
                    category: "hinge".into(),
                    price: 10.0, // EUR
                    currency: Currency::EUR,
                    unit: "piece".into(),
                    note: None,
                },
                HardwarePrice {
                    id: 2,
                    supplier_id: "gtv".into(),
                    article: Some("gtv-hinge".into()),
                    name: "Петля GTV".into(),
                    category: "hinge".into(),
                    price: 15.0, // BYN
                    currency: Currency::BYN,
                    unit: "piece".into(),
                    note: None,
                },
            ],
            service_rates: vec![
                ServiceRate {
                    id: 1,
                    supplier_id: "proraspil".into(),
                    service: "cutting".into(),
                    unit: "m2".into(),
                    price: 0.9,
                    currency: Currency::BYN,
                    note: None,
                },
                ServiceRate {
                    id: 2,
                    supplier_id: "mebelkoff".into(),
                    service: "cutting".into(),
                    unit: "m2".into(),
                    price: 0.6,
                    currency: Currency::BYN,
                    note: None,
                },
            ],
        }
    }

    #[test]
    fn material_matched_by_article_and_converted() {
        let req = QuoteRequest {
            materials: vec![QuoteMaterialLine {
                article: Some("w980".into()),
                name: "любое".into(),
                thickness_mm: None,
                sheets: 3.0,
            }],
            hardware: vec![],
            services: QuoteServiceLines::default(),
            rates: [("EUR".to_string(), 3.35)].into_iter().collect(),
        };
        let resp = calculate_quote(&req, &book());
        assert_eq!(resp.materials.len(), 1);
        let line = &resp.materials[0];
        // EGGER: 100 EUR * 3.35 = 335 BYN за лист, 3 листа = 1005
        assert_eq!(line.variants.len(), 1);
        assert_eq!(line.variants[0].price_byn, 335.0);
        assert_eq!(line.best_total, 1005.0);
        assert!(line.variants[0].is_best);
    }

    #[test]
    fn material_matched_by_name_when_no_article() {
        let req = QuoteRequest {
            materials: vec![QuoteMaterialLine {
                article: None,
                name: "лдсп egger 16мм w980 белый".into(),
                thickness_mm: None,
                sheets: 1.0,
            }],
            hardware: vec![],
            services: QuoteServiceLines::default(),
            rates: [("EUR".to_string(), 3.35)].into_iter().collect(),
        };
        let resp = calculate_quote(&req, &book());
        let line = &resp.materials[0];
        // Оба варианта: EGGER 335 BYN, Lamarty 280 BYN → лучший Lamarty
        assert_eq!(line.variants.len(), 2);
        assert_eq!(line.best_total, 280.0);
        let best = line.variants.iter().find(|v| v.is_best).unwrap();
        assert_eq!(best.supplier_id, "lamarty");
    }

    #[test]
    fn countertop_article_matches_suppliers_and_thickness() {
        let mut b = book();
        b.material_prices.push(MaterialPrice {
            id: 30,
            supplier_id: "egger".into(),
            article: Some("TOP-PF-WHITE-38".into()),
            name: "Столешница постформинг 38мм белая".into(),
            material_type: "countertop".into(),
            thickness_mm: 38.0,
            price: 70.0,
            currency: Currency::EUR,
            unit: "sheet".into(),
            note: None,
        });
        b.material_prices.push(MaterialPrice {
            id: 31,
            supplier_id: "lamarty".into(),
            article: Some("TOP-PF-WHITE-38".into()),
            name: "Столешница постформинг 38мм белая".into(),
            material_type: "countertop".into(),
            thickness_mm: 38.0,
            price: 235.0,
            currency: Currency::BYN,
            unit: "sheet".into(),
            note: None,
        });
        // Другая толщина не должна попадать в предложения 38 мм.
        b.material_prices.push(MaterialPrice {
            id: 32,
            supplier_id: "lamarty".into(),
            article: Some("TOP-PF-WHITE-38".into()),
            name: "Столешница постформинг 38мм белая".into(),
            material_type: "countertop".into(),
            thickness_mm: 20.0,
            price: 100.0,
            currency: Currency::BYN,
            unit: "sheet".into(),
            note: None,
        });
        let req = QuoteRequest {
            materials: vec![QuoteMaterialLine {
                article: Some("TOP-PF-WHITE-38".into()),
                name: "Столешница постформинг 38мм белая".into(),
                thickness_mm: Some(38.0),
                sheets: 2.0,
            }],
            hardware: vec![],
            services: QuoteServiceLines::default(),
            rates: [("EUR".to_string(), 3.35)].into_iter().collect(),
        };
        let resp = calculate_quote(&req, &b);
        let line = &resp.materials[0];
        assert_eq!(line.variants.len(), 2);
        let egger = line
            .variants
            .iter()
            .find(|v| v.supplier_id == "egger")
            .unwrap();
        let lamarty = line
            .variants
            .iter()
            .find(|v| v.supplier_id == "lamarty")
            .unwrap();
        assert_eq!(egger.total, 469.0);
        assert_eq!(lamarty.total, 470.0);
        assert!(egger.is_best && !lamarty.is_best);
        assert_eq!(line.best_total, 469.0);
    }

    #[test]
    fn hardware_best_variant_chosen() {
        let req = QuoteRequest {
            materials: vec![],
            hardware: vec![QuoteHardwareLine {
                category: "hinge".into(),
                article: None,
                quantity: 20.0,
            }],
            services: QuoteServiceLines::default(),
            rates: [("EUR".to_string(), 3.35)].into_iter().collect(),
        };
        let resp = calculate_quote(&req, &book());
        let line = &resp.hardware[0];
        // Blum 10 EUR*3.35 = 33.5 BYN > GTV 15 BYN → лучший GTV
        assert_eq!(line.variants.len(), 2);
        assert_eq!(line.best_total, 300.0); // 20 * 15
        let best = line.variants.iter().find(|v| v.is_best).unwrap();
        assert_eq!(best.supplier_id, "gtv");
    }

    #[test]
    fn hardware_article_limits_variants_to_selected_model() {
        let req = QuoteRequest {
            materials: vec![],
            hardware: vec![QuoteHardwareLine {
                category: "hinge".into(),
                article: Some(" GTV-HINGE ".into()),
                quantity: 4.0,
            }],
            services: QuoteServiceLines::default(),
            rates: [("EUR".to_string(), 3.35)].into_iter().collect(),
        };
        let resp = calculate_quote(&req, &book());
        let line = &resp.hardware[0];
        assert_eq!(line.variants.len(), 1);
        assert_eq!(line.variants[0].supplier_id, "gtv");
        assert_eq!(line.best_total, 60.0); // 4 × 15 BYN
    }

    #[test]
    fn services_only_positive_quantities() {
        let req = QuoteRequest {
            materials: vec![],
            hardware: vec![],
            services: QuoteServiceLines {
                cutting_m2: 4.2,
                edge_banding_m: 0.0,
                boring_holes: 0.0,
            },
            rates: HashMap::new(),
        };
        let resp = calculate_quote(&req, &book());
        assert_eq!(resp.services.len(), 1);
        assert_eq!(resp.services[0].service, "cutting");
        // Лучшая ставка 0.6 BYN/м² * 4.2 = 2.52
        assert_eq!(resp.services[0].best_total, 2.52);
        assert_eq!(resp.best_total, 2.52);
    }

    #[test]
    fn unknown_currency_defaults_to_rate_1() {
        let req = QuoteRequest {
            materials: vec![QuoteMaterialLine {
                article: Some("W980".into()),
                name: String::new(),
                thickness_mm: None,
                sheets: 1.0,
            }],
            hardware: vec![],
            services: QuoteServiceLines::default(),
            rates: HashMap::new(),
        };
        let resp = calculate_quote(&req, &book());
        // EUR не задан в курсах → курс 1.0, цена 100
        assert_eq!(resp.materials[0].best_total, 100.0);
    }

    #[test]
    fn appliance_category_picks_best_store() {
        let mut b = book();
        b.suppliers.push(Supplier {
            id: "5element".into(),
            name: "5element.by".into(),
            kind: "hardware".into(),
            currency: Currency::BYN,
            contact: None,
            note: None,
        });
        b.suppliers.push(Supplier {
            id: "21vek".into(),
            name: "21vek.by".into(),
            kind: "hardware".into(),
            currency: Currency::BYN,
            contact: None,
            note: None,
        });
        b.hardware_prices.push(HardwarePrice {
            id: 10,
            supplier_id: "5element".into(),
            article: Some("HBF014BR0M".into()),
            name: "Духовой шкаф Bosch Serie 4 HBF014BR0M".into(),
            category: "appliance:bosch-hbf014br0m".into(),
            price: 1399.0,
            currency: Currency::BYN,
            unit: "piece".into(),
            note: None,
        });
        b.hardware_prices.push(HardwarePrice {
            id: 11,
            supplier_id: "21vek".into(),
            article: Some("HBF014BR0M".into()),
            name: "Духовой шкаф Bosch Serie 4 HBF014BR0M".into(),
            category: "appliance:bosch-hbf014br0m".into(),
            price: 1299.0,
            currency: Currency::BYN,
            unit: "piece".into(),
            note: None,
        });
        let req = QuoteRequest {
            materials: vec![],
            hardware: vec![QuoteHardwareLine {
                category: "appliance:bosch-hbf014br0m".into(),
                article: None,
                quantity: 1.0,
            }],
            services: QuoteServiceLines::default(),
            rates: HashMap::new(),
        };
        let resp = calculate_quote(&req, &b);
        let line = &resp.hardware[0];
        assert_eq!(line.best_total, 1299.0);
        let best = line.variants.iter().find(|v| v.is_best).unwrap();
        assert_eq!(best.supplier_name, "21vek.by");
    }

    #[test]
    fn unmatched_lines_have_zero_total() {
        let req = QuoteRequest {
            materials: vec![QuoteMaterialLine {
                article: Some(" nonexistent".into()),
                name: "Чего-то нет".into(),
                thickness_mm: None,
                sheets: 5.0,
            }],
            hardware: vec![],
            services: QuoteServiceLines::default(),
            rates: HashMap::new(),
        };
        let resp = calculate_quote(&req, &book());
        assert!(resp.materials[0].variants.is_empty());
        assert_eq!(resp.materials[0].best_total, 0.0);
        // Регрессия: пустая сумма f64 в Rust даёт -0.0; round2 нормализует знак.
        assert!(!resp.materials[0].best_total.is_sign_negative());
        assert!(!resp.best_total.is_sign_negative());
        let json = serde_json::to_string(&resp).unwrap();
        assert!(!json.contains("-0"), "JSON не должен содержать -0: {json}");
    }
}
