use std::collections::{BTreeSet, HashMap, HashSet};

use crate::{
    build_load_point_topology, pile_tip_level_m, try_pile_tip_level_mm, LoadPointGroupOverride,
    LoadPointGroupingSettings, LoadPointTopology, PilePlanProject, ProjectBearingCapacity,
    ProjectCpt, ProjectLoadPoint,
};

use super::{
    cpt_columns, parse_cpts, pipeline::parse_load_source, provenance_entry,
    reconcile_imported_inputs, ImportError, ImportProfile, ImportRole, ImportSource,
    InvalidSourcePileTipLevel, SourceLocation,
};

const MATCH_TOLERANCE_MM: f64 = 1.0;

trait PositionedObject {
    fn id(&self) -> u32;
    fn x_mm(&self) -> f64;
    fn y_mm(&self) -> f64;
}

impl PositionedObject for ProjectLoadPoint {
    fn id(&self) -> u32 {
        self.id
    }
    fn x_mm(&self) -> f64 {
        self.x_mm
    }
    fn y_mm(&self) -> f64 {
        self.y_mm
    }
}

impl PositionedObject for ProjectCpt {
    fn id(&self) -> u32 {
        self.id
    }
    fn x_mm(&self) -> f64 {
        self.x_mm
    }
    fn y_mm(&self) -> f64 {
        self.y_mm
    }
}

fn match_load_points(old: &[ProjectLoadPoint], new: &[ProjectLoadPoint]) -> HashMap<u32, u32> {
    match_positioned_objects(old.iter(), new, |point| point.id, within_tolerance, |_, _| true)
}

pub(super) fn match_cpts(old: &[ProjectCpt], new: &[ProjectCpt]) -> HashMap<u32, u32> {
    let order = old.iter().filter(|cpt| cpt.source_id.is_some())
        .chain(old.iter().filter(|cpt| cpt.source_id.is_none()));
    match_positioned_objects(
        order,
        new,
        |cpt| cpt.source_id.clone().unwrap_or_else(|| cpt.id.to_string()),
        |_, _| true,
        |a, b| a.source_id.is_none() || b.source_id.is_none(),
    )
}

fn match_positioned_objects<'a, T: PositionedObject + 'a, K: Eq + std::hash::Hash>(
    old: impl Iterator<Item = &'a T>,
    new: &[T],
    identity_key: impl Fn(&T) -> K,
    allows_identity_match: impl Fn(&T, &T) -> bool,
    allows_position_match: impl Fn(&T, &T) -> bool,
) -> HashMap<u32, u32> {
    let by_identity: HashMap<_, _> = new.iter().enumerate()
        .map(|(index, item)| (identity_key(item), index))
        .collect();
    let mut mapping = HashMap::new();
    let mut used_new = HashSet::new();
    let mut unmatched_old = Vec::new();

    for old_item in old {
        let same_id_match = by_identity.get(&identity_key(old_item)).copied()
            .filter(|index| !used_new.contains(index) && allows_identity_match(old_item, &new[*index]));
        if let Some(new_index) = same_id_match {
            mapping.insert(old_item.id(), new[new_index].id());
            used_new.insert(new_index);
        } else {
            unmatched_old.push(old_item);
        }
    }

    let candidates_by_old: HashMap<usize, Vec<usize>> = unmatched_old
        .iter()
        .enumerate()
        .map(|(old_index, old_item)| {
            let candidates = new
                .iter()
                .enumerate()
                .filter(|(new_index, new_item)| {
                    !used_new.contains(new_index)
                        && allows_position_match(*old_item, *new_item)
                        && within_tolerance(*old_item, *new_item)
                })
                .map(|(new_index, _)| new_index)
                .collect();
            (old_index, candidates)
        })
        .collect();
    let mut old_candidate_count_by_new: HashMap<usize, usize> = HashMap::new();
    for candidates in candidates_by_old.values() {
        for new_index in candidates {
            *old_candidate_count_by_new.entry(*new_index).or_default() += 1;
        }
    }

    for (old_index, candidates) in candidates_by_old {
        if candidates.len() != 1 {
            continue;
        }
        let new_index = candidates[0];
        if old_candidate_count_by_new.get(&new_index) == Some(&1) {
            mapping.insert(unmatched_old[old_index].id(), new[new_index].id());
        }
    }

    mapping
}

fn within_tolerance<T: PositionedObject>(old: &T, new: &T) -> bool {
    (old.x_mm() - new.x_mm()).hypot(old.y_mm() - new.y_mm()) <= MATCH_TOLERANCE_MM
}

pub fn refresh_project_from_profiled_sources(
    current: &PilePlanProject,
    sources: &[ImportSource],
) -> Result<PilePlanProject, ImportError> {
    refresh_project_with_location_decisions(current, sources, None)
}

