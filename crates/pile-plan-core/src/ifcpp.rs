use std::{collections::HashSet, fmt};

pub(crate) mod ifcx;
mod package;
pub use package::{is_project_package, read_project_package, ProjectPackage};

use serde::{Deserialize, Serialize};
use serde_json::{Error as JsonError, Value};

use crate::load_point_groups::canonicalize_load_point_grouping_settings;
#[cfg(test)]
use crate::ProjectPileTipLevelContext;
use crate::{
    validate_load_point_group_overrides, validate_pile_cost_settings,
    validate_unique_load_point_positions, DuplicateLoadPointPositions,
    InvalidLoadPointGroupOverrides, InvalidPileCostSettings, InvalidProjectPileTipLevels,
    PilePlanProject, ProjectApplication, ProjectDocumentDraft, ProjectUserState,
    SelectedPileChoice, ValidatedPilePlanProject, APPLICATION_NAME,
};

const CURRENT_SCHEMA_VERSION: u32 = 9;

#[derive(Debug)]
pub enum IfcppError {
    InvalidIlpSettings,
    Json(JsonError),
    InvalidSchema(String),
    UnsupportedSchemaVersion(u32),
    DuplicatePilePlanId(String),
    InvalidPileCosts(InvalidPileCostSettings),
    DuplicateLoadPointPositions(DuplicateLoadPointPositions),
    InvalidPileTipLevels(InvalidProjectPileTipLevels),
    InvalidLoadPointGroupOverrides(InvalidLoadPointGroupOverrides),
}

impl fmt::Display for IfcppError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidIlpSettings => write!(formatter, "Invalid ILP optimization settings"),
            Self::Json(error) => write!(formatter, "Invalid IFCPP JSON: {error}"),
            Self::InvalidSchema(schema) => write!(formatter, "Expected IFCPP schema, got {schema}"),
            Self::UnsupportedSchemaVersion(version) => {
                write!(formatter, "Unsupported IFCPP schema version {version}")
            }
            Self::DuplicatePilePlanId(id) => write!(formatter, "Duplicate pile plan id '{id}'"),
            Self::InvalidPileCosts(error) => {
                write!(formatter, "{} invalid pile cost row(s)", error.errors.len())
            }
            Self::DuplicateLoadPointPositions(error) => error.fmt(formatter),
            Self::InvalidPileTipLevels(error) => error.fmt(formatter),
            Self::InvalidLoadPointGroupOverrides(error) => write!(
                formatter,
                "{} invalid load-point group override(s)",
                error.errors.len()
            ),
        }
    }
}

impl std::error::Error for IfcppError {}

impl From<JsonError> for IfcppError {
    fn from(error: JsonError) -> Self {
        Self::Json(error)
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "code", rename_all = "kebab-case")]
pub enum ProjectDocumentError {
    InvalidIlpSettings,
    InvalidJson {
        message: String,
    },
    /// A section package that cannot be read. The file is never opened as something else.
    InvalidPackage {
        message: String,
    },
    InvalidSchema {
        schema: String,
    },
    UnsupportedSchemaVersion {
        schema_version: u32,
    },
    DuplicatePilePlanId {
        pile_plan_id: String,
    },
    InvalidPileCosts {
        errors: Vec<crate::InvalidPileCostSettingsItem>,
    },
    DuplicateLoadPointPositions {
        positions: Vec<crate::DuplicateLoadPointPosition>,
    },
    InvalidPileTipLevels {
        errors: Vec<crate::InvalidProjectPileTipLevel>,
    },
    InvalidLoadPointGroupOverrides {
        errors: Vec<crate::InvalidLoadPointGroupOverride>,
    },
}

impl fmt::Display for ProjectDocumentError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidIlpSettings => write!(formatter, "Invalid ILP optimization settings"),
            Self::InvalidJson { message } => write!(formatter, "Invalid IFCPP JSON: {message}"),
            Self::InvalidPackage { message } => write!(formatter, "Invalid IFCX package: {message}"),
            Self::InvalidSchema { schema } => {
                write!(formatter, "Expected IFCPP schema, got {schema}")
            }
            Self::UnsupportedSchemaVersion { schema_version } => {
                write!(
                    formatter,
                    "Unsupported IFCPP schema version {schema_version}"
                )
            }
            Self::DuplicatePilePlanId { pile_plan_id } => {
                write!(formatter, "Duplicate pile plan id '{pile_plan_id}'")
            }
            Self::InvalidPileCosts { errors } => {
                write!(formatter, "{} invalid pile cost row(s)", errors.len())
            }
            Self::DuplicateLoadPointPositions { positions } => crate::DuplicateLoadPointPositions {
                positions: positions.clone(),
            }
            .fmt(formatter),
            Self::InvalidPileTipLevels { errors } => {
                write!(formatter, "{} invalid pile tip level(s)", errors.len())
            }
            Self::InvalidLoadPointGroupOverrides { errors } => write!(
                formatter,
                "{} invalid load-point group override(s)",
                errors.len()
            ),
        }
    }
}

impl std::error::Error for ProjectDocumentError {}

impl From<IfcppError> for ProjectDocumentError {
    fn from(error: IfcppError) -> Self {
        match error {
            IfcppError::InvalidIlpSettings => Self::InvalidIlpSettings,
            IfcppError::Json(error) => Self::InvalidJson {
                message: error.to_string(),
            },
            IfcppError::InvalidSchema(schema) => Self::InvalidSchema { schema },
            IfcppError::UnsupportedSchemaVersion(schema_version) => {
                Self::UnsupportedSchemaVersion { schema_version }
            }
            IfcppError::DuplicatePilePlanId(pile_plan_id) => {
                Self::DuplicatePilePlanId { pile_plan_id }
            }
            IfcppError::InvalidPileCosts(error) => Self::InvalidPileCosts {
                errors: error.errors,
            },
            IfcppError::DuplicateLoadPointPositions(error) => Self::DuplicateLoadPointPositions {
                positions: error.positions,
            },
            IfcppError::InvalidPileTipLevels(error) => Self::InvalidPileTipLevels {
                errors: error.values,
            },
            IfcppError::InvalidLoadPointGroupOverrides(error) => {
                Self::InvalidLoadPointGroupOverrides {
                    errors: error.errors,
                }
            }
        }
    }
}

pub fn read_project_document(
    input: &str,
) -> Result<ValidatedPilePlanProject, ProjectDocumentError> {
    read_validated_ifcpp_str(input).map_err(ProjectDocumentError::from)
}

/// Read a shared project again with the foundation advices that the user chose from it.
/// `advice` has the paths that [`ProjectOpenReport::advice`] gives.
pub fn read_project_document_with_advice(
    input: &str,
    advice: &[String],
) -> Result<ValidatedPilePlanProject, ProjectDocumentError> {
    let choice: std::collections::BTreeSet<String> = advice.iter().cloned().collect();
    let read = read_validated(input, true, Some(&choice)).map_err(ProjectDocumentError::from)?;
    let known = read.open_report.iter().flat_map(|report| &report.advice);
    let used: Vec<_> = known.filter(|advice| advice.used).collect();
    let conflict = used
        .iter()
        .find_map(|item| Some((item, item.overlaps.iter().find(|path| choice.contains(*path))?)));
    let message = if used.len() != choice.len() {
        "The project does not have this foundation advice.".to_owned()
    } else if let Some((item, other)) = conflict {
        format!(
            "Foundation advice {} has values for the same CPT, pile size and tip level as {other}. Choose one of them.",
            item.path
        )
    } else {
        return Ok(read);
    };
    Err(ProjectDocumentError::InvalidJson { message })
}

pub fn write_project_document(
    mut draft: ProjectDocumentDraft,
) -> Result<String, ProjectDocumentError> {
    normalize_draft_user_state(&mut draft);
    let mut project = PilePlanProject {
        schema: "IFCPP".to_string(),
        schema_version: CURRENT_SCHEMA_VERSION,
        application: ProjectApplication {
            name: APPLICATION_NAME.to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
        },
        metadata: draft.metadata,
        units: draft.units,
        inputs: draft.inputs,
        settings: draft.settings,
        user_state: draft.user_state,
        import_log: draft.import_log,
        ifcx_state: draft.ifcx_state,
    };
    let preserve_exact_levels = ifcx::preserved_tip_keys(&project).is_some();
    normalize_project(&mut project, preserve_exact_levels);

    write_ifcpp_string(&project).map_err(ProjectDocumentError::from)
}

fn migrate_optimizer_settings(project: &mut PilePlanProject) {
    project.settings.legacy_optimization.max_utilization =
        normalize_unit_interval(project.settings.legacy_optimization.max_utilization, 1.0);
    if project.settings.ilp_optimization.is_none() {
        project.settings.ilp_optimization =
            Some(project.settings.legacy_optimization.to_ilp_settings());
    }
    if let Some(settings) = &mut project.settings.ilp_optimization {
        settings.transition_weights.legacy_both_milli = None;
    }
    project.settings.legacy_optimization = Default::default();
}

fn normalize_project(project: &mut PilePlanProject, preserve_exact_levels: bool) {
    project.units.costs = normalize_currency_code(&project.units.costs);
    project.settings.viewer_utilization = project.settings.viewer_utilization.normalized();
    migrate_optimizer_settings(project);
    if !project
        .settings
        .load_point_grouping
        .max_edge_distance_mm
        .is_finite()
        || project.settings.load_point_grouping.max_edge_distance_mm < 0.0
    {
        project.settings.load_point_grouping.max_edge_distance_mm =
            crate::DEFAULT_MAX_GROUP_EDGE_DISTANCE_MM;
    }
    project.settings.viewer.symbol_scale_percent =
        project.settings.viewer.symbol_scale_percent.clamp(10, 200);
    if project.settings.viewer.foreground_layer != "cpts" {
        project.settings.viewer.foreground_layer = "load-points".to_string();
    }

    for plan in &mut project.user_state.pile_plans {
        plan.active_pile_sizes.sort_unstable();
        plan.active_pile_sizes.dedup();
        if !preserve_exact_levels {
            plan.active_pile_tip_levels.sort_by(|left, right| right.total_cmp(left));
            plan.active_pile_tip_levels.dedup();
        }
        plan.locked_load_point_ids.sort_unstable();
        plan.locked_load_point_ids.dedup();
    }
    for cpt_ids in project.user_state.manual_cpt_selections.values_mut() {
        cpt_ids.sort_unstable();
        cpt_ids.dedup();
    }
}

fn normalize_currency_code(value: &str) -> String {
    let normalized = value.trim().to_ascii_uppercase();
    if normalized.len() == 3 && normalized.bytes().all(|byte| byte.is_ascii_uppercase()) {
        normalized
    } else {
        "EUR".to_string()
    }
}

fn normalize_unit_interval(value: f64, fallback: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        fallback
    }
}

