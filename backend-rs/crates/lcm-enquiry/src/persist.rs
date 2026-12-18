//! Full EnquiryWrite column persist (create/update/ingest commit).

use serde_json::Value;
use sqlx::{Postgres, Transaction};

pub fn jstr(v: &Value, key: &str) -> Option<String> {
    match v.get(key) {
        None => None,
        Some(x) if x.is_null() => Some(String::new()),
        Some(x) => x
            .as_str()
            .map(|s| s.trim().to_string())
            .or_else(|| Some(x.to_string())),
    }
}

fn jbool(v: &Value, key: &str) -> Option<bool> {
    match v.get(key) {
        None => None,
        Some(Value::Bool(b)) => Some(*b),
        Some(Value::String(s)) => match s.trim().to_lowercase().as_str() {
            "yes" | "true" | "1" => Some(true),
            "no" | "false" | "0" | "" => Some(false),
            _ => None,
        },
        Some(x) => x.as_i64().map(|n| n != 0),
    }
}

fn jf64(v: &Value, key: &str) -> Option<f64> {
    match v.get(key) {
        None | Some(Value::Null) => None,
        Some(x) => x
            .as_f64()
            .or_else(|| x.as_i64().map(|n| n as f64))
            .or_else(|| x.as_str().and_then(|s| s.trim().parse().ok())),
    }
}

fn ji32(v: &Value, key: &str) -> Option<i32> {
    jf64(v, key).map(|n| n as i32)
}

fn empty_to_none(s: Option<String>) -> Option<String> {
    s.filter(|x| !x.is_empty())
}

