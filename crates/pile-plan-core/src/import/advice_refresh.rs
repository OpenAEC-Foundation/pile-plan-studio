use super::advice::AdviceAnalysis;
use super::advice_merge::{merge_advice_values, SourcedCapacity};
use super::*;
use crate::{
    try_pile_tip_level_mm, PilePlanProject, ProjectBearingCapacity, ProjectImportLogEntry,
};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

pub(crate) type CapacityKey = (u32, u32, i64, crate::ResistanceDirection, Option<u32>);
pub(super) fn capacity_key(value: &ProjectBearingCapacity) -> CapacityKey {
    (
        value.cpt_id,
        value.pile_size_mm,
        try_pile_tip_level_mm(value.pile_tip_level_m).expect("validated capacity tip"),
        value.direction,
        value.pile_count,
    )
}
struct StoredGroup {
    id: String,
    keys: BTreeSet<CapacityKey>,
    logs: Vec<ProjectImportLogEntry>,
    legacy: bool,
}
pub(crate) fn read_keys(log: &ProjectImportLogEntry) -> Option<Vec<CapacityKey>> {
    let text = log.profile_details.get("capacity_keys")?;
    serde_json::from_str(text).ok().or_else(|| {
        serde_json::from_str::<Vec<(u32,u32,i64,crate::ResistanceDirection)>>(text).ok()
            .map(|keys|keys.into_iter().map(|(c,s,t,d)|(c,s,t,d,None)).collect())
    }).or_else(|| {
        serde_json::from_str::<Vec<(u32, u32, i64)>>(text)
            .ok()
            .map(|keys| {
                keys.into_iter()
                    .map(|(c, s, t)| (c, s, t, crate::ResistanceDirection::Compression, None))
                    .collect()
            })
    })
}
fn groups(project: &PilePlanProject) -> Vec<StoredGroup> {
    let logs: Vec<_> = project
        .import_log
        .iter()
        .filter(|l| {
            l.source_role == Some(ImportRole::BearingCapacities)
                || (l.source_role.is_none() && l.mapped_columns.values().any(|v| v == "frd_kn"))
        })
        .cloned()
        .collect();
    if logs.is_empty() && project.inputs.bearing_capacities.is_empty() {
        return vec![];
    }
    let mut grouped: BTreeMap<String, StoredGroup> = BTreeMap::new();
    let mut complete = !logs.is_empty();
    for log in &logs {
        if let (Some(id), Some(keys)) = (log.profile_details.get("advice_id"), read_keys(log)) {
            let group = grouped.entry(id.clone()).or_insert_with(|| StoredGroup {
                id: id.clone(),
                keys: Default::default(),
                logs: vec![],
                legacy: false,
            });
            group.keys.extend(keys);
            group.logs.push(log.clone());
        } else {
            complete = false;
        }
    }
    let owned: BTreeSet<_> = grouped
        .values()
        .flat_map(|g| g.keys.iter().copied())
        .collect();
    complete &= project
        .inputs
        .bearing_capacities
        .iter()
        .all(|c| owned.contains(&capacity_key(c)));
    if complete {
        return grouped.into_values().collect();
    }
    let mut logs = logs;
    if logs.is_empty() {
        logs.push(ProjectImportLogEntry {
            source_file: String::new(),
            imported_at: None,
            sheet_name: None,
            mapped_columns: Default::default(),
            warnings: vec![],
            source_role: Some(ImportRole::BearingCapacities),
            source_format: None,
            schema_version: None,
            source_profile: None,
            profile_details: Default::default(),
        });
    }
    vec![StoredGroup {
        id: "legacy-advice".into(),
        keys: project
            .inputs
            .bearing_capacities
            .iter()
            .map(capacity_key)
            .collect(),
        logs,
        legacy: true,
    }]
}
pub(super) fn remap_advice_ownership(
    logs: &mut [ProjectImportLogEntry],
    mapping: &HashMap<u32, u32>,
) {
    for log in logs {
        if let Some(keys) = read_keys(log) {
            let keys: Vec<_> = keys
                .into_iter()
                .filter_map(|(c, s, t, d, count)| mapping.get(&c).map(|id| (*id, s, t, d, count)))
                .collect();
            log.profile_details.insert(
                "capacity_keys".into(),
                serde_json::to_string(&keys).unwrap(),
            );
        }
    }
}
pub fn stored_advice_sources(project: &PilePlanProject) -> Vec<StoredAdviceSource> {
    let current: HashSet<_> = project
        .inputs
        .bearing_capacities
        .iter()
        .map(capacity_key)
        .collect();
    groups(project)
        .into_iter()
        .map(|g| StoredAdviceSource {
            id: g.id,
            file_names: g
                .logs
                .iter()
                .map(|l| l.source_file.clone())
                .filter(|s| !s.is_empty())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect(),
            sheet_names: g
                .logs
                .iter()
                .filter_map(|l| l.sheet_name.clone())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect(),
            item_count: g.keys.iter().filter(|k| current.contains(k)).count(),
            combined_legacy: g.legacy,
        })
        .collect()
}
pub(super) fn combine_advice_refresh(
    current: &PilePlanProject,
    sources: &[ImportSource],
    mut new: AdviceAnalysis,
    mapping: &HashMap<u32, u32>,
) -> Result<AdviceAnalysis, ImportError> {
    let supplied: Vec<_> = sources
        .iter()
        .filter(|s| {
            s.role == ImportRole::BearingCapacities
                && !(s.format == SourceFormat::Xlsx
                    && s.profile_options
                        .advice_sheets
                        .as_ref()
                        .is_some_and(Vec::is_empty))
        })
        .collect();
    let legacy = supplied
        .iter()
        .filter(|s| s.advice_operation.is_none())
        .count();
    if legacy == supplied.len() {
        return Ok(new);
    }
    if legacy > 0 {
        return Err(ImportError::Validation(
            "Do not combine legacy advice replacement with explicit advice operations".into(),
        ));
    }
    let stored = groups(current);
    let ids: HashSet<_> = stored.iter().map(|g| g.id.clone()).collect();
    let mut replaced = HashSet::new();
    let mut replacement_directions = HashMap::<String, HashSet<crate::ResistanceDirection>>::new();
    for source in supplied {
        if let Some(AdviceImportOperation::Replace { advice_id }) = &source.advice_operation {
            let source_id = source.source_id.clone().unwrap_or_else(|| format!("legacy-source-{}", sources.iter().position(|s|std::ptr::eq(s,source)).unwrap()));
            let directions = new.sourced_values.iter().filter(|v|v.location.source_id==source_id)
                .map(|v|v.capacity.direction).collect();
            replacement_directions.insert(advice_id.clone(), directions);
            if !ids.contains(advice_id) || !replaced.insert(advice_id.clone()) {
                return Err(ImportError::Validation(
                    "Unknown or duplicate advice replacement target".into(),
                ));
            }
        }
    }
    // These are durable project provenance IDs, independent of transient request IDs.
    let mut used = ids;
    let mut replacements = HashMap::new();
    let mut counter = 0;
    for log in &mut new.logs {
        let provisional = log.profile_details.get("advice_id").unwrap().clone();
        let id = replacements
            .entry(provisional)
            .or_insert_with(|| loop {
                let id = format!("advice-source-{counter}");
                counter += 1;
                if used.insert(id.clone()) {
                    break id;
                }
            })
            .clone();
        log.profile_details.insert("advice_id".into(), id);
    }
    let mut values = new.sourced_values.clone();
    let mut retained_logs = Vec::new();
    for mut group in stored {
        if let Some(directions) = replacement_directions.get(&group.id) {
            group.keys.retain(|key| !directions.contains(&key.3));
        }
        if group.keys.is_empty() {
            continue;
        }
        for value in current
            .inputs
            .bearing_capacities
            .iter()
            .filter(|c| group.keys.contains(&capacity_key(c)))
        {
            if let Some(id) = mapping.get(&value.cpt_id) {
                let mut value = value.clone();
                value.cpt_id = *id;
                values.push(SourcedCapacity {
                    capacity: value,
                    location: AdviceValueLocation {
                        source_id: format!("stored:{}", group.id),
                        file_name: group.logs[0].source_file.clone(),
                        sheet_name: None,
                        row: None,
                        column: None,
                    },
                });
            }
        }
        for (index, mut log) in group.logs.into_iter().enumerate() {
            let old_keys = if group.legacy {
                if index == 0 {
                    group.keys.iter().copied().collect()
                } else {
                    vec![]
                }
            } else {
                read_keys(&log)
                    .unwrap()
                    .into_iter()
                    .filter(|key| group.keys.contains(key))
                    .collect()
            };
            let keys: Vec<_> = old_keys
                .into_iter()
                .filter_map(|(c, s, t, d, count)| mapping.get(&c).map(|id| (*id, s, t, d, count)))
                .collect();
            log.profile_details
                .insert("advice_id".into(), group.id.clone());
            log.profile_details.insert(
                "capacity_keys".into(),
                serde_json::to_string(&keys).unwrap(),
            );
            retained_logs.push(log);
        }
    }
    let merged = merge_advice_values(&values)?;
    if !merged.conflicts.is_empty() {
        let mut d = super::pipeline::error_diagnostic(
            ImportDiagnosticCode::ConflictingBearingCapacities,
            "Selected advice conflicts with retained project advice".into(),
        );
        d.count = merged.conflicts.len();
        return Err(ImportError::Advice(SourceImportFailure {
            message: d.fallback_message.clone(),
            diagnostics: vec![d],
            unique_value_count: merged.unique_values.len() + merged.conflicts.len(),
            exact_duplicate_count: merged.exact_duplicate_count,
            conflicts: merged.conflicts,
            overlapping_advice_source_ids: merged.overlapping_source_ids.into_iter().collect(),
        }));
    }
    retained_logs.extend(new.logs);
    new.logs = retained_logs;
    new.values = merged.unique_values;
    new.exact_duplicate_count = merged.exact_duplicate_count;
    new.sourced_values = values;
    new.overlapping_source_ids = merged.overlapping_source_ids.into_iter().collect();
    Ok(new)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn csv(role: ImportRole, name: &str, text: &str) -> ImportSource {
        ImportSource {
            advice_operation: None,
            source_id: None,
            role,
            profile: ImportProfile::StandardTable,
            profile_options: Default::default(),
            file_name: name.into(),
            format: SourceFormat::Csv,
            bytes: text.as_bytes().to_vec(),
        }
    }
    fn project() -> PilePlanProject {
        super::super::import_project_from_sources(
            "Test",
            &[
                csv(ImportRole::LoadPoints, "loads.csv", "1,0,0,100"),
                csv(ImportRole::Cpts, "cpts.csv", "1,0,0"),
                csv(ImportRole::BearingCapacities, "a.csv", "1,-15,290,500"),
                csv(ImportRole::BearingCapacities, "b.csv", "1,-18,290,600"),
            ],
            Some(0.),
            "EUR",
        )
        .unwrap()
    }
    #[test]
    fn replacing_tension_preserves_compression_even_in_a_combined_owned_source() {
        let mut source = csv(
            ImportRole::BearingCapacities,
            "both.csv",
            "1,-15,290,500,80",
        );
        source.profile_options.tension_column = Some(5);
        let current = super::super::import_project_from_sources(
            "T",
            &[
                csv(ImportRole::LoadPoints, "loads.csv", "1,0,0,100"),
                csv(ImportRole::Cpts, "cpts.csv", "1,0,0"),
                source,
            ],
            Some(0.),
            "EUR",
        )
        .unwrap();
        let mut replacement = csv(ImportRole::BearingCapacities, "tension.csv", "1,-15,290,90");
        replacement.profile_options.resistance_direction = crate::ResistanceDirection::Tension;
        replacement.advice_operation = Some(AdviceImportOperation::Replace {
            advice_id: stored_advice_sources(&current)[0].id.clone(),
        });
        let refreshed =
            super::super::refresh_project_from_profiled_sources(&current, &[replacement]).unwrap();
        assert_eq!(refreshed.inputs.bearing_capacities.len(), 2);
        assert!(refreshed
            .inputs
            .bearing_capacities
            .iter()
            .any(|r| r.direction == crate::ResistanceDirection::Compression && r.frd_kn == 500.));
        assert!(refreshed
            .inputs
            .bearing_capacities
            .iter()
            .any(|r| r.direction == crate::ResistanceDirection::Tension && r.frd_kn == 90.));
        assert!(stored_advice_sources(
            &crate::read_ifcpp_str(&crate::write_ifcpp_string(&refreshed).unwrap()).unwrap()
        )
        .iter()
        .all(|s| !s.combined_legacy));
    }
    #[test]
    fn adding_advice_preserves_existing_values_and_sources() {
        let current = project();
        let mut extra = csv(ImportRole::BearingCapacities, "c.csv", "1,-20,290,700");
        extra.advice_operation = Some(AdviceImportOperation::Append);
        let refreshed =
            super::super::refresh_project_from_profiled_sources(&current, &[extra]).unwrap();
        assert_eq!(refreshed.inputs.bearing_capacities.len(), 3);
        assert_eq!(stored_advice_sources(&refreshed).len(), 3);
        assert_eq!(current.inputs.bearing_capacities.len(), 2);
    }
    #[test]
    fn replacing_one_advice_preserves_the_other_source() {
        let current = project();
        let old = stored_advice_sources(&current)
            .into_iter()
            .find(|s| s.file_names == vec!["a.csv"])
            .unwrap();
        let mut replacement = csv(ImportRole::BearingCapacities, "new-a.csv", "1,-16,290,550");
        replacement.advice_operation = Some(AdviceImportOperation::Replace { advice_id: old.id });
        let refreshed =
            super::super::refresh_project_from_profiled_sources(&current, &[replacement]).unwrap();
        assert_eq!(refreshed.inputs.bearing_capacities.len(), 2);
        assert!(refreshed
            .inputs
            .bearing_capacities
            .iter()
            .any(|c| c.pile_tip_level_m == -18.));
        assert!(!refreshed
            .inputs
            .bearing_capacities
            .iter()
            .any(|c| c.pile_tip_level_m == -15.));
    }
    #[test]
    fn appended_conflicts_block_and_legacy_projects_remain_replaceable() {
        let current = project();
        let mut extra = csv(ImportRole::BearingCapacities, "bad.csv", "1,-15,290,700");
        extra.advice_operation = Some(AdviceImportOperation::Append);
        assert_eq!(
            super::super::refresh_project_from_profiled_sources(&current, &[extra])
                .unwrap_err()
                .to_source_import_failure()
                .conflicts
                .len(),
            1
        );
        let mut legacy = current.clone();
        for log in &mut legacy.import_log {
            log.profile_details.clear();
        }
        let sources = stored_advice_sources(&legacy);
        assert_eq!(sources.len(), 1);
        assert!(sources[0].combined_legacy);
        let mut replacement = csv(
            ImportRole::BearingCapacities,
            "replacement.csv",
            "1,-20,290,800",
        );
        replacement.advice_operation = Some(AdviceImportOperation::Replace {
            advice_id: sources[0].id.clone(),
        });
        assert_eq!(
            super::super::refresh_project_from_profiled_sources(&legacy, &[replacement])
                .unwrap()
                .inputs
                .bearing_capacities
                .len(),
            1
        );
    }
    #[test]
    fn source_ownership_survives_cpt_remapping_and_ifcpp_roundtrip() {
        let current = project();
        let refreshed = super::super::refresh_project_from_profiled_sources(
            &current,
            &[csv(ImportRole::Cpts, "new-cpts.csv", "7,1000,0\n1,0,0")],
        )
        .unwrap();
        let text = crate::write_ifcpp_string(&refreshed).unwrap();
        let reopened = crate::read_ifcpp_str(&text).unwrap();
        let sources = stored_advice_sources(&reopened);
        assert_eq!(sources.len(), 2);
        assert!(sources
            .iter()
            .all(|s| !s.combined_legacy && s.item_count == 1));
        let target = sources
            .iter()
            .find(|s| s.file_names == vec!["a.csv"])
            .unwrap();
        let mut replacement = csv(ImportRole::BearingCapacities, "new-a.csv", "1,-16,290,550");
        replacement.advice_operation = Some(AdviceImportOperation::Replace {
            advice_id: target.id.clone(),
        });
        let replaced =
            super::super::refresh_project_from_profiled_sources(&reopened, &[replacement]).unwrap();
        assert_eq!(replaced.inputs.bearing_capacities.len(), 2);
        assert!(replaced
            .inputs
            .bearing_capacities
            .iter()
            .all(|c| c.cpt_id == 2));
    }
    #[test]
    fn replacing_one_owner_keeps_identical_values_owned_by_another_source() {
        let current = project();
        let mut shared = csv(ImportRole::BearingCapacities, "shared.csv", "1,-15,290,500");
        shared.advice_operation = Some(AdviceImportOperation::Append);
        let current =
            super::super::refresh_project_from_profiled_sources(&current, &[shared]).unwrap();
        let target = stored_advice_sources(&current)
            .into_iter()
            .find(|s| s.file_names == vec!["a.csv"])
            .unwrap();
        let mut replacement = csv(ImportRole::BearingCapacities, "new.csv", "1,-16,290,550");
        replacement.advice_operation = Some(AdviceImportOperation::Replace {
            advice_id: target.id,
        });
        let replaced =
            super::super::refresh_project_from_profiled_sources(&current, &[replacement]).unwrap();
        assert_eq!(replaced.inputs.bearing_capacities.len(), 3);
        assert!(replaced
            .inputs
            .bearing_capacities
            .iter()
            .any(|c| c.pile_tip_level_m == -15.));
    }
    #[test]
    fn general_and_specific_advice_coexist_and_replacement_preserves_other_scopes(){
        let general=csv(ImportRole::BearingCapacities,"general.csv","1,-15,290,500");
        let mut specific=csv(ImportRole::BearingCapacities,"four.csv","1,-15,290,300");
        specific.profile_options.table=Some(serde_json::from_value(serde_json::json!({"pile_count":4,"has_headers":false})).unwrap());
        let current=super::super::import_project_from_sources("Scoped",&[csv(ImportRole::LoadPoints,"loads.csv","1,0,0,100"),csv(ImportRole::Cpts,"cpts.csv","1,0,0"),general,specific],Some(0.),"EUR").unwrap();
        assert_eq!(current.inputs.bearing_capacities.len(),2);
        let owned=stored_advice_sources(&current).into_iter().find(|v|v.file_names==vec!["four.csv"]).unwrap();
        let mut replacement=csv(ImportRole::BearingCapacities,"four-new.csv","1,-15,290,250");
        replacement.profile_options.table=Some(serde_json::from_value(serde_json::json!({"pile_count":4,"has_headers":false})).unwrap());
        replacement.advice_operation=Some(AdviceImportOperation::Replace{advice_id:owned.id});
        let refreshed=super::super::refresh_project_from_profiled_sources(&current,&[replacement]).unwrap();
        assert_eq!(refreshed.inputs.bearing_capacities.len(),2);
        assert!(refreshed.inputs.bearing_capacities.iter().any(|v|v.pile_count.is_none()&&v.frd_kn==500.));
        assert!(refreshed.inputs.bearing_capacities.iter().any(|v|v.pile_count==Some(4)&&v.frd_kn==250.));
        let roundtrip=crate::read_ifcpp_str(&crate::write_ifcpp_string(&refreshed).unwrap()).unwrap();
        assert!(stored_advice_sources(&roundtrip).iter().all(|v|!v.combined_legacy));
    }

    #[test]
    fn changing_a_replacement_scope_does_not_leave_the_previous_count_behind(){
        let current=project();
        let target=stored_advice_sources(&current).into_iter().find(|s|s.file_names==vec!["a.csv"]).unwrap();
        let mut replacement=csv(ImportRole::BearingCapacities,"specific.csv","1,-15,290,250");
        replacement.profile_options.table=Some(serde_json::from_value(serde_json::json!({"pile_count":4,"has_headers":false})).unwrap());
        replacement.advice_operation=Some(AdviceImportOperation::Replace{advice_id:target.id});
        let refreshed=super::super::refresh_project_from_profiled_sources(&current,&[replacement]).unwrap();
        assert_eq!(refreshed.inputs.bearing_capacities.len(),2);
        assert!(!refreshed.inputs.bearing_capacities.iter().any(|v|v.pile_tip_level_m== -15.&&v.pile_count.is_none()));
        assert!(refreshed.inputs.bearing_capacities.iter().any(|v|v.pile_count==Some(4)));
    }

}
