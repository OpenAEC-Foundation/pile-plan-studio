//! The original text never goes through a JavaScript number or a JSON formatter.
//! Compare projections of the same version of the OPPS model, never a partial
//! model against the complete file.
use super::{invalid, render, Result, State, DOCUMENT};
use crate::ifcpp::{read_validated, IfcppError};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

fn projection(text: &str) -> Result<Value> {
    let source = read_validated(text, false)?;
    let state = State::for_project(&source.project)?;
    Ok(serde_json::from_str(&render(
        &source.project,
        &source.tip_level_keys,
        &state,
    )?)?)
}

// Structural names in older files can differ from our generated aliases. A
// renamed plan still has the same path. Never take a foreign child's name.
fn align_children(opened: &Value, model: &mut Value) -> Result<()> {
    let mut links = BTreeMap::new();
    for node in opened["data"]
        .as_array()
        .ok_or_else(|| invalid("missing IFCX data"))?
    {
        for (key, value) in node["children"].as_object().into_iter().flatten() {
            if let Some(path) = value.as_str() {
                let owner = node["path"]
                    .as_str()
                    .ok_or_else(|| invalid("missing path"))?;
                links
                    .entry(owner)
                    .or_insert_with(BTreeMap::new)
                    .insert(path, key);
            }
        }
    }
    for node in model["data"].as_array_mut().unwrap() {
        let Some(existing) = links.get(node["path"].as_str().unwrap()) else {
            continue;
        };
        let Some(children) = node.get_mut("children").and_then(Value::as_object_mut) else {
            continue;
        };
        let mut used: BTreeSet<String> = existing.values().copied().cloned().collect();
        for (key, value) in std::mem::take(children) {
            let name = match existing.get(value.as_str().unwrap()) {
                Some(name) => (*name).clone(),
                None if used.insert(key.clone()) => key,
                None => (2..)
                    .map(|i| format!("{key}_{i}"))
                    .find(|k| used.insert(k.clone()))
                    .unwrap(),
            };
            children.insert(name, value);
        }
    }
    Ok(())
}

fn prepare(opened: &str, ours: &mut Value) -> Result<Value> {
    let mut base = projection(opened)?;
    let original: Value = serde_json::from_str(opened.trim_start_matches('\u{feff}'))?;
    if original["header"]["id"] != ours["header"]["id"] {
        return Err(invalid("IFCX project identity changed"));
    }
    // Application version is supplied by the running binary, not a user edit.
    ours["data"][0]["attributes"][DOCUMENT]["application"] =
        base["data"][0]["attributes"][DOCUMENT]["application"].clone();
    align_children(&original, &mut base)?;
    align_children(&original, ours)?;
    // The first real edit in a shared file adds all pile-plan nodes together.
    // The synthesized in-memory defaults do not exist on disk yet.
    if !original["data"]
        .as_array()
        .ok_or_else(|| invalid("missing IFCX data"))?
        .iter()
        .any(|node| node["attributes"].get(DOCUMENT).is_some())
        && base != *ours
    {
        base["data"] = Value::Array(vec![]);
        if !original["imports"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|item| item["uri"].as_str().is_some_and(super::supported_import))
        {
            base["imports"] = Value::Array(vec![]);
        }
    }
    Ok(base)
}

pub(super) fn save(opened: &str, rendered: &str) -> Result<String> {
    if opened == rendered {
        return Ok(rendered.to_owned());
    }
    let mut ours: Value = serde_json::from_str(rendered)?;
    let base = prepare(opened, &mut ours)?;
    let result = ifcx_save::save(opened, &base, &ours).map_err(invalid)?;
    // A JSON Value alone cannot distinguish every pair of adjacent large
    // decimal tip levels. Check the exact millimetres after the patch.
    let expected = read_validated(rendered, false)?;
    let actual = read_validated(&result, false)?;
    if expected.tip_level_keys != actual.tip_level_keys
        || expected.project.user_state != actual.project.user_state
        || expected.project.inputs != actual.project.inputs
        || expected.project.settings != actual.project.settings
        || expected.project.metadata != actual.project.metadata
        || expected.project.units != actual.project.units
        || expected.project.import_log != actual.project.import_log
    {
        return Err(invalid("IFCX save would change project data"));
    }
    Ok(result)
}

/// Reconcile a serialized OPPS edit with a fresh read of the same destination.
/// The caller retains its own saved text as the next ancestor, never the merge.
pub fn merge_project_document(
    opened: &str,
    current: &str,
    edited: &str,
) -> std::result::Result<String, IfcppError> {
    let mut ours = projection(edited)?;
    let base = prepare(opened, &mut ours)?;
    let current_project = read_validated(current, false)?;
    let state = State::for_project(&current_project.project)?;
    if state.shared_id.unwrap_or_else(|| state.root.to_string()) != base["header"]["id"] {
        return Err(invalid("IFCX file was replaced (header/id)"));
    }
    let merged = ifcx_save::save_onto(current, opened, &base, &ours, &[]).map_err(invalid)?;
    read_validated(&merged, false)?;
    Ok(merged)
}