fn normalize_draft_user_state(draft: &mut ProjectDocumentDraft) {
    if draft.user_state.pile_plans.is_empty() {
        draft.user_state = ProjectUserState::with_default_pile_plan(
            selected_choices(&draft.active_selected_piles, None),
            std::mem::take(&mut draft.user_state.manual_cpt_selections),
            Vec::new(),
            Vec::new(),
        );
        return;
    }

    if !draft
        .user_state
        .pile_plans
        .iter()
        .any(|plan| plan.id == draft.user_state.active_pile_plan_id)
    {
        draft.user_state.active_pile_plan_id = draft.user_state.pile_plans[0].id.clone();
    }

    let active_plan = draft
        .user_state
        .active_pile_plan_mut()
        .expect("a non-empty normalized project has an active pile plan");
    let previous = std::mem::take(&mut active_plan.selected_piles);
    active_plan.selected_piles = selected_choices(&draft.active_selected_piles, Some(&previous));
    for (id, choice) in previous {
        if choice.pile.is_none() {
            active_plan.selected_piles.entry(id).or_insert(choice);
        }
    }
}

fn selected_choices(
    selected_piles: &std::collections::HashMap<u32, crate::PileConfigurationKey>,
    previous: Option<&std::collections::HashMap<u32, SelectedPileChoice>>,
) -> std::collections::HashMap<u32, SelectedPileChoice> {
    selected_piles
        .iter()
        .map(|(load_point_id, pile)| {
            let external_references = previous
                .and_then(|choices| choices.get(load_point_id))
                .filter(|choice| choice.pile.as_ref() == Some(pile))
                .map(|choice| choice.external_references.clone())
                .unwrap_or_default();
            (
                *load_point_id,
                SelectedPileChoice {
                    pile: Some(pile.clone()),
                    external_references,
                },
            )
        })
        .collect()
}

pub fn read_ifcpp_str(input: &str) -> Result<PilePlanProject, IfcppError> {
    Ok(read_validated_ifcpp_str(input)?.project)
}

pub fn read_validated_ifcpp_str(input: &str) -> Result<ValidatedPilePlanProject, IfcppError> {
    read_validated(input, true, None)
}

fn read_validated(
    input: &str,
    retain_source: bool,
    advice: Option<&std::collections::BTreeSet<String>>,
) -> Result<ValidatedPilePlanProject, IfcppError> {
    #[derive(Default, Deserialize)]
    #[serde(default)]
    struct DocumentKind {
        schema: Option<serde::de::IgnoredAny>,
        header: Option<serde::de::IgnoredAny>,
        data: Option<serde::de::IgnoredAny>,
    }

    let body = input.trim_start_matches('\u{feff}');
    let kind: DocumentKind = serde_json::from_str(body)?;
    let is_ifcx = kind.schema.is_none() && (kind.header.is_some() || kind.data.is_some());
    let mut open_report = None;
    let mut project: PilePlanProject = if is_ifcx {
        let (project, report) = ifcx::read(input, retain_source, advice)?;
        open_report = report;
        project
    } else {
        let mut value: Value = serde_json::from_str(body)?;
        migrate_legacy_project_value(&mut value);
        validate_project_value_pile_plan_ids(&value)?;
        if let Some(object) = value.as_object_mut() {
            object.remove("ifcx_state");
        }
        serde_json::from_value(value)?
    };
    validate_load_point_group_overrides(
        &project.inputs.load_points,
        &project.settings.load_point_grouping,
    )
    .map_err(IfcppError::InvalidLoadPointGroupOverrides)?;
    canonicalize_load_point_grouping_settings(&mut project.settings.load_point_grouping);
    normalize_project(&mut project, is_ifcx);
    let tip_level_keys = validate_ifcpp_project_with_keys(&project)?;
    ensure_ifcx_identity(&mut project)?;

    Ok(ValidatedPilePlanProject {
        project,
        tip_level_keys,
        open_report,
    })
}

fn validate_project_value_pile_plan_ids(value: &Value) -> Result<(), IfcppError> {
    let Some(pile_plans) = value
        .get("user_state")
        .and_then(|user_state| user_state.get("pile_plans"))
        .and_then(Value::as_array)
    else {
        return Ok(());
    };
    let mut ids = std::collections::HashSet::new();
    if let Some(duplicate_id) = pile_plans
        .iter()
        .filter_map(|plan| plan.get("id").and_then(Value::as_str))
        .find(|id| !ids.insert(*id))
    {
        return Err(IfcppError::DuplicatePilePlanId(duplicate_id.to_string()));
    }
    Ok(())
}

pub fn write_ifcpp_string(project: &PilePlanProject) -> Result<String, IfcppError> {
    let mut canonical = project.clone();
    migrate_optimizer_settings(&mut canonical);
    if canonical.schema_version < 8 {
        for plan in &mut canonical.user_state.pile_plans {
            if let Some(result) = &mut plan.ilp_result {
                result.settings.include_tension = false;
            }
        }
    }
    canonical.schema_version = canonical.schema_version.max(CURRENT_SCHEMA_VERSION);
    let keys = validate_ifcpp_project_with_keys(&canonical)?;
    canonicalize_load_point_grouping_settings(&mut canonical.settings.load_point_grouping);
    ifcx::write(&canonical, &keys)
}

fn ensure_ifcx_identity(project: &mut PilePlanProject) -> Result<(), IfcppError> {
    if project.ifcx_state.is_none() {
        project.ifcx_state = Some(serde_json::to_string(&ifcx::State::for_project(project)?)?);
    }
    Ok(())
}

pub fn validate_ifcpp_project(project: &PilePlanProject) -> Result<(), IfcppError> {
    validate_ifcpp_project_with_keys(project).map(|_| ())
}

fn validate_ifcpp_project_with_keys(
    project: &PilePlanProject,
) -> Result<crate::ProjectTipLevelKeys, IfcppError> {
    if project
        .settings
        .ilp_optimization
        .as_ref()
        .is_some_and(|s| !s.is_valid())
    {
        return Err(IfcppError::InvalidIlpSettings);
    }
    if project.schema != "IFCPP" {
        return Err(IfcppError::InvalidSchema(project.schema.clone()));
    }

    if !(1..=CURRENT_SCHEMA_VERSION).contains(&project.schema_version) {
        return Err(IfcppError::UnsupportedSchemaVersion(project.schema_version));
    }

    if project.settings.pile_head_level_m.is_some_and(|level| !level.is_finite()) {
        return Err(IfcppError::Json(<JsonError as serde::de::Error>::custom(
            "Invalid pile head level",
        )));
    }

    let mut cpt_source_ids = HashSet::new();
    for source_id in project.inputs.cpts.iter().filter_map(|cpt| cpt.source_id.as_deref()) {
        if source_id.is_empty() || source_id.trim() != source_id || !cpt_source_ids.insert(source_id) {
            return Err(IfcppError::Json(<JsonError as serde::de::Error>::custom(
                format!("Invalid or duplicate CPT source ID: {source_id:?}"),
            )));
        }
    }

    if project.inputs.pile_driving.as_ref()
        .is_some_and(|driving| !driving.is_valid(&project.inputs.load_points))
    {
        return Err(IfcppError::Json(<JsonError as serde::de::Error>::custom(
            "Invalid pile driving sources, check settings or manual statuses",
        )));
    }

    if project
        .inputs
        .load_points
        .iter()
        .any(|p| !p.tension.is_valid())
    {
        return Err(IfcppError::Json(<JsonError as serde::de::Error>::custom(
            "Invalid tension demand",
        )));
    }
    if project.inputs.bearing_capacities.iter().any(|v| v.pile_count == Some(0) || (v.missing && v.frd_kn != 0.)) {
        return Err(IfcppError::Json(<JsonError as serde::de::Error>::custom("Invalid advice applicability or missing value")));
    }
    for plan in &project.user_state.pile_plans {
        crate::pile_cap_proposals::validate_proposals(&plan.pile_cap_proposals).map_err(
            |message| IfcppError::Json(<JsonError as serde::de::Error>::custom(message)),
        )?;
    }
    let mut pile_plan_ids = std::collections::HashSet::new();
    if let Some(duplicate_id) = project
        .user_state
        .pile_plans
        .iter()
        .map(|plan| plan.id.as_str())
        .find(|id| !pile_plan_ids.insert(*id))
    {
        return Err(IfcppError::DuplicatePilePlanId(duplicate_id.to_string()));
    }

    validate_unique_load_point_positions(&project.inputs.load_points)
        .map_err(IfcppError::DuplicateLoadPointPositions)?;
    validate_load_point_group_overrides(
        &project.inputs.load_points,
        &project.settings.load_point_grouping,
    )
    .map_err(IfcppError::InvalidLoadPointGroupOverrides)?;
    validate_pile_cost_settings(&project.settings.pile_costs)
        .map_err(IfcppError::InvalidPileCosts)?;
    let preserved = if project.ifcx_state.is_some() { ifcx::State::for_project(project)?.keys } else { None };
    crate::project::validate_project_tip_levels_preserving(project, preserved.as_ref())
        .map_err(IfcppError::InvalidPileTipLevels)
}

fn migrate_legacy_project_value(value: &mut Value) {
    let original_schema_version = value
        .get("schema_version")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if (1..=6).contains(&original_schema_version) {
        if let Some(plans) = value
            .pointer_mut("/user_state/pile_plans")
            .and_then(Value::as_array_mut)
        {
            for plan in plans {
                if let Some(settings) = plan
                    .pointer_mut("/ilp_result/settings")
                    .and_then(Value::as_object_mut)
                {
                    settings.insert("include_tension".into(), Value::Bool(false));
                }
            }
        }
    }
    if (5..u64::from(CURRENT_SCHEMA_VERSION)).contains(&original_schema_version) {
        value["schema_version"] = Value::from(CURRENT_SCHEMA_VERSION);
        return;
    }
    if !matches!(original_schema_version, 1 | 2 | 3 | 4) {
        return;
    }

    if matches!(original_schema_version, 1 | 2) {
        let Some(settings) = value.get_mut("settings").and_then(Value::as_object_mut) else {
            return;
        };
        let legacy_head_level = settings
            .get_mut("pile_costs")
            .and_then(Value::as_object_mut)
            .and_then(|costs| {
                let head_level = costs.remove("pile_head_level_m");
                if let Some(items) = costs.get_mut("items").and_then(Value::as_array_mut) {
                    for item in items {
                        let Some(item) = item.as_object_mut() else {
                            continue;
                        };
                        if !item.contains_key("cost_per_m3") {
                            if let Some(cost) = item.remove("cost_per_m3_eur") {
                                item.insert("cost_per_m3".to_string(), cost);
                            }
                        }
                    }
                }
                head_level
            });
        if !settings.contains_key("pile_head_level_m") {
            settings.insert(
                "pile_head_level_m".to_string(),
                legacy_head_level.unwrap_or(Value::Null),
            );
        }
        settings.entry("viewer").or_insert_with(|| {
            serde_json::json!({
                "symbol_scale_percent": 100,
                "foreground_layer": "load-points",
                "show_grid": true,
                "show_tip_level_regions": true
            })
        });
    }

    if matches!(original_schema_version, 1 | 2 | 3) {
        migrate_legend_activation_to_schema_four(value);
    }
    migrate_grouping_to_schema_five(value);
}