/// Update all enquiry columns present on `body`. Missing keys keep existing values (COALESCE).
pub async fn persist_enquiry_columns(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    id: &str,
    body: &Value,
) -> Result<(), sqlx::Error> {
    let inquiry_date = jstr(body, "inquiryDate").and_then(|s| {
        if s.is_empty() {
            None
        } else {
            chrono::NaiveDate::parse_from_str(&s, "%Y-%m-%d").ok()
        }
    });
    let commodity = jstr(body, "commodityDescription").or_else(|| jstr(body, "description"));

    sqlx::query(
        r#"UPDATE enquiries SET
            client_id = COALESCE($3, client_id),
            enquiry_id = COALESCE($4, enquiry_id),
            inquiry_date = COALESCE($5, inquiry_date),
            enquiry_template = COALESCE($6, enquiry_template),
            service_type_code = COALESCE($7, service_type_code),
            shipment_type_code = COALESCE($8, shipment_type_code),
            mode_type_code = COALESCE($9, mode_type_code),
            incoterm_code = COALESCE($10, incoterm_code),
            priority_code = COALESCE($11, priority_code),
            status_code = COALESCE($12, status_code),
            enquiry_source_code = COALESCE($13, enquiry_source_code),
            sales_channel = COALESCE($14, sales_channel),
            customer_company_name = COALESCE($15, customer_company_name),
            contact_person = COALESCE($16, contact_person),
            contact_email = COALESCE($17, contact_email),
            contact_phone = COALESCE($18, contact_phone),
            gst_tax_id = COALESCE($19, gst_tax_id),
            customer_type_code = COALESCE($20, customer_type_code),
            origin_country_code = COALESCE($21, origin_country_code),
            origin_state = COALESCE($22, origin_state),
            origin_city = COALESCE($23, origin_city),
            origin_port_code = COALESCE($24, origin_port_code),
            pickup_address = COALESCE($25, pickup_address),
            pickup_type_code = COALESCE($26, pickup_type_code),
            dest_country_code = COALESCE($27, dest_country_code),
            dest_state = COALESCE($28, dest_state),
            dest_city = COALESCE($29, dest_city),
            dest_port_code = COALESCE($30, dest_port_code),
            delivery_address = COALESCE($31, delivery_address),
            delivery_type_code = COALESCE($32, delivery_type_code),
            commodity_description = COALESCE($33, commodity_description),
            hs_code = COALESCE($34, hs_code),
            cargo_category_code = COALESCE($35, cargo_category_code),
            packaging_type_code = COALESCE($36, packaging_type_code),
            num_packages = COALESCE($37, num_packages),
            dim_length_cm = COALESCE($38, dim_length_cm),
            dim_width_cm = COALESCE($39, dim_width_cm),
            dim_height_cm = COALESCE($40, dim_height_cm),
            gross_weight_kg = COALESCE($41, gross_weight_kg),
            gross_weight_tons = COALESCE($42, gross_weight_tons),
            net_weight_kg = COALESCE($43, net_weight_kg),
            weight_per_package_kg = COALESCE($44, weight_per_package_kg),
            volume_cbm = COALESCE($45, volume_cbm),
            dimensions_description = COALESCE($46, dimensions_description),
            cargo_readiness = COALESCE($47, cargo_readiness),
            enquiry_remarks = COALESCE($48, enquiry_remarks),
            required_schedule = COALESCE($49, required_schedule),
            dangerous_goods = COALESCE($50, dangerous_goods),
            un_number = COALESCE($51, un_number),
            imo_class = COALESCE($52, imo_class),
            temp_control_required = COALESCE($53, temp_control_required),
            temp_range = COALESCE($54, temp_range),
            insurance_required = COALESCE($55, insurance_required),
            customs_clearance_origin = COALESCE($56, customs_clearance_origin),
            customs_clearance_destination = COALESCE($57, customs_clearance_destination),
            special_handling = COALESCE($58, special_handling),
            air_chargeable_weight_kg = COALESCE($59, air_chargeable_weight_kg),
            air_iata_code = COALESCE($60, air_iata_code),
            air_preferred_airline = COALESCE($61, air_preferred_airline),
            air_transit_time_req = COALESCE($62, air_transit_time_req),
            air_awb_type_code = COALESCE($63, air_awb_type_code),
            sea_container_type_code = COALESCE($64, sea_container_type_code),
            sea_container_count = COALESCE($65, sea_container_count),
            sea_load_type = COALESCE($66, sea_load_type),
            sea_shipping_line_preference = COALESCE($67, sea_shipping_line_preference),
            sea_free_days_required = COALESCE($68, sea_free_days_required),
            sea_port_cutoff_date = COALESCE($69, sea_port_cutoff_date),
            road_vehicle_type = COALESCE($70, road_vehicle_type),
            road_load_type = COALESCE($71, road_load_type),
            road_route_preference = COALESCE($72, road_route_preference),
            road_transit_days = COALESCE($73, road_transit_days),
            road_toll_permit_notes = COALESCE($74, road_toll_permit_notes),
            ready_date = COALESCE($75, ready_date),
            pickup_date = COALESCE($76, pickup_date),
            expected_delivery_date = COALESCE($77, expected_delivery_date),
            deadline_sla = COALESCE($78, deadline_sla),
            target_budget = COALESCE($79, target_budget),
            currency_code = COALESCE($80, currency_code),
            payment_terms = COALESCE($81, payment_terms),
            payment_collect_mode_code = COALESCE($82, payment_collect_mode_code),
            attach_has_invoice = COALESCE($83, attach_has_invoice),
            attach_has_packing_list = COALESCE($84, attach_has_packing_list),
            attach_has_msds = COALESCE($85, attach_has_msds),
            attach_other_notes = COALESCE($86, attach_other_notes),
            sales_person_assigned = COALESCE($87, sales_person_assigned),
            assigned_sales_user_id = COALESCE($88, assigned_sales_user_id),
            branch_location = COALESCE($89, branch_location),
            internal_notes = COALESCE($90, internal_notes),
            follow_up_date = COALESCE($91, follow_up_date),
            linked_quotation_id = COALESCE($92, linked_quotation_id),
            linked_booking_id = COALESCE($93, linked_booking_id),
            linked_shipment_id = COALESCE($94, linked_shipment_id),
            linked_invoice_id = COALESCE($95, linked_invoice_id),
            assigned_to = COALESCE($96, assigned_to),
            route_pol_text = COALESCE($97, route_pol_text),
            route_pod_text = COALESCE($98, route_pod_text),
            enquiry_valid_until = COALESCE($99, enquiry_valid_until),
            declared_value_usd = COALESCE($100, declared_value_usd),
            updated_at = NOW()
           WHERE id = $1 AND tenant_id = $2"#,
    )
    .bind(id)
    .bind(tenant_id)
    .bind(empty_to_none(jstr(body, "clientId")))
    .bind(empty_to_none(jstr(body, "enquiryId")))
    .bind(inquiry_date)
    .bind(empty_to_none(jstr(body, "enquiryTemplate")))
    .bind(empty_to_none(jstr(body, "serviceType")))
    .bind(empty_to_none(jstr(body, "shipmentType")))
    .bind(empty_to_none(jstr(body, "modeType")))
    .bind(empty_to_none(jstr(body, "incoterms")))
    .bind(empty_to_none(jstr(body, "priority")))
    .bind(empty_to_none(jstr(body, "status")))
    .bind(empty_to_none(jstr(body, "source")))
    .bind(empty_to_none(jstr(body, "salesChannel")))
    .bind(empty_to_none(jstr(body, "customerCompanyName")))
    .bind(empty_to_none(jstr(body, "contactPerson")))
    .bind(empty_to_none(jstr(body, "contactEmail")))
    .bind(empty_to_none(jstr(body, "contactPhone")))
    .bind(empty_to_none(jstr(body, "gstTaxId")))
    .bind(empty_to_none(jstr(body, "customerType")))
    .bind(empty_to_none(jstr(body, "originCountry")))
    .bind(empty_to_none(jstr(body, "originState")))
    .bind(empty_to_none(jstr(body, "originCity")))
    .bind(empty_to_none(jstr(body, "originPortCode")))
    .bind(empty_to_none(jstr(body, "pickupAddress")))
    .bind(empty_to_none(jstr(body, "pickupType")))
    .bind(empty_to_none(jstr(body, "destCountry")))
    .bind(empty_to_none(jstr(body, "destState")))
    .bind(empty_to_none(jstr(body, "destCity")))
    .bind(empty_to_none(jstr(body, "destPortCode")))
    .bind(empty_to_none(jstr(body, "deliveryAddress")))
    .bind(empty_to_none(jstr(body, "deliveryType")))
    .bind(empty_to_none(commodity))
    .bind(empty_to_none(jstr(body, "hsCode")))
    .bind(empty_to_none(jstr(body, "cargoCategory")))
    .bind(empty_to_none(jstr(body, "packagingType")))
    .bind(ji32(body, "numPackages"))
    .bind(jf64(body, "dimLengthCm"))
    .bind(jf64(body, "dimWidthCm"))
    .bind(jf64(body, "dimHeightCm"))
    .bind(jf64(body, "grossWeightKg"))
    .bind(jf64(body, "grossWeightTons"))
    .bind(jf64(body, "netWeightKg"))
    .bind(jf64(body, "weightPerPackageKg"))
    .bind(jf64(body, "volumeCbm"))
    .bind(empty_to_none(jstr(body, "dimensionsDescription")))
    .bind(empty_to_none(jstr(body, "cargoReadiness")))
    .bind(empty_to_none(jstr(body, "enquiryRemarks")))
    .bind(empty_to_none(jstr(body, "requiredSchedule")))
    .bind(jbool(body, "dangerousGoods"))
    .bind(empty_to_none(jstr(body, "unNumber")))
    .bind(empty_to_none(jstr(body, "imoClass")))
    .bind(jbool(body, "tempControlRequired"))
    .bind(empty_to_none(jstr(body, "tempRange")))
    .bind(jbool(body, "insuranceRequired"))
    .bind(jbool(body, "customsClearanceOrigin"))
    .bind(jbool(body, "customsClearanceDestination"))
    .bind(empty_to_none(jstr(body, "specialHandling")))
    .bind(jf64(body, "airChargeableWeightKg"))
    .bind(empty_to_none(jstr(body, "airIataCode")))
    .bind(empty_to_none(jstr(body, "airPreferredAirline")))
    .bind(empty_to_none(jstr(body, "airTransitTimeReq")))
    .bind(empty_to_none(jstr(body, "airAwbType")))
    .bind(empty_to_none(jstr(body, "seaContainerType")))
    .bind(ji32(body, "seaContainerCount"))
    .bind(empty_to_none(jstr(body, "seaLoadType")))
    .bind(empty_to_none(jstr(body, "seaShippingLinePreference")))
    .bind(empty_to_none(jstr(body, "seaFreeDaysRequired")))
    .bind(empty_to_none(jstr(body, "seaPortCutoffDate")))
    .bind(empty_to_none(jstr(body, "roadVehicleType")))
    .bind(empty_to_none(jstr(body, "roadLoadType")))
    .bind(empty_to_none(jstr(body, "roadRoutePreference")))
    .bind(ji32(body, "roadTransitDays"))
    .bind(empty_to_none(jstr(body, "roadTollPermitNotes")))
    .bind(empty_to_none(jstr(body, "readyDate")))
    .bind(empty_to_none(jstr(body, "pickupDate")))
    .bind(empty_to_none(jstr(body, "expectedDeliveryDate")))
    .bind(empty_to_none(jstr(body, "deadlineSla")))
    .bind(jf64(body, "targetBudget"))
    .bind(empty_to_none(jstr(body, "currency")))
    .bind(empty_to_none(jstr(body, "paymentTerms")))
    .bind(empty_to_none(jstr(body, "paymentCollectMode")))
    .bind(jbool(body, "attachHasInvoice"))
    .bind(jbool(body, "attachHasPackingList"))
    .bind(jbool(body, "attachHasMsds"))
    .bind(empty_to_none(jstr(body, "attachOtherNotes")))
    .bind(empty_to_none(jstr(body, "salesPersonAssigned")))
    .bind(empty_to_none(jstr(body, "assignedSalesUserId")))
    .bind(empty_to_none(jstr(body, "branchLocation")))
    .bind(empty_to_none(
        jstr(body, "internalNotes").or_else(|| jstr(body, "notes")),
    ))
    .bind(empty_to_none(jstr(body, "followUpDate")))
    .bind(empty_to_none(jstr(body, "linkedQuotationId")))
    .bind(empty_to_none(jstr(body, "linkedBookingId")))
    .bind(empty_to_none(jstr(body, "linkedShipmentId")))
    .bind(empty_to_none(jstr(body, "linkedInvoiceId")))
    .bind(empty_to_none(jstr(body, "assignedTo")))
    .bind(empty_to_none(jstr(body, "routePolText")))
    .bind(empty_to_none(jstr(body, "routePodText")))
    .bind(empty_to_none(jstr(body, "enquiryValidUntil")))
    .bind(jf64(body, "declaredValueUsd"))
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn persist_cargo_lines(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: &str,
    enquiry_id: &str,
    body: &Value,
) -> Result<(), sqlx::Error> {
    let Some(items) = body.get("cargoLines").and_then(|v| v.as_array()) else {
        return Ok(());
    };
    sqlx::query("DELETE FROM enquiry_cargo_lines WHERE enquiry_id = $1 AND tenant_id = $2")
        .bind(enquiry_id)
        .bind(tenant_id)
        .execute(&mut **tx)
        .await?;
    for (i, cl) in items.iter().enumerate() {
        let cid = jstr(cl, "id")
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("ecl_{}", uuid::Uuid::new_v4().simple()));
        let desc = jstr(cl, "description").unwrap_or_default();
        if desc.trim().is_empty()
            && jf64(cl, "quantity").is_none()
            && jf64(cl, "grossWeightKg").is_none()
        {
            continue;
        }
        let packaging = empty_to_none(jstr(cl, "packagingType"));
        sqlx::query(
            r#"INSERT INTO enquiry_cargo_lines (
                id, enquiry_id, position, description, packaging_type_code,
                quantity, gross_weight_kg, volume_cbm, dimensions_cm, tenant_id
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)"#,
        )
        .bind(&cid)
        .bind(enquiry_id)
        .bind(i as i32)
        .bind(empty_to_none(Some(desc)))
        .bind(packaging)
        .bind(jf64(cl, "quantity"))
        .bind(jf64(cl, "grossWeightKg"))
        .bind(jf64(cl, "volumeCbm"))
        .bind(empty_to_none(jstr(cl, "dimensionsCm")))
        .bind(tenant_id)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn jstr_null_and_empty() {
        let v = json!({"a": null, "b": "  hi ", "c": 3});
        assert_eq!(jstr(&v, "missing"), None);
        assert_eq!(jstr(&v, "a").as_deref(), Some(""));
        assert_eq!(jstr(&v, "b").as_deref(), Some("hi"));
        assert_eq!(jstr(&v, "c").as_deref(), Some("3"));
    }

    #[test]
    fn jbool_yes_no() {
        let v = json!({
            "y": "yes",
            "t": "true",
            "one": "1",
            "n": "no",
            "f": "false",
            "z": "0",
            "empty": "",
            "b": true,
            "num": 0
        });
        assert_eq!(jbool(&v, "y"), Some(true));
        assert_eq!(jbool(&v, "t"), Some(true));
        assert_eq!(jbool(&v, "one"), Some(true));
        assert_eq!(jbool(&v, "n"), Some(false));
        assert_eq!(jbool(&v, "f"), Some(false));
        assert_eq!(jbool(&v, "z"), Some(false));
        assert_eq!(jbool(&v, "empty"), Some(false));
        assert_eq!(jbool(&v, "b"), Some(true));
        assert_eq!(jbool(&v, "num"), Some(false));
        assert_eq!(jbool(&v, "missing"), None);
    }

    #[test]
    fn empty_string_maps_to_none() {
        assert_eq!(empty_to_none(None), None);
        assert_eq!(empty_to_none(Some(String::new())), None);
        assert_eq!(empty_to_none(Some("ok".into())).as_deref(), Some("ok"));
    }
}
