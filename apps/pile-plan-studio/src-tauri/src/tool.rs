//! What this tool is for the command line, assistants and the API (openaec/GIDS.md). What the commands do is in
//! src/module, in TypeScript.
use openaec_command::{cli::Tool, Command, Folders, Host};

pub const APP: &str = "pile";

/// The same list as the screen has.
pub fn commands() -> Vec<Command> {
    serde_json::from_str(include_str!("../../src/module/commands.json"))
        .expect("src/module/commands.json is a list of commands")
}

/// `headless` is a session without a window; only the program next to the app has one (src/bin).
pub fn tool(headless: fn(Folders, Option<&str>) -> Result<Box<dyn Host>, String>) -> Tool {
    Tool {
        app: APP,
        name: "Open Pile Plan Studio",
        version: env!("CARGO_PKG_VERSION"),
        commands: commands(),
        headless,
        program: &["pile-plan-studio"],
    }
}

// Match the desktop plugin store's AppData location without opening a window.
// Only return the fields needed by normalizeUserSettings, including legacy prices.
fn pile_cost_defaults() -> Result<serde_json::Value, String> {
    use serde_json::{json, Value};
    let config: Value = serde_json::from_str(include_str!("../tauri.conf.json"))
        .map_err(|error| error.to_string())?;
    let identifier = config["identifier"]
        .as_str()
        .ok_or("Missing app identifier")?;
    let base = dirs::data_dir().ok_or("Cannot locate the app data directory")?;
    let path = base.join(identifier).join("preferences.json");
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Value::Null),
        Err(error) => return Err(format!("Cannot read pile cost preferences: {error}")),
    };
    let store: Value = serde_json::from_slice(&bytes)
        .map_err(|error| format!("Cannot parse pile cost preferences: {error}"))?;
    let defaults = &store["user-settings"]["defaults"];
    Ok(json!({
        "costProfiles": defaults["costProfiles"],
        "costImportDefaultName": defaults["costImportDefaultName"],
        "pileCostCatalog": defaults["pileCostCatalog"],
    }))
}