pub fn refresh_project_with_location_decisions(
    current: &PilePlanProject,
    sources: &[ImportSource],
    decisions: Option<&crate::LocationDecisions>,
) -> Result<PilePlanProject, ImportError> {
    let effective_sources: Vec<_> = sources
        .iter()
        .filter(|s| {
            !(s.role == ImportRole::BearingCapacities
                && s.format == super::SourceFormat::Xlsx
                && s.profile_options
                    .advice_sheets
                    .as_ref()
                    .is_some_and(Vec::is_empty))
        })
        .cloned()
        .collect();
    let sources = effective_sources.as_slice();
    if sources.is_empty() {
        return Err(ImportError::Validation(
            "Select at least one import source to refresh.".to_string(),
        ));
    }

    let load_source = optional_source_for_role(sources, ImportRole::LoadPoints)?;
    let cpt_source = optional_source_for_role(sources, ImportRole::Cpts)?;
    let mut replacement_logs = Vec::new();

    let mut new_load_points = if let Some(source) = load_source {
        let (load_points, log) = parse_load_source(source)?;
        replacement_logs.push(log);
        load_points
    } else {
        current.inputs.load_points.clone()
    };
    let load_point_mapping = if let Some(decisions) = decisions {
        if load_source.is_none() {
            return Err(ImportError::Validation("load_point_source_required".into()));
        }
        let matched = crate::reconcile_locations(&crate::LocationMatchingRequest {
            old_locations: current
                .inputs
                .load_points
                .iter()
                .map(numbering_point)
                .collect(),
            new_locations: new_load_points.iter().map(numbering_point).collect(),
            tolerance_mm: MATCH_TOLERANCE_MM,
            decisions: Some(decisions.clone()),
            bulk_action: None,
        })
        .map_err(|error| ImportError::Validation(error.to_string()))?;
        if !matched.complete {
            return Err(ImportError::Validation("revision_unresolved".into()));
        }
        matched
            .links
            .into_iter()
            .map(|link| (link.old_id, link.new_id))
            .collect()
    } else if load_source.is_some() {
        match_load_points(&current.inputs.load_points, &new_load_points)
    } else {
        identity_mapping(current.inputs.load_points.iter().map(|item| item.id))
    };

    if let Some(source) = load_source {
        if !source.profile_options.import_tension && !source.profile_options.clear_tension {
            for (old_id, new_id) in &load_point_mapping {
                if let (Some(old), Some(new)) = (
                    current.inputs.load_points.iter().find(|p| p.id == *old_id),
                    new_load_points.iter_mut().find(|p| p.id == *new_id),
                ) {
                    new.tension = old.tension.clone();
                }
            }
            if current
                .inputs
                .load_points
                .iter()
                .any(|p| p.tension != crate::TensionDemand::NotImported)
            {
                if let Some(log) = replacement_logs.last_mut() {
                    log.warnings.push(
                        "Existing tension data retained from the previous load source".into(),
                    );
                }
                replacement_logs.extend(
                    current
                        .import_log
                        .iter()
                        .filter(|l| {
                            l.source_role == Some(ImportRole::LoadPoints)
                                && (l.mapped_columns.values().any(|value| value == "tension")
                                    || l.profile_details
                                        .get("import_tension")
                                        .is_some_and(|value| value == "true"))
                        })
                        .cloned(),
                );
            }
        }
    }
    let new_cpts = if let Some(source) = cpt_source {
        let table = super::table_mapping::mapped_table(source)?;
        let cpts = parse_cpts(&table).map_err(|error| match &source.profile_options.table {
            Some(settings) => super::table_mapping::map_error(error, settings, ImportRole::Cpts),
            None => error,
        })?;
        let mut log = provenance_entry(source, table.sheet_name, cpt_columns());
        log.source_profile = Some(ImportProfile::StandardTable);
        replacement_logs.push(log);
        cpts
    } else {
        current.inputs.cpts.clone()
    };
    let cpt_mapping = if cpt_source.is_some() {
        match_cpts(&current.inputs.cpts, &new_cpts)
    } else {
        identity_mapping(current.inputs.cpts.iter().map(|item| item.id))
    };

    let mut advice = super::advice::analyze_advice_sources_for_cpts(sources, &new_cpts)?;
    let refresh_advice = !advice.logs.is_empty();
    if refresh_advice {
        advice =
            super::advice_refresh::combine_advice_refresh(current, sources, advice, &cpt_mapping)?;
    }
    let new_bearing_capacities = if refresh_advice {
        let reconciliation = reconcile_imported_inputs(&new_load_points, &new_cpts, advice.values)?;
        advice.logs[0]
            .warnings
            .extend(super::reconciliation_warnings(&reconciliation, &advice.cpt_source_ids));
        replacement_logs.extend(advice.logs);
        reconciliation.bearing_capacities
    } else if cpt_source.is_some() {
        remap_bearing_capacities(&current.inputs.bearing_capacities, &cpt_mapping)
    } else {
        current.inputs.bearing_capacities.clone()
    };

    let mut refreshed = current.clone();
    refreshed.inputs.load_points = new_load_points;
    refreshed.inputs.cpts = new_cpts;
    refreshed.inputs.bearing_capacities = new_bearing_capacities;
    if let Some(driving) = &mut refreshed.inputs.pile_driving {
        driving.remap_manual_statuses(&load_point_mapping);
    }
    refreshed.settings.cpt_selection_by_load_point = current
        .settings
        .cpt_selection_by_load_point
        .iter()
        .filter_map(|(old_id, settings)| {
            load_point_mapping
                .get(old_id)
                .map(|new_id| (*new_id, settings.clone()))
        })
        .collect();
    let mut removed_cap_proposals = false;
    for plan in &mut refreshed.user_state.pile_plans {
        // Source data changed; these reasons and summaries describe the previous inputs.
        plan.optimization_unassigned.clear();
        plan.ilp_result = None;
        if load_source.is_some() {
            plan.pile_cap_proposals = std::mem::take(&mut plan.pile_cap_proposals)
                .into_iter()
                .filter_map(|mut proposal| {
                    let members: Option<Vec<_>> = proposal
                        .load_point_ids
                        .iter()
                        .map(|id| load_point_mapping.get(id).copied())
                        .collect();
                    if let Some(mut members) = members {
                        members.sort_unstable();
                        proposal.load_point_ids = members;
                        Some(proposal)
                    } else {
                        removed_cap_proposals = true;
                        None
                    }
                })
                .collect();
        }
        plan.selected_piles = std::mem::take(&mut plan.selected_piles)
            .into_iter()
            .filter_map(|(old_id, choice)| {
                load_point_mapping
                    .get(&old_id)
                    .map(|new_id| (*new_id, choice))
            })
            .collect();
        plan.revit_marks_by_load_point = std::mem::take(&mut plan.revit_marks_by_load_point)
            .into_iter()
            .filter_map(|(old_id, mark)| load_point_mapping.get(&old_id).map(|id| (*id, mark)))
            .collect();
        plan.locked_load_point_ids = std::mem::take(&mut plan.locked_load_point_ids)
            .into_iter()
            .filter_map(|old_id| load_point_mapping.get(&old_id).copied())
            .collect();
    }
    refreshed.user_state.manual_cpt_selections =
        remap_manual_cpt_selections(current, &load_point_mapping, &cpt_mapping);
    if removed_cap_proposals {
        if let Some(log) = replacement_logs
            .iter_mut()
            .find(|entry| entry.source_role == Some(ImportRole::LoadPoints))
        {
            log.warnings
                .push("load_refresh_removed_cap_proposals".into());
        }
    }
    if load_source.is_some() {
        let (grouping, warnings) = reconcile_grouping_overrides(
            &current.settings.load_point_grouping,
            &load_point_mapping,
            &refreshed.inputs.load_points,
        );
        refreshed.settings.load_point_grouping = grouping;
        if let Some(log) = replacement_logs
            .iter_mut()
            .find(|entry| entry.source_role == Some(ImportRole::LoadPoints))
        {
            log.warnings.extend(warnings);
        }
    }

    if refresh_advice {
        for plan in &mut refreshed.user_state.pile_plans {
            let Some(current_plan) = current
                .user_state
                .pile_plans
                .iter()
                .find(|current_plan| current_plan.id == plan.id)
            else {
                continue;
            };
            plan.active_pile_sizes = reconcile_active_sizes(
                &current.inputs.bearing_capacities,
                &current_plan.active_pile_sizes,
                &refreshed.inputs.bearing_capacities,
            );
            plan.active_pile_tip_levels = reconcile_active_tip_levels(
                &current.inputs.bearing_capacities,
                &current_plan.active_pile_tip_levels,
                &refreshed.inputs.bearing_capacities,
            )?;
        }
    }

    let supplied_roles: HashSet<ImportRole> = sources.iter().map(|source| source.role).collect();
    refreshed.import_log.retain(|entry| {
        entry
            .source_role
            .is_none_or(|role| !supplied_roles.contains(&role))
    });
    refreshed.import_log.extend(replacement_logs);
    if cpt_source.is_some() && !refresh_advice {
        super::advice_refresh::remap_advice_ownership(&mut refreshed.import_log, &cpt_mapping);
    }

    crate::ifcpp::ifcx::remap_input_identity(current, &mut refreshed, &load_point_mapping, &cpt_mapping)
        .map_err(|error| ImportError::Validation(error.to_string()))?;
    crate::validate_ifcpp_project(&refreshed)
        .map_err(|error| ImportError::Validation(error.to_string()))?;
    Ok(refreshed)
}