fn migrate_grouping_to_schema_five(value: &mut Value) {
    let Some(settings) = value.get_mut("settings").and_then(Value::as_object_mut) else {
        return;
    };
    let grouping = settings
        .entry("load_point_grouping")
        .or_insert_with(|| {
            serde_json::to_value(crate::LoadPointGroupingSettings::default())
                .expect("default grouping settings serialize")
        })
        .as_object_mut();
    if let Some(grouping) = grouping {
        grouping
            .entry("manual_groups")
            .or_insert_with(|| Value::Array(Vec::new()));
        grouping
            .entry("ungrouped_groups")
            .or_insert_with(|| Value::Array(Vec::new()));
    }
    let viewer = settings
        .entry("viewer")
        .or_insert_with(|| serde_json::json!({}))
        .as_object_mut();
    if let Some(viewer) = viewer {
        viewer
            .entry("show_load_point_groups")
            .or_insert(Value::Bool(false));
    }
    value["schema_version"] = Value::from(CURRENT_SCHEMA_VERSION);
}

fn migrate_legend_activation_to_schema_four(value: &mut Value) {
    let (active_pile_sizes, active_pile_tip_levels) = {
        let Some(settings) = value.get_mut("settings").and_then(Value::as_object_mut) else {
            return;
        };
        let active_pile_sizes = settings
            .remove("active_pile_sizes")
            .unwrap_or_else(|| Value::Array(Vec::new()));
        let active_pile_tip_levels = settings
            .remove("active_pile_tip_levels")
            .unwrap_or_else(|| Value::Array(Vec::new()));
        if let Some(optimization) = settings
            .get_mut("optimization")
            .and_then(Value::as_object_mut)
        {
            optimization.remove("enabled_pile_sizes");
            optimization.remove("enabled_pile_tip_levels");
            optimization.insert(
                "candidate_source".to_string(),
                Value::String("all_available".to_string()),
            );
        }
        (active_pile_sizes, active_pile_tip_levels)
    };

    let Some(user_state) = value.get_mut("user_state").and_then(Value::as_object_mut) else {
        return;
    };
    let needs_default_plan = user_state
        .get("pile_plans")
        .and_then(Value::as_array)
        .is_none_or(Vec::is_empty);
    if needs_default_plan {
        let selected_piles = user_state
            .remove("selected_piles")
            .unwrap_or_else(|| serde_json::json!({}));
        user_state.insert(
            "pile_plans".to_string(),
            serde_json::json!([{
                "id": "pile-plan-1",
                "name": "Pile plan 1",
                "selected_piles": selected_piles,
                "locked_load_point_ids": [],
                "optimization_unassigned": {}
            }]),
        );
        user_state.insert(
            "active_pile_plan_id".to_string(),
            Value::String("pile-plan-1".to_string()),
        );
    }
    if let Some(plans) = user_state
        .get_mut("pile_plans")
        .and_then(Value::as_array_mut)
    {
        for plan in plans {
            let Some(plan) = plan.as_object_mut() else {
                continue;
            };
            plan.insert("active_pile_sizes".to_string(), active_pile_sizes.clone());
            plan.insert(
                "active_pile_tip_levels".to_string(),
                active_pile_tip_levels.clone(),
            );
        }
    }
    value["schema_version"] = Value::from(4);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    use crate::{
        CptSelectionAlgorithm, CptSelectionSettings, LegacyOptimizationSettings, PileCostSettings,
        PileCostSettingsItem, PileCostShape, ProjectApplication, ProjectImportLogEntry,
        ProjectInputs, ProjectMetadata, ProjectSettings, ProjectUnits, ProjectUserState,
    };

    #[test]
    fn reads_and_writes_ifcx_project_json() {
        let project = project_fixture();
        let json = write_ifcpp_string(&project).expect("project writes");
        let mut parsed = read_ifcpp_str(&json).expect("project reads");
        parsed.ifcx_state = None;
        assert_eq!(parsed, project);
        assert!(json.contains("\"format\": \"IFCPP\""));
    }

    #[test]
    fn round_trips_load_point_grouping_settings() {
        let mut project = project_fixture();
        project.inputs.load_points = vec![
            crate::ProjectLoadPoint {
                id: 1,
                name: "A".to_string(),
                x_mm: 0.0,
                y_mm: 0.0,
                design_load_kn: 100.0,
                tension: Default::default(),
            },
            crate::ProjectLoadPoint {
                id: 2,
                name: "B".to_string(),
                x_mm: 500.0,
                y_mm: 0.0,
                design_load_kn: 100.0,
                tension: Default::default(),
            },
            crate::ProjectLoadPoint {
                id: 3,
                name: "C".to_string(),
                x_mm: 1_000.0,
                y_mm: 0.0,
                design_load_kn: 100.0,
                tension: Default::default(),
            },
        ];
        project.settings.load_point_grouping.automatic = false;
        project.settings.load_point_grouping.max_edge_distance_mm = 2_500.0;
        project.settings.load_point_grouping.manual_groups = vec![crate::LoadPointGroupOverride {
            load_point_ids: vec![1, 2],
        }];
        project.settings.load_point_grouping.ungrouped_groups =
            vec![crate::LoadPointGroupOverride {
                load_point_ids: vec![3],
            }];
        project.settings.viewer.show_load_point_groups = true;

        let json = write_ifcpp_string(&project).expect("project writes");
        let parsed = read_ifcpp_str(&json).expect("project reads");

        assert_eq!(
            parsed.settings.load_point_grouping,
            project.settings.load_point_grouping
        );
        assert!(parsed.settings.viewer.show_load_point_groups);
    }

    #[test]
    fn schema_four_migrates_with_empty_group_overrides_and_hidden_contours() {
        let project = project_fixture();
        let mut value = serde_json::to_value(project).expect("fixture serializes");
        value["schema_version"] = serde_json::json!(4);
        value["settings"]["load_point_grouping"]
            .as_object_mut()
            .expect("group settings object")
            .remove("manual_groups");
        value["settings"]["load_point_grouping"]
            .as_object_mut()
            .expect("group settings object")
            .remove("ungrouped_groups");
        value["settings"]["viewer"]
            .as_object_mut()
            .expect("viewer settings object")
            .remove("show_load_point_groups");

        let restored = read_ifcpp_str(&value.to_string()).expect("schema four migrates");

        assert_eq!(restored.schema_version, CURRENT_SCHEMA_VERSION);
        assert!(restored
            .settings
            .load_point_grouping
            .manual_groups
            .is_empty());
        assert!(restored
            .settings
            .load_point_grouping
            .ungrouped_groups
            .is_empty());
        assert!(!restored.settings.viewer.show_load_point_groups);
    }

    #[test]
    fn schema_five_rejects_malformed_group_overrides() {
        use crate::InvalidLoadPointGroupOverrideReason;

        let cases = [
            (
                vec![crate::LoadPointGroupOverride {
                    load_point_ids: vec![1, 1],
                }],
                vec![],
                InvalidLoadPointGroupOverrideReason::DuplicateMember,
            ),
            (
                vec![crate::LoadPointGroupOverride {
                    load_point_ids: vec![1, 99],
                }],
                vec![],
                InvalidLoadPointGroupOverrideReason::UnknownLoadPoint,
            ),
            (
                vec![crate::LoadPointGroupOverride {
                    load_point_ids: vec![1],
                }],
                vec![],
                InvalidLoadPointGroupOverrideReason::ManualGroupTooSmall,
            ),
            (
                vec![
                    crate::LoadPointGroupOverride {
                        load_point_ids: vec![1, 2],
                    },
                    crate::LoadPointGroupOverride {
                        load_point_ids: vec![2, 3],
                    },
                ],
                vec![],
                InvalidLoadPointGroupOverrideReason::OverlappingManualGroups,
            ),
            (
                vec![crate::LoadPointGroupOverride {
                    load_point_ids: vec![1, 3],
                }],
                vec![],
                InvalidLoadPointGroupOverrideReason::DisconnectedManualGroup,
            ),
            (
                vec![],
                vec![
                    crate::LoadPointGroupOverride {
                        load_point_ids: vec![1, 2],
                    },
                    crate::LoadPointGroupOverride {
                        load_point_ids: vec![2, 1],
                    },
                ],
                InvalidLoadPointGroupOverrideReason::DuplicateRecord,
            ),
        ];

        for (manual_groups, ungrouped_groups, expected_reason) in cases {
            let mut project = project_fixture();
            project.inputs.load_points = vec![
                crate::ProjectLoadPoint {
                    id: 1,
                    name: "A".to_string(),
                    x_mm: 0.0,
                    y_mm: 0.0,
                    design_load_kn: 100.0,
                    tension: Default::default(),
                },
                crate::ProjectLoadPoint {
                    id: 2,
                    name: "B".to_string(),
                    x_mm: 500.0,
                    y_mm: 0.0,
                    design_load_kn: 100.0,
                    tension: Default::default(),
                },
                crate::ProjectLoadPoint {
                    id: 3,
                    name: "C".to_string(),
                    x_mm: 1_000.0,
                    y_mm: 0.0,
                    design_load_kn: 100.0,
                    tension: Default::default(),
                },
            ];
            project.settings.load_point_grouping.manual_groups = manual_groups;
            project.settings.load_point_grouping.ungrouped_groups = ungrouped_groups;

            let error = read_ifcpp_str(
                &serde_json::to_string(&project).expect("invalid fixture serializes"),
            )
            .expect_err("malformed overrides are rejected");
            let IfcppError::InvalidLoadPointGroupOverrides(error) = error else {
                panic!("expected group override validation error");
            };
            assert_eq!(error.errors[0].reason, expected_reason);
        }
    }

    #[test]
    fn missing_load_point_grouping_settings_use_the_current_default() {
        let mut value = serde_json::to_value(project_fixture()).expect("fixture serializes");
        value["settings"]
            .as_object_mut()
            .expect("settings are an object")
            .remove("load_point_grouping");

        let parsed = read_ifcpp_str(&serde_json::to_string(&value).expect("JSON writes"))
            .expect("project reads");

        assert_eq!(
            parsed.settings.load_point_grouping,
            crate::LoadPointGroupingSettings::default()
        );
    }

    #[test]
    fn rejects_non_ifcpp_schema() {
        let mut project = project_fixture();
        project.schema = "IFC".to_string();
        let error = write_ifcpp_string(&project).expect_err("schema is rejected");

        assert_eq!(error.to_string(), "Expected IFCPP schema, got IFC");
    }

    #[test]
    fn rejects_unsupported_schema_version() {
        let mut project = project_fixture();
        project.schema_version = 99;
        let error = write_ifcpp_string(&project).expect_err("version is rejected");

        assert_eq!(error.to_string(), "Unsupported IFCPP schema version 99");
    }

    #[test]
    fn preserves_embedded_driving_sources_and_settings_through_project_writes() {
        let mut value = serde_json::to_value(project_fixture()).unwrap();
        value["schema_version"] = serde_json::json!(8);
        let legacy = read_project_document(&value.to_string()).unwrap().project;
        assert_eq!(legacy.schema_version, CURRENT_SCHEMA_VERSION);
        assert!(legacy.inputs.pile_driving.is_none());

        value["schema_version"] = serde_json::json!(CURRENT_SCHEMA_VERSION);
        value["inputs"]["load_points"] = serde_json::json!([
            {"id": 101, "name": "101", "x_mm": 0.0, "y_mm": 0.0, "design_load_kn": 100.0}
        ]);
        value["inputs"]["pile_driving"] = serde_json::json!({
            "files": [
                {"id": "day-1", "file_name": "day-1.csv", "format": "csv", "data_base64": "cGFhbG51bW1lcgoxNQo=",
                 "overrides": {"ignore_csv_leading_zeros": true}},
                {"id": "day-2", "file_name": "day-2.xlsx", "format": "xlsx", "data_base64": "UEsDBA==",
                 "overrides": {"match_by": "location-id", "table": {"sheet_name": "Daily records"}}}
            ],
            "shared_match_by": "revit-mark",
            "shared_ignore_csv_leading_zeros": false,
            "shared_table": {"headers": ["Pile"], "settings": {"has_headers": true}},
            "check_settings": {"neighborhood_tolerance_pct": 12.5},
            "manual_statuses": [{"load_point_id": 101, "status": "doubtful"}]
        });
        let project = read_project_document(&value.to_string()).unwrap().project;
        let written = write_project_document(ProjectDocumentDraft::from_project(&project)).unwrap();
        let saved = serde_json::to_value(read_ifcpp_str(&written).unwrap()).unwrap();
        let driving = &saved["inputs"]["pile_driving"];
        assert_eq!(driving["files"][0]["data_base64"], "cGFhbG51bW1lcgoxNQo=");
        assert_eq!(driving["files"][0]["overrides"]["ignore_csv_leading_zeros"], true);
        assert_eq!(driving["files"][1]["overrides"]["table"]["sheet_name"], "Daily records");
        assert_eq!(driving["shared_match_by"], "revit-mark");
        assert_eq!(driving["shared_ignore_csv_leading_zeros"], false);
        assert_eq!(driving["shared_table"]["settings"]["has_headers"], true);
        assert_eq!(driving["check_settings"]["neighborhood_tolerance_pct"], 12.5);
        assert_eq!(driving["check_settings"]["energy_window_increments"], 4);
        assert_eq!(driving["check_settings"]["neighborhood_window_increments"], 6);
        assert_eq!(driving["check_settings"]["neighborhood_minimum_peers"], 3);
        assert_eq!(driving["check_settings"]["neighborhood_cpt_matching"], "allow-one-missing");
        assert_eq!(driving["manual_statuses"], value["inputs"]["pile_driving"]["manual_statuses"]);
        assert_eq!(read_project_document(&written).unwrap().project.inputs, project.inputs);

        value["inputs"]["pile_driving"]["check_settings"]["energy_window_increments"] = serde_json::json!(7);
        value["inputs"]["pile_driving"]["check_settings"]["neighborhood_window_increments"] =
            serde_json::json!(3);
        value["inputs"]["pile_driving"]["check_settings"]["neighborhood_minimum_peers"] =
            serde_json::json!(5);
        value["inputs"]["pile_driving"]["check_settings"]["neighborhood_cpt_matching"] =
            serde_json::json!("include-all");
        let reason = serde_json::json!("Meetstaat nagekeken.\nAfwijking door landmeter bevestigd.");
        value["inputs"]["pile_driving"]["manual_statuses"][0]["reason"] = reason.clone();
        let project = read_project_document(&value.to_string()).unwrap().project;
        let written = write_project_document(ProjectDocumentDraft::from_project(&project)).unwrap();
        let saved = serde_json::to_value(read_ifcpp_str(&written).unwrap()).unwrap();
        assert_eq!(saved["inputs"]["pile_driving"]["check_settings"]["energy_window_increments"], 7);
        assert_eq!(saved["inputs"]["pile_driving"]["check_settings"]["neighborhood_window_increments"], 3);
        assert_eq!(saved["inputs"]["pile_driving"]["check_settings"]["neighborhood_minimum_peers"], 5);
        assert_eq!(saved["inputs"]["pile_driving"]["check_settings"]["neighborhood_cpt_matching"], "include-all");
        assert_eq!(saved["inputs"]["pile_driving"]["manual_statuses"][0]["reason"], reason);
    }

    #[test]
    fn read_and_write_reject_duplicate_load_point_positions() {
        let mut project = project_fixture();
        project.inputs.load_points = vec![
            crate::ProjectLoadPoint {
                id: 1,
                name: "Original position".to_string(),
                x_mm: 10.0,
                y_mm: 20.0,
                design_load_kn: 100.0,
                tension: Default::default(),
            },
            crate::ProjectLoadPoint {
                id: 99,
                name: "Duplicate position".to_string(),
                x_mm: 10.0,
                y_mm: 20.0,
                design_load_kn: 200.0,
                tension: Default::default(),
            },
        ];

        let write_error = write_ifcpp_string(&project).expect_err("write must reject duplicates");
        assert!(matches!(
            write_error,
            IfcppError::DuplicateLoadPointPositions(_)
        ));

        let json = serde_json::to_string(&project).expect("fixture JSON writes");
        let read_error = read_ifcpp_str(&json).expect_err("read must reject duplicates");
        let IfcppError::DuplicateLoadPointPositions(duplicates) = read_error else {
            panic!("expected duplicate-position error");
        };
        assert_eq!(duplicates.positions.len(), 1);
        assert_eq!(
            duplicates.positions[0]
                .load_points
                .iter()
                .map(|member| member.id)
                .collect::<Vec<_>>(),
            vec![1, 99]
        );
    }

    #[test]
    fn read_and_write_reject_imprecise_persisted_tip_levels_with_context() {
        let mut bearing_capacity_project = project_fixture();
        bearing_capacity_project
            .inputs
            .bearing_capacities
            .push(crate::ProjectBearingCapacity {
                pile_count: None,
                missing: false,
                cpt_id: 61,
                pile_tip_level_m: -18.5004,
                pile_size_mm: 290,
                frd_kn: 700.0,
                direction: Default::default(),
            });
        assert_invalid_tip_context(
            &bearing_capacity_project,
            ProjectPileTipLevelContext::BearingCapacity {
                index: 0,
                cpt_id: 61,
                pile_size_mm: 290,
            },
        );

        let mut activation_project = project_fixture();
        activation_project.user_state.pile_plans[0].active_pile_tip_levels = vec![-18.5004];
        assert_invalid_tip_context(
            &activation_project,
            ProjectPileTipLevelContext::PilePlanActive {
                plan_id: "pile-plan-1".to_string(),
                index: 0,
            },
        );

        let mut legend_project = project_fixture();
        legend_project.settings.pile_legend = Some(
            serde_json::from_value(serde_json::json!({
                "encoding_mode": "size-symbol-tip-color",
                "pile_sizes": [],
                "pile_tip_levels": [{
                    "value": -18.5004,
                    "symbol": { "base_shape": "circle", "fill_pattern": "full" },
                    "color": "#000000"
                }]
            }))
            .unwrap(),
        );
        assert_invalid_tip_context(
            &legend_project,
            ProjectPileTipLevelContext::Legend { index: 0 },
        );
    }

    #[test]
    fn read_and_write_reject_invalid_pile_costs_with_row_context() {
        let cases = [
            (0, 100.0, "non-positive-pile-size"),
            (290, -1.0, "negative-cost"),
            (290, f64::NAN, "non-finite-cost"),
        ];

        for (pile_size_mm, cost_per_m3, expected_reason) in cases {
            let mut project = project_fixture();
            project.settings.pile_costs.items = vec![PileCostSettingsItem {
                pile_size_mm,
                shape: PileCostShape::Round,
                cost_per_m3,
            }];

            let write_error = write_project_document(ProjectDocumentDraft::from_project(&project))
                .expect_err("invalid pile costs are rejected on write");
            let serialized = serde_json::to_value(write_error).expect("error serializes");
            assert_eq!(serialized["code"], "invalid-pile-costs");
            assert_eq!(serialized["errors"][0]["index"], 0);
            assert_eq!(serialized["errors"][0]["pile_size_mm"], pile_size_mm);
            assert_eq!(serialized["errors"][0]["reason"], expected_reason);

            if cost_per_m3.is_finite() {
                let json = serde_json::to_string(&project).expect("fixture JSON writes");
                let read_error = read_project_document(&json)
                    .expect_err("invalid persisted pile costs are rejected on read");
                assert_eq!(
                    serde_json::to_value(read_error).expect("error serializes")["code"],
                    "invalid-pile-costs"
                );
            }
        }

        let mut duplicate = project_fixture();
        duplicate.settings.pile_costs.items = vec![
            PileCostSettingsItem {
                pile_size_mm: 290,
                shape: PileCostShape::Round,
                cost_per_m3: 100.0,
            },
            PileCostSettingsItem {
                pile_size_mm: 290,
                shape: PileCostShape::Square,
                cost_per_m3: 110.0,
            },
        ];
        let duplicate_error =
            write_project_document(ProjectDocumentDraft::from_project(&duplicate))
                .expect_err("duplicate pile costs are rejected");
        let serialized = serde_json::to_value(duplicate_error).expect("error serializes");
        assert_eq!(serialized["errors"][0]["index"], 1);
        assert_eq!(serialized["errors"][0]["reason"], "duplicate-pile-size");
    }

    #[test]
    fn supported_schema_versions_keep_quarter_metre_tip_levels() {
        for schema_version in 1..=CURRENT_SCHEMA_VERSION {
            let mut project = project_fixture();
            project.schema_version = schema_version;
            project.user_state.pile_plans[0].active_pile_tip_levels = vec![-18.25];
            let mut value = serde_json::to_value(&project).unwrap();
            if schema_version < 4 {
                value["settings"]["active_pile_sizes"] = serde_json::json!([]);
                value["settings"]["active_pile_tip_levels"] = serde_json::json!([-18.25]);
            }
            let json = serde_json::to_string(&value).unwrap();
            let restored = read_ifcpp_str(&json).unwrap();

            assert_eq!(restored.schema_version, CURRENT_SCHEMA_VERSION);
            assert_eq!(
                restored.user_state.pile_plans[0].active_pile_tip_levels,
                vec![-18.25]
            );
        }
    }

    #[test]
    fn supported_versions_produce_canonical_project_semantics() {
        for schema_version in 1..=CURRENT_SCHEMA_VERSION {
            let mut value = serde_json::to_value(project_fixture()).expect("fixture serializes");
            value["schema_version"] = serde_json::json!(schema_version);
            value["settings"]
                .as_object_mut()
                .expect("settings are an object")
                .remove("load_point_grouping");
            value["settings"]["active_pile_sizes"] = serde_json::json!([290]);
            value["settings"]["active_pile_tip_levels"] = serde_json::json!([-18.25]);
            value["user_state"]["manual_cpt_selections"] = serde_json::json!({ "1": [61] });

            let selected_piles = serde_json::json!({
                "1": {
                    "pile": {
                        "pile_size_mm": 290,
                        "pile_tip_level_m_key": -18_250
                    },
                    "external_references": []
                }
            });
            if schema_version == 1 {
                let user_state = value["user_state"]
                    .as_object_mut()
                    .expect("user state is an object");
                user_state.remove("pile_plans");
                user_state.remove("active_pile_plan_id");
                user_state.insert("selected_piles".to_string(), selected_piles);
            } else {
                value["user_state"]["pile_plans"] = serde_json::json!([{
                    "id": "basis",
                    "name": "Basis",
                    "active_pile_sizes": [290],
                    "active_pile_tip_levels": [-18.25],
                    "selected_piles": selected_piles,
                    "locked_load_point_ids": [1]
                }]);
                value["user_state"]["active_pile_plan_id"] = serde_json::json!("basis");
            }

            if schema_version <= 2 {
                let settings = value["settings"]
                    .as_object_mut()
                    .expect("settings are an object");
                settings.remove("pile_head_level_m");
                settings.remove("viewer");
                settings["pile_costs"]["pile_head_level_m"] = serde_json::json!(-1.25);
                settings["pile_costs"]["items"][0]["cost_per_m3_eur"] = serde_json::json!(225.0);
                settings["pile_costs"]["items"][0]
                    .as_object_mut()
                    .expect("cost row is an object")
                    .remove("cost_per_m3");
            } else {
                value["settings"]["pile_head_level_m"] = serde_json::json!(-1.25);
                value["settings"]["pile_costs"]["items"][0]["cost_per_m3"] =
                    serde_json::json!(225.0);
            }

            let restored = read_validated_ifcpp_str(
                &serde_json::to_string(&value).expect("legacy JSON writes"),
            )
            .expect("supported project reads")
            .project;

            assert_eq!(restored.schema_version, CURRENT_SCHEMA_VERSION, "schema {schema_version}");
            assert_eq!(
                restored.settings.load_point_grouping,
                crate::LoadPointGroupingSettings::default(),
                "schema {schema_version}",
            );
            assert_eq!(restored.settings.pile_head_level_m, Some(-1.25));
            assert_eq!(restored.settings.pile_costs.items[0].cost_per_m3, 225.0);
            assert_eq!(restored.settings.viewer_utilization.minimum, 0.0);
            assert_eq!(restored.settings.viewer_utilization.maximum, 1.0);
            assert_eq!(restored.user_state.pile_plans.len(), 1);
            assert_eq!(
                restored.user_state.pile_plans[0].active_pile_sizes,
                vec![290]
            );
            assert_eq!(
                restored.user_state.pile_plans[0].active_pile_tip_levels,
                vec![-18.25]
            );
            assert_eq!(
                restored.user_state.pile_plans[0]
                    .selected_piles
                    .get(&1)
                    .and_then(|choice| choice.pile.as_ref())
                    .map(|pile| pile.pile_tip_level_mm),
                Some(-18_250),
            );
            assert_eq!(
                restored.user_state.manual_cpt_selections.get(&1),
                Some(&vec![61]),
            );
            assert_eq!(
                restored.user_state.pile_plans[0].locked_load_point_ids,
                if schema_version == 1 { vec![] } else { vec![1] },
            );
        }
    }

    #[test]
    fn project_document_read_returns_structured_errors() {
        let invalid_json = read_project_document("{").expect_err("invalid JSON is rejected");
        assert_eq!(project_error_code(&invalid_json), "invalid-json");

        let mut invalid_schema = project_fixture();
        invalid_schema.schema = "IFC".to_string();
        let invalid_schema = read_project_document(
            &serde_json::to_string(&invalid_schema).expect("fixture JSON writes"),
        )
        .expect_err("invalid schema is rejected");
        assert_eq!(project_error_code(&invalid_schema), "invalid-schema");

        let mut unsupported = project_fixture();
        unsupported.schema_version = 99;
        let unsupported = read_project_document(
            &serde_json::to_string(&unsupported).expect("fixture JSON writes"),
        )
        .expect_err("unsupported schema is rejected");
        assert_eq!(
            project_error_code(&unsupported),
            "unsupported-schema-version"
        );

        let mut duplicate_positions = project_fixture();
        duplicate_positions.inputs.load_points = vec![
            crate::ProjectLoadPoint {
                id: 1,
                name: "First".to_string(),
                x_mm: 10.0,
                y_mm: 20.0,
                design_load_kn: 100.0,
                tension: Default::default(),
            },
            crate::ProjectLoadPoint {
                id: 2,
                name: "Second".to_string(),
                x_mm: 10.0,
                y_mm: 20.0,
                design_load_kn: 200.0,
                tension: Default::default(),
            },
        ];
        let duplicate_positions = read_project_document(
            &serde_json::to_string(&duplicate_positions).expect("fixture JSON writes"),
        )
        .expect_err("duplicate positions are rejected");
        let serialized = serde_json::to_value(&duplicate_positions).expect("error serializes");
        assert_eq!(serialized["code"], "duplicate-load-point-positions");
        assert_eq!(serialized["positions"][0]["load_points"][1]["id"], 2);

        let mut invalid_tip_level = project_fixture();
        invalid_tip_level.user_state.pile_plans[0].active_pile_tip_levels = vec![-18.5004];
        let invalid_tip_level = read_project_document(
            &serde_json::to_string(&invalid_tip_level).expect("fixture JSON writes"),
        )
        .expect_err("invalid tip level is rejected");
        let serialized = serde_json::to_value(&invalid_tip_level).expect("error serializes");
        assert_eq!(serialized["code"], "invalid-pile-tip-levels");
        assert_eq!(
            serialized["errors"][0]["context"]["kind"],
            "pile-plan-active"
        );

        let mut duplicate_plans =
            serde_json::to_value(project_fixture()).expect("fixture serializes");
        let duplicate = duplicate_plans["user_state"]["pile_plans"][0].clone();
        duplicate_plans["user_state"]["pile_plans"] =
            serde_json::json!([duplicate.clone(), duplicate]);
        let duplicate_plans = read_project_document(
            &serde_json::to_string(&duplicate_plans).expect("fixture JSON writes"),
        )
        .expect_err("duplicate plan IDs are rejected");
        let serialized = serde_json::to_value(&duplicate_plans).expect("error serializes");
        assert_eq!(serialized["code"], "duplicate-pile-plan-id");
        assert_eq!(serialized["pile_plan_id"], "pile-plan-1");
    }

    #[test]
    fn project_document_read_returns_normalized_canonical_settings() {
        let mut project = project_fixture();
        project.units.costs = " usd ".to_string();
        project.settings.viewer.symbol_scale_percent = 250;
        project.settings.viewer.foreground_layer = "future-layer".to_string();
        project.settings.load_point_grouping.max_edge_distance_mm = -5.0;
        project.user_state.pile_plans[0].active_pile_sizes = vec![320, 290, 320];
        project.user_state.pile_plans[0].active_pile_tip_levels = vec![-18.0, -17.5, -18.0];
        project.user_state.pile_plans[0].locked_load_point_ids = vec![2, 1, 2];
        project.user_state.manual_cpt_selections = HashMap::from([(1, vec![10, 9, 10])]);

        let restored =
            read_project_document(&serde_json::to_string(&project).expect("fixture JSON writes"))
                .expect("project reads")
                .project;

        assert_eq!(restored.units.costs, "USD");
        assert_eq!(restored.settings.viewer.symbol_scale_percent, 200);
        assert_eq!(restored.settings.viewer.foreground_layer, "load-points");
        assert_eq!(
            restored.settings.load_point_grouping.max_edge_distance_mm,
            1_200.0
        );
        assert_eq!(
            restored.user_state.pile_plans[0].active_pile_sizes,
            vec![290, 320]
        );
        assert_eq!(
            restored.user_state.pile_plans[0].active_pile_tip_levels,
            vec![-17.5, -18.0]
        );
        assert_eq!(
            restored.user_state.pile_plans[0].locked_load_point_ids,
            vec![1, 2]
        );
        assert_eq!(restored.user_state.manual_cpt_selections[&1], vec![9, 10]);
    }

    #[test]
    fn project_document_write_owns_header_normalization_and_active_plan_fallback() {
        let mut project = project_fixture();
        project.schema = "legacy-value-ignored-by-draft".to_string();
        project.schema_version = 1;
        project.application.name = "Old writer".to_string();
        project.application.version = "0.0.1".to_string();
        project.settings.viewer_utilization.minimum = 1.2;
        project.settings.viewer_utilization.maximum = -0.1;
        project.settings.legacy_optimization.max_utilization = 1.4;
        project.units.costs = " gbp ".to_string();
        project.settings.viewer.symbol_scale_percent = 250;
        project.settings.viewer.foreground_layer = "future-layer".to_string();
        project.settings.load_point_grouping.max_edge_distance_mm = -1.0;
        project.user_state.pile_plans[0].active_pile_sizes = vec![320, 290, 320];
        project.user_state.pile_plans[0].active_pile_tip_levels = vec![-18.0, -17.5, -18.0];
        project.user_state.pile_plans[0].locked_load_point_ids = vec![2, 1, 2];
        project.user_state.manual_cpt_selections = HashMap::from([(1, vec![10, 9, 10])]);
        project.user_state.pile_plans[0].selected_piles.insert(
            1,
            crate::SelectedPileChoice {
                pile: Some(crate::PileConfigurationKey {
                    pile_size_mm: 290,
                    pile_tip_level_mm: -18_000,
                }),
                external_references: Vec::new(),
            },
        );
        project.user_state.active_pile_plan_id = "missing".to_string();

        let text = write_project_document(ProjectDocumentDraft::from_project(&project))
            .expect("document writes");
        let value = serde_json::to_value(read_ifcpp_str(&text).unwrap()).unwrap();

        assert_eq!(value["schema"], "IFCPP");
        assert_eq!(value["schema_version"], CURRENT_SCHEMA_VERSION);
        assert_eq!(value["application"]["name"], "Open Pile Plan Studio");
        assert_eq!(value["application"]["version"], env!("CARGO_PKG_VERSION"));
        assert_eq!(value["user_state"]["active_pile_plan_id"], "pile-plan-1");
        assert_eq!(value["settings"]["viewer_utilization"]["minimum"], 0.0);
        assert_eq!(value["settings"]["viewer_utilization"]["maximum"], 1.0);
        assert!(value["settings"].get("optimization").is_none());
        assert_eq!(value["units"]["costs"], "GBP");
        assert_eq!(value["settings"]["viewer"]["symbol_scale_percent"], 200);
        assert_eq!(
            value["settings"]["viewer"]["foreground_layer"],
            "load-points"
        );
        assert_eq!(
            value["settings"]["load_point_grouping"]["max_edge_distance_mm"],
            1_200.0
        );
        assert_eq!(
            value["user_state"]["pile_plans"][0]["active_pile_sizes"],
            serde_json::json!([290, 320])
        );
        assert_eq!(
            value["user_state"]["pile_plans"][0]["active_pile_tip_levels"],
            serde_json::json!([-17.5, -18.0])
        );
        assert_eq!(
            value["user_state"]["pile_plans"][0]["locked_load_point_ids"],
            serde_json::json!([1, 2])
        );
        assert_eq!(
            value["user_state"]["manual_cpt_selections"]["1"],
            serde_json::json!([9, 10])
        );
        assert_eq!(
            value["user_state"]["pile_plans"][0]["selected_piles"]["1"]["pile"]["pile_size_mm"],
            290,
        );
    }

    #[test]
    fn reads_projects_written_with_the_previous_application_name() {
        let mut project = project_fixture();
        project.application.name = "Pile Plan Studio".to_string();

        let text = serde_json::to_string(&project).expect("legacy project fixture writes");
        let restored = read_project_document(&text).expect("legacy application name is supported");

        assert_eq!(restored.project.application.name, "Pile Plan Studio");
    }

    #[test]
    fn project_document_write_preserves_only_matching_assignment_references() {
        let mut project = project_fixture();
        project.user_state.pile_plans[0].selected_piles = HashMap::from([
            (
                1,
                crate::SelectedPileChoice {
                    pile: Some(crate::PileConfigurationKey {
                        pile_size_mm: 290,
                        pile_tip_level_mm: -18_000,
                    }),
                    external_references: vec![crate::ExternalReference {
                        source_file: Some("model.ifc".to_string()),
                        global_id: Some("unchanged".to_string()),
                        entity: Some("IfcPile".to_string()),
                        description: None,
                    }],
                },
            ),
            (
                2,
                crate::SelectedPileChoice {
                    pile: Some(crate::PileConfigurationKey {
                        pile_size_mm: 290,
                        pile_tip_level_mm: -18_000,
                    }),
                    external_references: vec![crate::ExternalReference {
                        source_file: Some("model.ifc".to_string()),
                        global_id: Some("changed".to_string()),
                        entity: Some("IfcPile".to_string()),
                        description: None,
                    }],
                },
            ),
        ]);
        let mut draft = ProjectDocumentDraft::from_project(&project);
        draft.active_selected_piles.insert(
            2,
            crate::PileConfigurationKey {
                pile_size_mm: 320,
                pile_tip_level_mm: -18_000,
            },
        );

        let restored =
            read_project_document(&write_project_document(draft).expect("document writes"))
                .expect("written document reads")
                .project;
        let plan = restored
            .user_state
            .active_pile_plan()
            .expect("active plan exists");

        assert_eq!(plan.selected_piles[&1].external_references.len(), 1);
        assert!(plan.selected_piles[&2].external_references.is_empty());
        assert_eq!(
            plan.selected_piles[&2]
                .pile
                .as_ref()
                .expect("changed pile remains assigned")
                .pile_size_mm,
            320,
        );
    }

    #[test]
    fn project_document_write_creates_one_default_plan_for_an_empty_draft() {
        let project = project_fixture();
        let mut draft = ProjectDocumentDraft::from_project(&project);
        draft.user_state.pile_plans.clear();
        draft.user_state.active_pile_plan_id = "missing".to_string();

        let restored =
            read_project_document(&write_project_document(draft).expect("document writes"))
                .expect("written document reads")
                .project;

        assert_eq!(restored.user_state.pile_plans.len(), 1);
        assert_eq!(restored.user_state.active_pile_plan_id, "pile-plan-1");
    }

    #[test]
    fn project_document_write_is_stable_for_map_insertion_order() {
        let project = project_fixture();
        let mut left = ProjectDocumentDraft::from_project(&project);
        left.user_state.manual_cpt_selections = HashMap::new();
        left.user_state.manual_cpt_selections.insert(2, vec![20]);
        left.user_state.manual_cpt_selections.insert(1, vec![10]);

        let mut right = ProjectDocumentDraft::from_project(&project);
        right.user_state.manual_cpt_selections = HashMap::new();
        right.user_state.manual_cpt_selections.insert(1, vec![10]);
        right.user_state.manual_cpt_selections.insert(2, vec![20]);

        assert_eq!(
            write_project_document(left).expect("left document writes"),
            write_project_document(right).expect("right document writes"),
        );
    }

    #[test]
    fn project_document_write_returns_the_same_structured_validation_errors() {
        let mut duplicate_positions = project_fixture();
        duplicate_positions.inputs.load_points = vec![
            crate::ProjectLoadPoint {
                id: 1,
                name: "First".to_string(),
                x_mm: 10.0,
                y_mm: 20.0,
                design_load_kn: 100.0,
                tension: Default::default(),
            },
            crate::ProjectLoadPoint {
                id: 2,
                name: "Second".to_string(),
                x_mm: 10.0,
                y_mm: 20.0,
                design_load_kn: 200.0,
                tension: Default::default(),
            },
        ];
        let duplicate_positions =
            write_project_document(ProjectDocumentDraft::from_project(&duplicate_positions))
                .expect_err("duplicate positions are rejected");
        assert_eq!(
            project_error_code(&duplicate_positions),
            "duplicate-load-point-positions"
        );

        let mut invalid_tip_level = project_fixture();
        invalid_tip_level.user_state.pile_plans[0].active_pile_tip_levels = vec![-18.5004];
        let invalid_tip_level =
            write_project_document(ProjectDocumentDraft::from_project(&invalid_tip_level))
                .expect_err("invalid tip level is rejected");
        assert_eq!(
            project_error_code(&invalid_tip_level),
            "invalid-pile-tip-levels"
        );

        let project = project_fixture();
        let mut duplicate_plans = ProjectDocumentDraft::from_project(&project);
        duplicate_plans
            .user_state
            .pile_plans
            .push(duplicate_plans.user_state.pile_plans[0].clone());
        let duplicate_plans =
            write_project_document(duplicate_plans).expect_err("duplicate plan IDs are rejected");
        assert_eq!(
            project_error_code(&duplicate_plans),
            "duplicate-pile-plan-id"
        );
    }

    fn project_error_code(error: &ProjectDocumentError) -> String {
        serde_json::to_value(error).expect("error serializes")["code"]
            .as_str()
            .expect("error has a string code")
            .to_string()
    }

    fn assert_invalid_tip_context(
        project: &PilePlanProject,
        expected_context: ProjectPileTipLevelContext,
    ) {
        let write_error = write_ifcpp_string(project).unwrap_err();
        let IfcppError::InvalidPileTipLevels(write_values) = write_error else {
            panic!("expected invalid pile tip levels on write")
        };
        assert_eq!(write_values.values[0].context, expected_context);

        let json = serde_json::to_string(project).unwrap();
        let read_error = read_ifcpp_str(&json).unwrap_err();
        let IfcppError::InvalidPileTipLevels(read_values) = read_error else {
            panic!("expected invalid pile tip levels on read")
        };
        assert_eq!(read_values.values[0].context, expected_context);
    }

    #[test]
    fn writing_a_legacy_project_emits_the_ifcx_profile() {
        let mut project = project_fixture();
        project.schema_version = 1;

        let json = write_ifcpp_string(&project).expect("legacy project writes canonically");
        let value: serde_json::Value = serde_json::from_str(&json).expect("written JSON parses");

        assert_eq!(value["header"]["dataVersion"], "1.0.0");
        assert_eq!(read_ifcpp_str(&json).unwrap().schema_version, CURRENT_SCHEMA_VERSION);
    }

    #[test]
    fn reads_sample_project_ifcpp_fixture() {
        let contents = include_str!("../../../sample_project/sample_project.ifcx");
        let envelope: Value = serde_json::from_str(contents).unwrap();
        assert_eq!(envelope["header"]["ifcxVersion"], "ifcx_alpha");
        assert_eq!(envelope["header"]["dataVersion"], "1.0.0");
        let project = read_ifcpp_str(contents).expect("sample IFCPP fixture reads");

        assert_eq!(project.metadata.name, "Sample Project");
        assert_eq!(project.inputs.load_points.len(), 328);
        assert_eq!(project.inputs.cpts.len(), 77);
        assert_eq!(project.inputs.bearing_capacities.len(), 4548);
        assert_eq!(project.inputs.bearing_capacities.iter().filter(|r|r.direction==crate::ResistanceDirection::Compression).count(),2340);
        assert_eq!(project.inputs.bearing_capacities.iter().filter(|r|r.direction==crate::ResistanceDirection::Tension).count(),2208);
        assert_eq!(project.inputs.load_points.iter().filter(|p|matches!(p.tension,crate::TensionDemand::Known{value_kn} if value_kn>0.)).count(),33);
        assert_eq!(project.user_state.pile_plans.len(),1);
        assert_eq!(project.settings.pile_costs.items.len(), 10);
    }

    #[test]
    fn schema_two_costs_migrate_to_schema_six() {
        let mut value = serde_json::to_value(project_fixture()).expect("fixture serializes");
        value["schema_version"] = serde_json::json!(2);
        value["units"]["costs"] = serde_json::json!("GBP");
        value["settings"]["pile_costs"]["pile_head_level_m"] = serde_json::json!(-1.25);
        value["settings"]["pile_costs"]["items"][0]["cost_per_m3_eur"] = serde_json::json!(190.0);
        value["settings"]["pile_costs"]["items"][0]
            .as_object_mut()
            .expect("cost row is object")
            .remove("cost_per_m3");
        value["settings"]
            .as_object_mut()
            .expect("settings are object")
            .remove("pile_head_level_m");
        value["settings"]
            .as_object_mut()
            .expect("settings are object")
            .remove("viewer");

        let json = serde_json::to_string(&value).expect("legacy JSON writes");
        let project = read_ifcpp_str(&json).expect("schema two migrates");

        assert_eq!(project.schema_version, CURRENT_SCHEMA_VERSION);
        assert_eq!(project.settings.pile_head_level_m, Some(-1.25));
        assert_eq!(project.settings.pile_costs.items[0].cost_per_m3, 190.0);
        assert_eq!(project.units.costs, "GBP");
        assert_eq!(project.settings.viewer.symbol_scale_percent, 100);
        assert_eq!(project.settings.viewer.foreground_layer, "load-points");
        assert!(project.settings.viewer.show_grid);
        assert!(project.settings.viewer.show_tip_level_regions);
    }

    #[test]
    fn schema_three_activation_migrates_to_every_pile_plan() {
        let mut value = serde_json::to_value(project_fixture()).expect("fixture serializes");
        value["schema_version"] = serde_json::json!(3);
        value["settings"]["active_pile_sizes"] = serde_json::json!([290, 320]);
        value["settings"]["active_pile_tip_levels"] = serde_json::json!([-17.5, -18.0]);
        let first_plan = value["user_state"]["pile_plans"][0].clone();
        let mut second_plan = first_plan;
        second_plan["id"] = serde_json::json!("pile-plan-2");
        second_plan["name"] = serde_json::json!("Pile plan 2");
        value["user_state"]["pile_plans"] =
            serde_json::json!([value["user_state"]["pile_plans"][0].clone(), second_plan,]);

        let project = read_ifcpp_str(&serde_json::to_string(&value).expect("legacy JSON writes"))
            .expect("schema three migrates");
        let migrated = serde_json::to_value(project).expect("migrated project serializes");

        assert_eq!(migrated["schema_version"], CURRENT_SCHEMA_VERSION);
        for plan in migrated["user_state"]["pile_plans"]
            .as_array()
            .expect("pile plans remain an array")
        {
            assert_eq!(plan["active_pile_sizes"], serde_json::json!([290, 320]));
            assert_eq!(
                plan["active_pile_tip_levels"],
                serde_json::json!([-17.5, -18.0]),
            );
        }
        assert_eq!(
            migrated["settings"]["ilp_optimization"]["candidate_source"],
            "all_available",
        );
        assert!(migrated["settings"].get("active_pile_sizes").is_none());
        assert!(migrated["settings"].get("active_pile_tip_levels").is_none());
        assert!(migrated["settings"]["optimization"]
            .get("enabled_pile_sizes")
            .is_none());
        assert!(migrated["settings"]["optimization"]
            .get("enabled_pile_tip_levels")
            .is_none());
    }

    #[test]
    fn schema_six_round_trips_distinct_pile_plan_activation() {
        let mut project = project_fixture();
        project.schema_version = 6;
        project.user_state.pile_plans[0].active_pile_sizes = vec![290];
        project.user_state.pile_plans[0].active_pile_tip_levels = vec![-18.0];
        let mut second_plan = project.user_state.pile_plans[0].clone();
        second_plan.id = "pile-plan-2".to_string();
        second_plan.name = "Pile plan 2".to_string();
        second_plan.active_pile_sizes = vec![320];
        second_plan.active_pile_tip_levels = vec![-19.0];
        project.user_state.pile_plans.push(second_plan);

        let json = write_ifcpp_string(&project).expect("schema five writes");
        let mut restored = read_ifcpp_str(&json).expect("IFCX reads");
        restored.ifcx_state = None;

        project.schema_version = CURRENT_SCHEMA_VERSION;
        assert_eq!(restored, project);
        let written = serde_json::to_value(restored).unwrap();
        assert_eq!(written["schema_version"], CURRENT_SCHEMA_VERSION);
        assert!(written["settings"].get("active_pile_sizes").is_none());
        assert_eq!(
            written["user_state"]["pile_plans"][1]["active_pile_sizes"],
            serde_json::json!([320]),
        );
    }

    #[test]
    fn project_document_round_trips_plan_marks_without_assignments() {
        let mut project = project_fixture();
        project.inputs.load_points.push(crate::ProjectLoadPoint {
            id: 1,
            name: "A".to_owned(),
            x_mm: 0.0,
            y_mm: 0.0,
            design_load_kn: 100.0,
            tension: Default::default(),
        });
        let plan = &mut project.user_state.pile_plans[0];
        plan.revit_marks_by_load_point.insert(1, "001".to_owned());

        let text = write_project_document(ProjectDocumentDraft::from_project(&project)).unwrap();
        let restored = read_ifcpp_str(&text).unwrap();
        let restored_plan = &restored.user_state.pile_plans[0];
        assert!(restored_plan.selected_piles.is_empty());
        assert_eq!(restored_plan.revit_marks_by_load_point[&1], "001");

        let mut value = serde_json::to_value(restored).unwrap();
        value["user_state"]["pile_plans"][0]
            .as_object_mut()
            .unwrap()
            .remove("revit_marks_by_load_point");
        let restored = read_ifcpp_str(&value.to_string()).unwrap();
        assert!(restored.user_state.pile_plans[0].revit_marks_by_load_point.is_empty());
    }

    #[test]
    fn preserves_explicitly_hidden_tip_level_regions() {
        let mut project = project_fixture();
        project.settings.viewer.show_tip_level_regions = false;

        let json = write_ifcpp_string(&project).expect("project writes");
        let parsed = read_ifcpp_str(&json).expect("project reads");

        assert!(!parsed.settings.viewer.show_tip_level_regions);
    }

    #[test]
    fn defaults_to_filled_regions_and_round_trips_connection_strips() {
        let mut project = project_fixture();
        let legacy = serde_json::to_string(&project).unwrap();
        assert!(!legacy.contains("\"filled_tip_level_regions\""));
        assert!(read_ifcpp_str(&legacy).unwrap().settings.viewer.filled_tip_level_regions);

        let default_file = write_ifcpp_string(&project).unwrap();
        assert!(!default_file.contains("\"filledTipLevelRegions\""));
        assert!(read_ifcpp_str(&default_file)
            .unwrap()
            .settings
            .viewer
            .filled_tip_level_regions);

        project.settings.viewer.show_tip_level_regions = false;
        project.settings.viewer.filled_tip_level_regions = false;
        let file = write_ifcpp_string(&project).unwrap();
        assert!(file.contains("\"filledTipLevelRegions\""));
        let viewer = read_ifcpp_str(&file).unwrap().settings.viewer;
        assert!(!viewer.show_tip_level_regions);
        assert!(!viewer.filled_tip_level_regions);
    }

    #[test]
    fn defaults_and_round_trips_group_conflict_visibility() {
        let mut project = project_fixture();
        let legacy = serde_json::to_value(&project).unwrap();
        assert!(legacy["settings"]["viewer"].get("show_group_conflicts").is_none());
        assert!(read_ifcpp_str(&legacy.to_string())
            .unwrap()
            .settings
            .viewer
            .show_group_conflicts);
        let saved = write_ifcpp_string(&project).unwrap();
        assert!(!saved.contains("\"showGroupConflicts\""));
        assert!(read_ifcpp_str(&saved).unwrap().settings.viewer.show_group_conflicts);

        project.settings.viewer.show_group_conflicts = false;
        project.settings.viewer.show_load_point_groups = true;
        let saved = write_ifcpp_string(&project).unwrap();
        assert!(saved.contains("\"showGroupConflicts\""));
        let reopened = read_ifcpp_str(&saved).unwrap().settings.viewer;
        assert!(!reopened.show_group_conflicts);
        assert!(reopened.show_load_point_groups);
    }

    #[test]
    fn defaults_and_round_trips_driving_color_visibility() {
        let mut legacy = serde_json::to_value(project_fixture()).unwrap();
        assert!(legacy["settings"]["viewer"]
            .get("show_driving_colors")
            .is_none());
        let older_project = read_ifcpp_str(&legacy.to_string()).unwrap();
        assert!(!older_project.settings.viewer.show_driving_colors);
        legacy["settings"]["viewer"]["show_driving_colors"] = serde_json::json!(true);
        let project = read_ifcpp_str(&legacy.to_string()).unwrap();
        let mut reopened = read_ifcpp_str(&write_ifcpp_string(&project).unwrap()).unwrap();
        assert!(reopened.settings.viewer.show_driving_colors);

        reopened.settings.viewer.show_driving_colors = false;
        let saved = write_ifcpp_string(&reopened).unwrap();
        assert!(!saved.contains("\"showDrivingColors\""));
        let reopened = read_ifcpp_str(&saved).unwrap();
        assert!(!reopened.settings.viewer.show_driving_colors);
    }

    fn project_fixture() -> PilePlanProject {
        PilePlanProject {
            schema: "IFCPP".to_string(),
            schema_version: CURRENT_SCHEMA_VERSION,
            application: ProjectApplication {
                name: APPLICATION_NAME.to_string(),
                version: "0.1.0-alpha".to_string(),
            },
            metadata: ProjectMetadata {
                name: "Empty alpha project".to_string(),
                author: None,
                organization: None,
                created_at: None,
                modified_at: None,
                description: None,
                external_references: vec![],
            },
            units: ProjectUnits {
                coordinates: "mm".to_string(),
                design_loads: "kN".to_string(),
                pile_tip_levels: "m".to_string(),
                bearing_capacities: "kN".to_string(),
                costs: "EUR".to_string(),
            },
            inputs: ProjectInputs {
                load_points: vec![],
                cpts: vec![],
                bearing_capacities: vec![],
                pile_driving: None,
            },
            settings: ProjectSettings {
                ilp_optimization: Some(crate::IlpOptimizationSettings::default()),
                global_cpt_selection: CptSelectionSettings {
                    algorithm: CptSelectionAlgorithm::Quadrants,
                    max_distance_m: 25.0,
                    monopoly_distance_m: 1.0,
                    max_angle_degrees: 120.0,
                },
                cpt_selection_by_load_point: Default::default(),
                load_point_grouping: Default::default(),
                pile_costs: PileCostSettings {
                    schema_version: 1,
                    items: vec![PileCostSettingsItem {
                        pile_size_mm: 290,
                        shape: PileCostShape::Round,
                        cost_per_m3: 190.0,
                    }],
                },
                pile_head_level_m: Some(0.0),
                legacy_optimization: LegacyOptimizationSettings {
                    max_pile_sizes: 0,
                    max_pile_tip_levels: 0,
                    max_utilization: 1.0,
                    candidate_source: Default::default(),
                },
                viewer_utilization: Default::default(),
                pile_legend: None,
                viewer: Default::default(),
            },
            user_state: ProjectUserState::with_default_pile_plan(
                Default::default(),
                Default::default(),
                Default::default(),
                Default::default(),
            ),
            ifcx_state: None,
            import_log: vec![ProjectImportLogEntry {
                source_file: "created manually".to_string(),
                imported_at: None,
                sheet_name: None,
                mapped_columns: Default::default(),
                warnings: vec![],
                source_role: None,
                source_format: None,
                schema_version: None,
                source_profile: None,
                profile_details: HashMap::new(),
            }],
        }
    }
}