/// What the tool does in Rust, such as its calculation, for `host.call(name, input)` in the module: in the app and without
/// a window. Both are JSON.
pub fn call(name: &str, input: &str) -> Result<String, String> {
    use serde_json::{from_value, json, Value};
    let mut args: Value = serde_json::from_str(input).map_err(|e| e.to_string())?;
    macro_rules! arg {
        ($field:literal) => {
            from_value(args[$field].take()).map_err(|e| format!("{name}: {e}"))?
        };
    }
    fn reply<T: serde::Serialize, E: serde::Serialize>(result: Result<T, E>) -> Value {
        match result {
            Ok(value) => json!({ "result": value }),
            Err(error) => json!({ "error": error }),
        }
    }
    // The settings store has a fixed location. No operation accepts a file path.
    let response = match name {
        "pile_cost_defaults" => pile_cost_defaults()?,
        "preview_project_import_files" => {
            json!({"result": crate::preview_project_import_files(arg!("request"))})
        }
        "preview_load_point_group_edit" => {
            json!({"result": crate::preview_load_point_group_edit(arg!("request"))})
        }
        "preview_pile_driving_files" => reply(crate::preview_pile_driving_files(arg!("request"))),
        "prepare_load_point_refresh" => reply(crate::prepare_load_point_refresh(arg!("request"))),
        "preview_configured_pile_plan_export" => {
            reply(crate::preview_configured_pile_plan_export(arg!("request")))
        }
        "export_configured_pile_plan_csv" => {
            reply(crate::export_configured_pile_plan_csv(arg!("request")))
        }
        "export_configured_pile_plan_xlsx" => {
            reply(crate::export_configured_pile_plan_xlsx(arg!("request")))
        }
        "inspect_pile_table" => reply(crate::inspect_pile_table(arg!("request"))),
        "preview_revit_revision" => reply(crate::preview_revit_revision(arg!("request"))),
        "export_revit_revision_csv" => reply(crate::export_revit_revision_csv(arg!("request"))),
        "export_revit_revision_xlsx" => reply(crate::export_revit_revision_xlsx(arg!("request"))),
        "reconcile_locations" => reply(crate::reconcile_locations(arg!("request"))),
        "preview_pile_numbering" => reply(crate::preview_pile_numbering(arg!("request"))),
        "evaluate_pile_cap_proposals" => reply(crate::evaluate_pile_cap_proposals(arg!("request"))),
        "read_project_document" => reply(crate::read_project_document(arg!("request"))),
        "read_project_document_with_advice" => {
            reply(crate::read_project_document_with_advice(arg!("request")))
        }
        "read_project_package" => reply(crate::read_project_package(arg!("data_base64"))),
        "write_project_document" => reply(crate::write_project_document(arg!("request"))),
        "calculate_pile_option_analysis" => {
            reply(crate::calculate_pile_option_analysis(arg!("request")))
        }
        "assess_technical_assignment" => reply(crate::assess_technical_assignment(arg!("request"))),
        "import_project_from_files" => reply(crate::import_project_from_files(arg!("request"))),
        "refresh_project_from_files" => reply(crate::refresh_project_from_files(arg!("request"))),
        "export_pile_plan_csv" => reply(crate::export_pile_plan_csv(arg!("request"))),
        "export_pile_plan_xlsx" => reply(crate::export_pile_plan_xlsx(arg!("request"))),
        "derive_load_point_groups" => {
            json!({"result": crate::derive_load_point_groups(arg!("request"))})
        }
        "apply_load_point_group_edit" => {
            json!({"result": crate::apply_load_point_group_edit(arg!("request"))})
        }
        "apply_load_point_group_assignment" => {
            json!({"result": crate::apply_load_point_group_assignment(arg!("request"))})
        }
        "apply_load_point_group_assignment_batch" => {
            json!({"result": crate::apply_load_point_group_assignment_batch(arg!("request"))})
        }
        "apply_load_point_group_ungroup_batch" => {
            json!({"result": crate::apply_load_point_group_ungroup_batch(arg!("request"))})
        }
        "assess_load_point_group_assignments" => {
            json!({"result": crate::assess_load_point_group_assignments(arg!("request"))})
        }
        "evaluate_mcp_project_edit" => {
            json!({"result": crate::evaluate_mcp_project_edit(arg!("request"))})
        }
        "evaluate_cpt_settings_edit" => {
            json!({"result": crate::evaluate_cpt_settings_edit(arg!("request"))})
        }
        "evaluate_load_point_grouping_settings" => {
            json!({"result": crate::evaluate_load_point_grouping_settings(arg!("request"))})
        }
        "evaluate_pile_cost_catalog_edit" => {
            json!({"result": crate::evaluate_pile_cost_catalog_edit(arg!("request"))})
        }
        "validate_manual_cpt_selection_batch" => {
            json!({"result": crate::validate_manual_cpt_selection_batch(arg!("request"))})
        }
        "validate_load_point_lock_batch" => {
            json!({"result": crate::validate_load_point_lock_batch(arg!("request"))})
        }
        "calculate_pile_option_cost" => {
            json!({"result": crate::calculate_pile_option_cost(arg!("request"))})
        }
        "choose_default_options" => {
            json!({"result": crate::choose_default_options(arg!("request"))})
        }
        "preview_import_file" => json!({"result": crate::preview_import_file(arg!("request"))}),
        "preview_pile_plan_import_file" => {
            json!({"result": crate::preview_pile_plan_import_file(arg!("request"))})
        }
        "build_load_point_topology" => {
            json!({"result": crate::build_load_point_topology(arg!("request"))})
        }
        "build_tip_level_region_topology" => {
            json!({"result": crate::build_tip_level_region_topology(arg!("request"))})
        }
        "get_pile_plan_import_requirements" => {
            json!({"result": crate::get_pile_plan_import_requirements()})
        }
        "get_standard_csv_requirements" => {
            json!({"result": crate::get_standard_csv_requirements()})
        }
        "export_cad_drawing" => reply(crate::export_cad_drawing(arg!("drawing"), arg!("format"))),
        "optimize" => json!({"result": pile_plan_core::IlpOptimizationSession::new()
            .run(arg!("request"), &mut |_| {}, &|| false)}),
        _ => return Err(format!("Unknown kernel operation {name}.")),
    };
    Ok(response.to_string())
}