fn numbering_point(point: &ProjectLoadPoint) -> crate::NumberingPoint {
    crate::NumberingPoint {
        id: point.id,
        x_mm: point.x_mm,
        y_mm: point.y_mm,
    }
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct LoadPointRefreshPreview {
    pub old_locations: Vec<ProjectLoadPoint>,
    pub new_locations: Vec<ProjectLoadPoint>,
    pub matching: crate::LocationMatchingResult,
}

pub fn prepare_load_point_refresh(
    request: &crate::LoadPointRefreshRequest,
) -> Result<LoadPointRefreshPreview, ImportError> {
    let source = optional_source_for_role(&request.sources, ImportRole::LoadPoints)?
        .ok_or_else(|| ImportError::Validation("load_point_source_required".into()))?;
    let (new_locations, _) = parse_load_source(source)?;
    let old_locations = request.current_project.inputs.load_points.clone();
    let matching = crate::reconcile_locations(&crate::LocationMatchingRequest {
        old_locations: old_locations.iter().map(numbering_point).collect(),
        new_locations: new_locations.iter().map(numbering_point).collect(),
        tolerance_mm: request.tolerance_mm,
        decisions: request.decisions.clone(),
        bulk_action: request.bulk_action,
    })
    .map_err(|error| ImportError::Validation(error.to_string()))?;
    Ok(LoadPointRefreshPreview {
        old_locations,
        new_locations,
        matching,
    })
}

fn optional_source_for_role(
    sources: &[ImportSource],
    role: ImportRole,
) -> Result<Option<&ImportSource>, ImportError> {
    let mut matches = sources.iter().filter(|source| source.role == role);
    let first = matches.next();
    if let (Some(first), Some(second)) = (first, matches.next()) {
        return Err(ImportError::Validation(format!(
            "Multiple import sources assigned to {}: {}, {}.",
            role.label(),
            first.file_name,
            second.file_name,
        )));
    }
    Ok(first)
}

fn identity_mapping(ids: impl Iterator<Item = u32>) -> HashMap<u32, u32> {
    ids.map(|id| (id, id)).collect()
}

fn remap_bearing_capacities(
    capacities: &[ProjectBearingCapacity],
    cpt_mapping: &HashMap<u32, u32>,
) -> Vec<ProjectBearingCapacity> {
    capacities
        .iter()
        .filter_map(|capacity| {
            cpt_mapping.get(&capacity.cpt_id).map(|new_cpt_id| {
                let mut remapped = capacity.clone();
                remapped.cpt_id = *new_cpt_id;
                remapped
            })
        })
        .collect()
}

fn remap_manual_cpt_selections(
    current: &PilePlanProject,
    load_point_mapping: &HashMap<u32, u32>,
    cpt_mapping: &HashMap<u32, u32>,
) -> HashMap<u32, Vec<u32>> {
    current
        .user_state
        .manual_cpt_selections
        .iter()
        .filter_map(|(old_load_point_id, old_cpt_ids)| {
            let new_load_point_id = load_point_mapping.get(old_load_point_id)?;
            let mut seen = HashSet::new();
            let new_cpt_ids: Vec<u32> = old_cpt_ids
                .iter()
                .filter_map(|old_cpt_id| cpt_mapping.get(old_cpt_id).copied())
                .filter(|new_cpt_id| seen.insert(*new_cpt_id))
                .collect();
            (!new_cpt_ids.is_empty()).then_some((*new_load_point_id, new_cpt_ids))
        })
        .collect()
}

fn reconcile_grouping_overrides(
    current: &LoadPointGroupingSettings,
    load_point_mapping: &HashMap<u32, u32>,
    new_load_points: &[ProjectLoadPoint],
) -> (LoadPointGroupingSettings, Vec<String>) {
    let topology = build_load_point_topology(new_load_points);
    let mut reconciled = current.clone();
    reconciled.manual_groups.clear();
    reconciled.ungrouped_groups.clear();
    let mut warnings = Vec::new();

    for record in &current.manual_groups {
        let mapped = remapped_group_members(record, load_point_mapping);
        let replacement = induced_components(&mapped, &topology)
            .into_iter()
            .filter(|component| component.len() >= 2)
            .map(|load_point_ids| LoadPointGroupOverride { load_point_ids })
            .collect::<Vec<_>>();
        if replacement.len() != 1 || replacement[0].load_point_ids != record.load_point_ids {
            warnings.push(group_override_refresh_warning("manual", record));
        }
        reconciled.manual_groups.extend(replacement);
    }

    for record in &current.ungrouped_groups {
        let mapped = remapped_group_members(record, load_point_mapping);
        let replacement = (!mapped.is_empty()).then_some(LoadPointGroupOverride {
            load_point_ids: mapped.into_iter().collect(),
        });
        if replacement
            .as_ref()
            .is_none_or(|replacement| replacement.load_point_ids != record.load_point_ids)
        {
            warnings.push(group_override_refresh_warning("separation", record));
        }
        reconciled.ungrouped_groups.extend(replacement);
    }

    crate::load_point_groups::canonicalize_load_point_grouping_settings(&mut reconciled);
    (reconciled, warnings)
}

fn remapped_group_members(
    record: &LoadPointGroupOverride,
    load_point_mapping: &HashMap<u32, u32>,
) -> BTreeSet<u32> {
    record
        .load_point_ids
        .iter()
        .filter_map(|load_point_id| load_point_mapping.get(load_point_id).copied())
        .collect()
}

fn induced_components(selected: &BTreeSet<u32>, topology: &LoadPointTopology) -> Vec<Vec<u32>> {
    let mut remaining = selected.clone();
    let mut components = Vec::new();
    while let Some(start) = remaining.iter().next().copied() {
        remaining.remove(&start);
        let mut component = BTreeSet::from([start]);
        let mut pending = vec![start];
        while let Some(current) = pending.pop() {
            for edge in &topology.edges {
                let neighbor = if edge.from_load_point_id == current {
                    Some(edge.to_load_point_id)
                } else if edge.to_load_point_id == current {
                    Some(edge.from_load_point_id)
                } else {
                    None
                };
                if let Some(neighbor) = neighbor.filter(|id| remaining.remove(id)) {
                    component.insert(neighbor);
                    pending.push(neighbor);
                }
            }
        }
        components.push(component.into_iter().collect());
    }
    components
}

fn group_override_refresh_warning(override_kind: &str, record: &LoadPointGroupOverride) -> String {
    let affected_ids = record
        .load_point_ids
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(", ");
    format!(
        "A {override_kind} load-point group override was adjusted during source refresh; affected IDs: {affected_ids}."
    )
}

fn reconcile_active_sizes(
    old_capacities: &[ProjectBearingCapacity],
    old_active: &[u32],
    new_capacities: &[ProjectBearingCapacity],
) -> Vec<u32> {
    let old_available: HashSet<u32> = old_capacities
        .iter()
        .map(|capacity| capacity.pile_size_mm)
        .collect();
    let old_active: HashSet<u32> = old_active.iter().copied().collect();
    let mut new_available: Vec<u32> = new_capacities
        .iter()
        .map(|capacity| capacity.pile_size_mm)
        .collect();
    new_available.sort_unstable();
    new_available.dedup();
    new_available.retain(|value| !old_available.contains(value) || old_active.contains(value));
    new_available
}

fn reconcile_active_tip_levels(
    old_capacities: &[ProjectBearingCapacity],
    old_active: &[f64],
    new_capacities: &[ProjectBearingCapacity],
) -> Result<Vec<f64>, ImportError> {
    let old_available: HashSet<i64> = checked_tip_keys(
        old_capacities
            .iter()
            .map(|capacity| capacity.pile_tip_level_m),
        "existing bearing capacities",
    )?
    .into_iter()
    .collect();
    let old_active: HashSet<i64> =
        checked_tip_keys(old_active.iter().copied(), "existing pile-plan activation")?
            .into_iter()
            .collect();
    let mut new_available = checked_tip_keys(
        new_capacities
            .iter()
            .map(|capacity| capacity.pile_tip_level_m),
        "refreshed bearing capacities",
    )?;
    new_available.sort_unstable_by(|left, right| right.cmp(left));
    new_available.dedup();
    new_available.retain(|value| !old_available.contains(value) || old_active.contains(value));
    Ok(new_available.into_iter().map(pile_tip_level_m).collect())
}

fn checked_tip_keys(
    values: impl Iterator<Item = f64>,
    context: &str,
) -> Result<Vec<i64>, ImportError> {
    let mut keys = Vec::new();
    let mut invalid = Vec::new();
    for (index, value) in values.enumerate() {
        match try_pile_tip_level_mm(value) {
            Ok(key) => keys.push(key),
            Err(error) => invalid.push(InvalidSourcePileTipLevel {
                location: SourceLocation {
                    file_name: context.to_string(),
                    sheet_name: None,
                    row: Some(index + 1),
                    column: None,
                    column_name: Some("Tip"),
                },
                value: error.value,
                reason: error.reason,
            }),
        }
    }
    if invalid.is_empty() {
        Ok(keys)
    } else {
        Err(ImportError::InvalidPileTipLevels(invalid))
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        import_project_from_sources, CptSelectionAlgorithm, CptSelectionSettings, ImportProfile,
        ImportProfileOptions, ImportRole, ImportSource, LoadPointGroupOverride,
        PileConfigurationKey, ProjectCpt, ProjectLoadPoint, SelectedPileChoice, SourceFormat,
    };

    use super::{match_cpts, match_load_points, refresh_project_from_profiled_sources};

    #[test]
    fn matches_load_point_with_validated_same_id() {
        let mapping = match_load_points(
            &[load_point(1, 1000.0, 2000.0)],
            &[load_point(1, 1000.5, 1999.5)],
        );

        assert_eq!(mapping.get(&1), Some(&1));
    }

    #[test]
    fn matches_changed_load_point_id_by_unique_coordinates() {
        let mapping = match_load_points(
            &[load_point(1, 1000.0, 2000.0)],
            &[load_point(9, 1000.5, 1999.5)],
        );

        assert_eq!(mapping.get(&1), Some(&9));
    }

    #[test]
    fn rejects_reused_load_point_id_at_another_position() {
        let mapping = match_load_points(
            &[load_point(1, 1000.0, 2000.0)],
            &[load_point(1, 5000.0, 6000.0)],
        );

        assert!(mapping.is_empty());
    }

    #[test]
    fn rejects_ambiguous_load_point_coordinate_fallback() {
        let mapping = match_load_points(
            &[load_point(1, 1000.0, 2000.0)],
            &[load_point(8, 999.5, 2000.0), load_point(9, 1000.5, 2000.0)],
        );

        assert!(mapping.is_empty());
    }

    #[test]
    fn rejects_coordinate_fallback_shared_by_multiple_old_load_points() {
        let mapping = match_load_points(
            &[load_point(1, 1000.0, 2000.0), load_point(2, 1000.5, 2000.0)],
            &[load_point(9, 1000.25, 2000.0)],
        );

        assert!(mapping.is_empty());
    }

    #[test]
    fn cpts_match_stable_ids_before_unique_coordinate_fallback() {
        let mapping = match_cpts(
            &[cpt(61, 1000.0, 2000.0), cpt(62, 5000.0, 6000.0)],
            &[cpt(71, 1000.5, 1999.5), cpt(62, 9000.0, 9000.0)],
        );

        assert_eq!(mapping.get(&61), Some(&71));
        assert_eq!(mapping.get(&62), Some(&62));
    }

    #[test]
    fn refreshing_load_points_preserves_matched_engineering_choices() {
        let mut current = project();
        current
            .user_state
            .active_pile_plan_mut()
            .expect("active plan")
            .selected_piles
            .insert(1, selected_pile());
        current.user_state.manual_cpt_selections.insert(1, vec![1]);
        current
            .settings
            .cpt_selection_by_load_point
            .insert(1, local_settings());
        let original_cpts = current.inputs.cpts.clone();
        let original_capacities = current.inputs.bearing_capacities.clone();

        let refreshed = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(
                ImportRole::LoadPoints,
                "loads.csv",
                "9,0.5,0,900\n",
            )],
        )
        .unwrap();

        assert_eq!(refreshed.inputs.load_points[0].id, 9);
        assert_eq!(refreshed.inputs.load_points[0].design_load_kn, 900.0);
        assert_eq!(refreshed.inputs.cpts, original_cpts);
        assert_eq!(refreshed.inputs.bearing_capacities, original_capacities);
        assert_eq!(
            refreshed
                .user_state
                .active_pile_plan()
                .expect("active plan")
                .selected_piles
                .get(&9),
            Some(&selected_pile())
        );
        assert_eq!(
            refreshed.user_state.manual_cpt_selections.get(&9),
            Some(&vec![1])
        );
        assert_eq!(
            refreshed.settings.cpt_selection_by_load_point.get(&9),
            Some(&local_settings())
        );
        assert!(!refreshed
            .user_state
            .active_pile_plan()
            .expect("active plan")
            .selected_piles
            .contains_key(&1));
    }

    #[test]
    fn confirmed_source_refresh_preserves_ifcx_paths_after_renumbering() {
        let fixture = include_str!("../../../../schemas/ifcpp/fixtures/minimal.ifcpp");
        let current = crate::read_ifcpp_str(fixture).unwrap();
        let refreshed = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(ImportRole::LoadPoints, "new-loads.csv", "19,1000,2000,390\n18,4000,2000,420\n")],
        ).unwrap();
        let written: serde_json::Value =
            serde_json::from_str(&crate::write_ifcpp_string(&refreshed).unwrap()).unwrap();
        let nodes = written["data"].as_array().unwrap();
        let point = nodes.iter().find(|node| {
            node["attributes"]["openaec::foundation::loadPoint"]["number"] == 19
        }).unwrap();
        assert_eq!(point["path"], "521d08b1-0212-4eab-90bb-2e42be3f7f48");
        let pile = nodes.iter().find(|node| node["path"] == "b94c7e89-b2a7-43bf-92e3-a025022c63a9").unwrap();
        assert_eq!(pile["attributes"]["openaec::foundation::pile"]["loadPoint"], point["path"]);
    }

    #[test]
    fn refreshing_load_points_prunes_and_remaps_group_overrides_with_warnings() {
        let mut current = project_with_load_points("1,0,0,100\n2,1000,0,200\n3,2000,0,300\n");
        current.settings.load_point_grouping.manual_groups = vec![group(&[1, 2])];
        current.settings.load_point_grouping.ungrouped_groups = vec![group(&[2, 3])];
        let plan = current
            .user_state
            .active_pile_plan_mut()
            .expect("active plan");
        plan.selected_piles.insert(1, selected_pile());
        plan.locked_load_point_ids.push(1);

        let refreshed = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(
                ImportRole::LoadPoints,
                "loads.csv",
                "9,0.5,0,100\n3,2000,0,300\n",
            )],
        )
        .unwrap();

        assert!(refreshed
            .settings
            .load_point_grouping
            .manual_groups
            .is_empty());
        assert_eq!(
            refreshed.settings.load_point_grouping.ungrouped_groups,
            vec![group(&[3])]
        );
        let warnings = &refreshed
            .import_log
            .iter()
            .find(|entry| entry.source_role == Some(ImportRole::LoadPoints))
            .expect("load-point import log")
            .warnings;
        assert_eq!(
            warnings
                .iter()
                .filter(|warning| warning.contains("group override"))
                .count(),
            2
        );
        assert!(warnings.iter().any(|warning| warning.contains("1, 2")));
        assert!(warnings.iter().any(|warning| warning.contains("2, 3")));

        let plan = refreshed
            .user_state
            .active_pile_plan()
            .expect("active plan");
        assert!(plan.selected_piles.contains_key(&9));
        assert_eq!(plan.locked_load_point_ids, vec![9]);
    }

    #[test]
    fn refreshing_load_points_splits_manual_group_by_new_gabriel_components() {
        let mut current = project_with_load_points(
            "1,-2000,0,100\n2,-1000,0,100\n3,0,0,100\n4,1000,0,100\n5,2000,0,100\n6,0,1000,100\n",
        );
        current.settings.load_point_grouping.manual_groups = vec![group(&[1, 2, 3, 4, 5])];

        let refreshed = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(
                ImportRole::LoadPoints,
                "loads.csv",
                "1,-2000,0,100\n2,-1000,0,100\n4,1000,0,100\n5,2000,0,100\n6,0,1000,100\n",
            )],
        )
        .unwrap();

        assert_eq!(
            refreshed.settings.load_point_grouping.manual_groups,
            vec![group(&[1, 2]), group(&[4, 5])]
        );
        let warnings = &refreshed
            .import_log
            .iter()
            .find(|entry| entry.source_role == Some(ImportRole::LoadPoints))
            .expect("load-point import log")
            .warnings;
        assert_eq!(
            warnings
                .iter()
                .filter(|warning| warning.contains("group override"))
                .count(),
            1
        );
        assert!(warnings
            .iter()
            .any(|warning| warning.contains("1, 2, 3, 4, 5")));
    }

    #[test]
    fn refreshing_cpts_remaps_manual_selections_and_retained_capacities() {
        let mut current = project();
        current.user_state.manual_cpt_selections.insert(1, vec![1]);

        let refreshed = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(ImportRole::Cpts, "cpts.csv", "71,5000,0\n61,0.5,0\n")],
        )
        .unwrap();

        assert_eq!(refreshed.inputs.cpts[1].source_id.as_deref(), Some("61"));
        assert_eq!(refreshed.inputs.cpts[1].id, 2);
        assert_eq!(refreshed.inputs.bearing_capacities[0].cpt_id, 2);
        assert_eq!(
            refreshed.user_state.manual_cpt_selections.get(&1),
            Some(&vec![2])
        );
    }

    #[test]
    fn refreshing_cpt_positions_with_stable_ids_keeps_foundation_advice() {
        let mut current = project();
        current.user_state.manual_cpt_selections.insert(1, vec![1]);
        let original_capacities = current.inputs.bearing_capacities.clone();

        let refreshed = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(ImportRole::Cpts, "cpts.csv", "61,5000,5000\n")],
        )
        .unwrap();

        assert_eq!(refreshed.inputs.cpts[0].x_mm, 5000.0);
        assert_eq!(refreshed.inputs.cpts[0].y_mm, 5000.0);
        assert_eq!(refreshed.inputs.bearing_capacities, original_capacities);
        assert_eq!(
            refreshed.user_state.manual_cpt_selections.get(&1),
            Some(&vec![1])
        );
    }

    #[test]
    fn refreshing_cpts_removes_manual_override_when_no_selected_cpt_maps() {
        let mut current = project();
        current.user_state.manual_cpt_selections.insert(1, vec![1]);

        let refreshed = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(ImportRole::Cpts, "cpts.csv", "71,0,0\n")],
        )
        .unwrap();

        assert!(!refreshed.user_state.manual_cpt_selections.contains_key(&1));
        assert!(refreshed.inputs.bearing_capacities.is_empty());
    }

    #[test]
    fn refreshing_foundation_advice_preserves_choices_and_reconciles_active_values() {
        let mut current = project();
        current
            .user_state
            .active_pile_plan_mut()
            .expect("active plan")
            .selected_piles
            .insert(1, selected_pile());
        let current_plan = current
            .user_state
            .active_pile_plan_mut()
            .expect("active plan");
        current_plan.active_pile_sizes.clear();
        current_plan.active_pile_tip_levels = vec![-17.5];

        let refreshed = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(
                ImportRole::BearingCapacities,
                "capacities.csv",
                "61,-17.5,290,250\n61,-20,320,500\n",
            )],
        )
        .unwrap();

        assert_eq!(refreshed.inputs.bearing_capacities.len(), 2);
        assert_eq!(
            refreshed
                .user_state
                .active_pile_plan()
                .expect("active plan")
                .selected_piles
                .get(&1),
            Some(&selected_pile())
        );
        let refreshed_plan = refreshed
            .user_state
            .active_pile_plan()
            .expect("active plan");
        assert_eq!(refreshed_plan.active_pile_sizes, vec![320]);
        assert_eq!(refreshed_plan.active_pile_tip_levels, vec![-17.5, -20.0]);
    }

    #[test]
    fn rejects_duplicate_refresh_roles_atomically() {
        let current = project();
        let result = refresh_project_from_profiled_sources(
            &current,
            &[
                csv_source(ImportRole::LoadPoints, "loads-a.csv", "1,0,0,100\n"),
                csv_source(ImportRole::LoadPoints, "loads-b.csv", "1,0,0,200\n"),
            ],
        );

        assert!(result
            .unwrap_err()
            .to_string()
            .contains("Multiple import sources"));
    }

    #[test]
    fn rejects_imprecise_existing_activation_before_refresh_mutation() {
        let mut current = project();
        current
            .user_state
            .active_pile_plan_mut()
            .expect("active plan")
            .active_pile_tip_levels = vec![-18.5004];
        let before = current.clone();

        let error = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(
                ImportRole::BearingCapacities,
                "capacities.csv",
                "61,-18.25,290,700\n",
            )],
        )
        .unwrap_err();

        assert!(matches!(error, crate::ImportError::InvalidPileTipLevels(_)));
        assert_eq!(current, before);
    }

    #[test]
    fn rejects_duplicate_load_point_positions_without_mutating_current_project() {
        let current = project();
        let before = current.clone();

        let error = refresh_project_from_profiled_sources(
            &current,
            &[csv_source(
                ImportRole::LoadPoints,
                "loads.csv",
                "8,1000,2000,100\n2,1000,2000,200\n",
            )],
        )
        .unwrap_err();

        assert!(matches!(
            error,
            crate::ImportError::DuplicateLoadPointPositions(_)
        ));
        assert_eq!(current, before);
    }

    fn project() -> crate::PilePlanProject {
        project_with_load_points("1,0,0,100\n")
    }

    #[test]
    fn explicit_refresh_mapping_supports_movement_and_id_swaps_in_every_plan() {
        let mut current = project_with_load_points("1,0,0,100\n2,1000,0,200\n");
        let plan = current.user_state.active_pile_plan_mut().unwrap();
        plan.selected_piles.insert(1, selected_pile());
        plan.locked_load_point_ids.push(1);
        let mut other = plan.clone();
        other.id = "other".into();
        other.selected_piles.clear();
        other.selected_piles.insert(2, selected_pile());
        current.user_state.pile_plans.push(other);
        current.user_state.manual_cpt_selections.insert(1, vec![1]);
        let decisions = crate::LocationDecisions {
            links: vec![
                crate::LocationLink {
                    old_id: 1,
                    new_id: 2,
                },
                crate::LocationLink {
                    old_id: 2,
                    new_id: 1,
                },
            ],
            ..Default::default()
        };
        let updated = super::refresh_project_with_location_decisions(
            &current,
            &[csv_source(
                ImportRole::LoadPoints,
                "new.csv",
                "2,800,0,900\n1,1800,0,1200\n",
            )],
            Some(&decisions),
        )
        .unwrap();
        assert!(updated.user_state.pile_plans[0]
            .selected_piles
            .contains_key(&2));
        assert!(!updated.user_state.pile_plans[0]
            .selected_piles
            .contains_key(&1));
        assert!(updated.user_state.pile_plans[1]
            .selected_piles
            .contains_key(&1));
        assert_eq!(updated.user_state.pile_plans[0].locked_load_point_ids, [2]);
        assert_eq!(
            updated.user_state.manual_cpt_selections.get(&2),
            Some(&vec![1])
        );
        assert_eq!(updated.inputs.load_points[0].design_load_kn, 900.0);
    }

    #[test]
    fn explicit_refresh_rejects_incomplete_or_duplicate_links_without_changes() {
        let current = project_with_load_points("1,0,0,100\n2,1000,0,200\n");
        let before = current.clone();
        let sources = [csv_source(
            ImportRole::LoadPoints,
            "new.csv",
            "9,800,0,900\n10,1800,0,1200\n",
        )];
        for links in [
            vec![crate::LocationLink {
                old_id: 1,
                new_id: 9,
            }],
            vec![
                crate::LocationLink {
                    old_id: 1,
                    new_id: 9,
                },
                crate::LocationLink {
                    old_id: 1,
                    new_id: 10,
                },
            ],
        ] {
            let decisions = crate::LocationDecisions {
                links,
                ..Default::default()
            };
            assert!(super::refresh_project_with_location_decisions(
                &current,
                &sources,
                Some(&decisions)
            )
            .is_err());
            assert_eq!(current, before);
        }
    }

    #[test]
    fn load_refresh_clears_old_optimizer_reasons_and_remaps_cap_proposal_members() {
        let mut current = project_with_load_points("1,0,0,100\n2,1000,0,200\n");
        let plan = current.user_state.active_pile_plan_mut().unwrap();
        plan.optimization_unassigned
            .insert(1, crate::OptimizationUnassignedReason::ConfigurationLimits);
        plan.pile_cap_proposals.push(crate::PileCapProposal {
            load_point_ids: vec![1, 2],
            pile_count: 3,
            quarter_turns: 0,
            configuration: None,
        });
        let decisions = crate::LocationDecisions {
            links: vec![
                crate::LocationLink {
                    old_id: 1,
                    new_id: 8,
                },
                crate::LocationLink {
                    old_id: 2,
                    new_id: 9,
                },
            ],
            ..Default::default()
        };
        let updated = super::refresh_project_with_location_decisions(
            &current,
            &[csv_source(
                ImportRole::LoadPoints,
                "new.csv",
                "8,100,0,900\n9,1100,0,1200\n",
            )],
            Some(&decisions),
        )
        .unwrap();
        let plan = &updated.user_state.pile_plans[0];
        assert!(plan.optimization_unassigned.is_empty());
        assert!(plan.ilp_result.is_none());
        assert_eq!(plan.pile_cap_proposals[0].load_point_ids, [8, 9]);
        assert_eq!(plan.pile_cap_proposals[0].pile_count, 3);
    }

    #[test]
    fn sample_load_only_refresh_preview_does_not_reimport_unchanged_legacy_advice() {
        let current = crate::read_ifcpp_str(include_str!(
            "../../../../sample_project/sample_project.ifcpp"
        ))
        .unwrap();
        let source = ImportSource {
            role: ImportRole::LoadPoints,
            file_name: "Export RFEM.xlsx".into(),
            format: SourceFormat::Xlsx,
            bytes: include_bytes!("../../../../sample_project/Export RFEM.xlsx").to_vec(),
            profile: ImportProfile::Auto,
            profile_options: ImportProfileOptions::default(),
            advice_operation: None,
            source_id: None,
        };
        let preview = crate::preview_project_import(&crate::PreviewProjectImportRequest {
            current_project: Some(current.clone()),
            sources: vec![source.clone()],
        });
        assert!(preview.can_apply, "{:?}", preview.diagnostics);
        let refreshed = super::refresh_project_from_profiled_sources(&current, &[source]).unwrap();
        assert_eq!(
            refreshed.inputs.bearing_capacities,
            current.inputs.bearing_capacities
        );
        assert_eq!(refreshed.inputs.cpts, current.inputs.cpts);
        assert!(!refreshed.inputs.load_points.is_empty());
    }

    fn project_with_load_points(load_points: &str) -> crate::PilePlanProject {
        import_project_from_sources(
            "Refresh project",
            &[
                csv_source(ImportRole::LoadPoints, "loads.csv", load_points),
                csv_source(ImportRole::Cpts, "cpts.csv", "61,0,0\n"),
                csv_source(
                    ImportRole::BearingCapacities,
                    "capacities.csv",
                    "61,-17.5,290,700\n",
                ),
            ],
            None,
            "EUR",
        )
        .unwrap()
    }

    fn group(load_point_ids: &[u32]) -> LoadPointGroupOverride {
        LoadPointGroupOverride {
            load_point_ids: load_point_ids.to_vec(),
        }
    }

    fn selected_pile() -> SelectedPileChoice {
        SelectedPileChoice {
            pile: Some(PileConfigurationKey {
                pile_size_mm: 290,
                pile_tip_level_mm: -17500,
            }),
            external_references: vec![],
        }
    }

    fn local_settings() -> CptSelectionSettings {
        CptSelectionSettings {
            algorithm: CptSelectionAlgorithm::MaximumAngle,
            max_distance_m: 18.0,
            monopoly_distance_m: 1.0,
            max_angle_degrees: 100.0,
        }
    }

    fn csv_source(role: ImportRole, file_name: &str, contents: &str) -> ImportSource {
        ImportSource {
            advice_operation: None,
            source_id: None,
            role,
            profile: ImportProfile::Auto,
            profile_options: ImportProfileOptions::default(),
            file_name: file_name.to_string(),
            format: SourceFormat::Csv,
            bytes: contents.as_bytes().to_vec(),
        }
    }

    fn load_point(id: u32, x_mm: f64, y_mm: f64) -> ProjectLoadPoint {
        ProjectLoadPoint {
            id,
            name: format!("Load point {id}"),
            x_mm,
            y_mm,
            design_load_kn: 100.0,
            tension: Default::default(),
        }
    }

    fn cpt(id: u32, x_mm: f64, y_mm: f64) -> ProjectCpt {
        ProjectCpt {
            id,
            name: format!("CPT {id}"),
            x_mm,
            y_mm,
            source_id: None,
        }
    }
}