#[cfg(test)]
mod ifcx_contract_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn migrates_legacy_content_with_exact_levels_and_stable_paths() {
        let source = include_str!("../../../sample_project/sample_project.ifcx");
        let mut project = read_ifcpp_str(source).unwrap();
        project.ifcx_state = None;
        project.schema_version = 7;
        let mut value = serde_json::to_value(project).unwrap();
        value["settings"]["pile_head_level_m"] = json!(-0.7501234567890123_f64);
        let plan = &mut value["user_state"]["pile_plans"][0];
        for (id, key) in [(1, 9_007_199_254_740_990_i64), (2, 9_007_199_254_740_991_i64)] {
            plan["selected_piles"][id.to_string()] = json!({
                "pile": { "pile_size_mm": 290, "pile_tip_level_m_key": key },
                "external_references": []
            });
            plan["revit_marks_by_load_point"][id.to_string()] = json!(format!("P-{id}"));
        }
        let original = read_ifcpp_str(&value.to_string()).unwrap();
        let text = write_ifcpp_string(&original).unwrap();
        let envelope: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(envelope["header"]["ifcxVersion"], "ifcx_alpha");
        assert!(text.contains("9007199254740.99"));
        assert!(text.contains("9007199254740.991"));
        let reopened = read_ifcpp_str(&text).unwrap();
        assert_eq!(reopened.settings.pile_head_level_m.unwrap().to_bits(), (-0.7501234567890123_f64).to_bits());
        assert_eq!(reopened.inputs, original.inputs);
        assert_eq!(reopened.settings, original.settings);
        assert_eq!(reopened.user_state, original.user_state);
        assert_eq!(reopened.metadata, original.metadata);
        assert_eq!(reopened.units, original.units);
        assert_eq!(reopened.import_log, original.import_log);
        assert_eq!(write_ifcpp_string(&reopened).unwrap(), text);
    }

    #[test]
    fn keeps_adjacent_levels_in_advice_legend_and_plan_activation() {
        let fixture = include_str!("../../../schemas/ifcpp/fixtures/schema-9-complete.ifcpp");
        let mut value: Value = serde_json::from_str(fixture).unwrap();
        let data = value["data"].as_array_mut().unwrap();
        let levels = [json!("exact-tip-a"), json!("exact-tip-b")];
        for node in data {
            let attributes = node["attributes"].as_object_mut().unwrap();
            if let Some(legend) = attributes.get_mut("openaec::opps::legend") {
                let mut second = legend["pileTipLevels"][0].clone();
                legend["pileTipLevels"][0]["value"] = levels[0].clone();
                second["value"] = levels[1].clone();
                legend["pileTipLevels"].as_array_mut().unwrap().push(second);
            }
            if let Some(plan) = attributes.get_mut("openaec::opps::planSettings") {
                plan["activeTipLevels"] = json!(levels);
            }
            if let Some(advice) = attributes.get_mut("openaec::foundation::bearingAdvice") {
                advice["entries"][0]["tipLevel"] = levels[0].clone();
                advice["entries"][1]["tipLevel"] = levels[1].clone();
            }
        }
        let contents = value.to_string()
            .replace(r#""exact-tip-a""#, "9007199254740.991")
            .replace(r#""exact-tip-b""#, "9007199254740.99");
        let project = read_validated_ifcpp_str(&contents).unwrap();
        let expected = [9_007_199_254_740_991, 9_007_199_254_740_990];
        assert_eq!(project.tip_level_keys.bearing_capacities[..2], expected);
        assert_eq!(project.tip_level_keys.legend, expected);
        assert_eq!(project.tip_level_keys.pile_plans[0].active, expected);
        let saved = write_project_document(ProjectDocumentDraft::from_project(&project.project)).unwrap();
        let reopened = read_validated_ifcpp_str(&saved).unwrap();
        assert_eq!(reopened.tip_level_keys, project.tip_level_keys);
    }

    #[test]
    fn keeps_pile_head_f64_bits_including_signed_zero() {
        let fixture = include_str!("../../../schemas/ifcpp/fixtures/minimal.ifcpp");
        for level in [-0.0_f64, f64::from_bits(1), -0.7501234567890123] {
            let text = fixture.replace("\"pileHeadLevel\": -0.75", &format!("\"pileHeadLevel\": {}", json!(level)));
            let project = read_ifcpp_str(&text).unwrap();
            assert_eq!(project.settings.pile_head_level_m.unwrap().to_bits(), level.to_bits());
            let saved = write_ifcpp_string(&project).unwrap();
            assert_eq!(read_ifcpp_str(&saved).unwrap().settings.pile_head_level_m.unwrap().to_bits(), level.to_bits());
        }
    }

    #[test]
    fn rejects_mistyped_references_and_an_unknown_profile() {
        let fixture = include_str!("../../../schemas/ifcpp/fixtures/minimal.ifcpp");
        assert!(read_ifcpp_str(&fixture.replace(SCHEMA_URI, "urn:example:ifcpp:2.0.0")).is_err());
        let mut wrong_target: Value = serde_json::from_str(fixture).unwrap();
        let selection = wrong_target["data"].as_array_mut().unwrap().iter_mut()
            .find_map(|node| node["attributes"].get_mut("openaec::foundation::cptSelection")).unwrap();
        selection["cpts"][0] = json!("521d08b1-0212-4eab-90bb-2e42be3f7f48");
        assert!(read_ifcpp_str(&wrong_target.to_string()).unwrap_err().to_string().contains("must refer to openaec::cpt"));
    }

    #[test]
    fn editing_and_duplicating_a_plan_keep_existing_paths() {
        let fixture = include_str!("../../../schemas/ifcpp/fixtures/minimal.ifcpp");
        let paths = |contents: &str| {
            let value: Value = serde_json::from_str(contents).unwrap();
            value["data"].as_array().unwrap().iter().map(|node| node["path"].as_str().unwrap().to_owned())
                .collect::<std::collections::BTreeSet<_>>()
        };
        let original_paths = paths(fixture);
        let mut project = read_ifcpp_str(fixture).unwrap();
        project.metadata.name = "Renamed".into();
        let mut duplicate = project.user_state.pile_plans[0].clone();
        duplicate.id = "duplicate-plan".into();
        project.user_state.pile_plans.push(duplicate);
        let saved = write_ifcpp_string(&project).unwrap();
        let new_paths = paths(&saved);
        assert!(original_paths.is_subset(&new_paths));
        assert_eq!(new_paths.len(), original_paths.len() + 2);
    }

    #[test]
    fn pile_names_follow_plan_numbers_without_changing_paths() {
        let fixture = include_str!("../../../schemas/ifcpp/fixtures/minimal.ifcpp");
        let mut project = read_ifcpp_str(fixture).unwrap();
        let mut path = None;
        for (number, name) in [(Some("P001"), "P001"), (Some("P099"), "P099"), (None, "Paal L17")] {
            let marks = &mut project.user_state.pile_plans[0].revit_marks_by_load_point;
            marks.remove(&17);
            if let Some(number) = number {
                marks.insert(17, number.to_owned());
            }
            let saved = write_ifcpp_string(&project).unwrap();
            let doc: Value = serde_json::from_str(&saved).unwrap();
            let pile = doc["data"].as_array().unwrap().iter().find(|node| {
                let attrs = &node["attributes"];
                attrs.get("openaec::foundation::pile").is_some()
                    && attrs["bsi::ifc::prop::Name"] == name
            }).unwrap();
            assert_eq!(pile["attributes"]["openaec::foundation::pile"]["pileNumber"], json!(number));
            assert_eq!(path.get_or_insert_with(|| pile["path"].clone()), &pile["path"]);
        }
    }

    #[test]
    fn opens_both_profile_fixtures() {
        for source in [
            include_str!("../../../schemas/ifcpp/fixtures/minimal.ifcpp"),
            include_str!("../../../schemas/ifcpp/fixtures/schema-9-complete.ifcpp"),
        ] {
            let mut project = read_ifcpp_str(source).unwrap();
            assert_eq!(project.user_state.pile_plans.len(), 2);
            let saved = write_ifcpp_string(&project).unwrap();
            let mut restored = read_ifcpp_str(&saved).unwrap();
            assert_eq!(restored.ifcx_state.take(), project.ifcx_state.take());
            assert_eq!(restored, project);
        }
    }

    const SCHEMA_URI: &str =
        "https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v2026.52.1/openaec.ifcx";

    #[test]
    fn preserves_the_opened_import_until_an_explicit_migration() {
        let released = include_str!("../../../schemas/ifcpp/fixtures/schema-9-complete.ifcpp");
        assert!(released.contains(SCHEMA_URI));
        let legacy = released.replace(SCHEMA_URI, "urn:example:ifcpp:1.0.0");
        let saved = write_ifcpp_string(&read_ifcpp_str(&legacy).unwrap()).unwrap();
        assert_eq!(saved, legacy);
        let saved = write_ifcpp_string(&read_ifcpp_str(released).unwrap()).unwrap();
        assert_eq!(saved, released);
        let envelope: Value = serde_json::from_str(&saved).unwrap();
        assert_eq!(envelope["imports"], json!([{ "uri": SCHEMA_URI }]));
        assert!(envelope["header"].get("openaecSchema").is_none());
        assert_eq!(write_ifcpp_string(&read_ifcpp_str(&saved).unwrap()).unwrap(), saved);
        for (version, accepted) in [("2026.52.0", true), ("2027.1.0", true), ("latest", false)] {
            assert_eq!(read_ifcpp_str(&saved.replace("2026.52.1", version)).is_ok(), accepted);
        }
        assert!(read_ifcpp_str(&saved.replace("OpenAEC-Foundation", "elsewhere")).is_err());
    }

    #[test]
    fn opening_does_not_rewrite_a_disagreeing_header() {
        let fixture = include_str!("../../../schemas/ifcpp/fixtures/minimal.ifcpp");
        let mut value: Value = serde_json::from_str(fixture).unwrap();
        value["header"]["openaecSchema"] = json!("2026.52.0");
        let saved = write_ifcpp_string(&read_ifcpp_str(&value.to_string()).unwrap()).unwrap();
        let envelope: Value = serde_json::from_str(&saved).unwrap();
        assert_eq!(saved, value.to_string());
        assert_eq!(envelope["header"]["openaecSchema"], "2026.52.0");
        assert_eq!(envelope["imports"][0]["uri"], SCHEMA_URI);
    }
}
