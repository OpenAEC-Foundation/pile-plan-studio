//! The original text never goes through a JavaScript number or a JSON formatter.
//! Compare projections of the same version of the OPPS model, never a partial
//! model against the complete file.
use super::graph::*;
use super::shared::Outline;
use super::{invalid, items, render, Result, State};
use crate::ifcpp::{read_validated, IfcppError};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

fn projection(text: &str, advice: Option<&BTreeSet<String>>) -> Result<Value> {
    let source = read_validated(text, false, advice)?;
    let state = State::for_project(&source.project)?;
    Ok(serde_json::from_str(&render(
        &source.project,
        &source.tip_level_keys,
        &state,
    )?)?)
}

fn nodes(model: &mut Value) -> &mut Vec<Value> {
    model["data"].as_array_mut().expect("a rendered project has data")
}

fn paths_with(model: &Value, attribute: &str) -> BTreeSet<String> {
    items(&model["data"])
        .iter()
        .filter(|node| node["attributes"].get(attribute).is_some())
        .filter_map(|node| Some(node["path"].as_str()?.to_owned()))
        .collect()
}

// Structural names in older files can differ from our generated aliases. A
// renamed plan still has the same path. Never take a foreign child's name.
fn align_children(opened: &Outline, model: &mut Value) {
    for node in nodes(model) {
        let Some(existing) = opened.get(node["path"].as_str().unwrap()) else {
            continue;
        };
        let Some(children) = node.get_mut("children").and_then(Value::as_object_mut) else {
            continue;
        };
        let names: BTreeMap<&str, &String> =
            existing.children.iter().map(|(name, path)| (path.as_str(), name)).collect();
        let mut used: BTreeSet<String> = existing.children.keys().cloned().collect();
        for (key, value) in std::mem::take(children) {
            let name = match names.get(value.as_str().unwrap()) {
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
}

/// The advice that the edited plan uses from the file. What it no longer uses stays for the
/// application that made it; only our own advice disappears with the edit.
fn used_advice(opened: &Outline, base: &Value, ours: &Value) -> BTreeSet<String> {
    let known = paths_with(base, ADVICE);
    let now = paths_with(ours, ADVICE);
    let kept = now.iter().filter(|path| opened.get(path).is_some());
    let removed = known
        .iter()
        .filter(|path| !now.contains(*path) && opened.get(path).is_some_and(|node| !node.foreign));
    kept.chain(removed).cloned().collect()
}

/// The order of all inputs of one kind.
fn input_order(model: &Value, role: &str) -> Vec<(String, Value)> {
    items(&model["data"])
        .iter()
        .filter(|node| node["attributes"].get(role).is_some())
        .map(|node| (node["path"].to_string(), node["attributes"][ORDER].clone()))
        .collect()
}

/// The model of the opened file next to the edited one. Structure that only this application
/// shows is not in the file. The first edit writes it: a later reader has to find the same
/// plan, also when others add objects.
fn prepare(opened: &str, ours: &mut Value) -> Result<Value> {
    let outline = Outline::read(opened)?;
    let mut base = projection(opened, None)?;
    if base["header"]["id"] != ours["header"]["id"] {
        return Err(invalid("IFCX project identity changed"));
    }
    let advice = used_advice(&outline, &base, ours);
    // Another choice from the advice in the file is an edit too, when all else is the same.
    let chosen = advice != paths_with(&base, ADVICE);
    if chosen {
        base = projection(opened, Some(&advice))?;
    }
    // Application version is supplied by the running binary, not a user edit.
    ours["data"][0]["attributes"][DOCUMENT]["application"] =
        base["data"][0]["attributes"][DOCUMENT]["application"].clone();
    align_children(&outline, &mut base);
    align_children(&outline, ours);
    if base == *ours && !chosen {
        return Ok(base);
    }

    let inputs_changed =
        [LOAD_POINT, CPT].map(|role| input_order(&base, role) != input_order(ours, role));
    let kept: BTreeSet<String> = nodes(ours)
        .iter()
        .map(|node| node["path"].as_str().unwrap().to_owned())
        .collect();
    let mut names = BTreeMap::new();
    nodes(&mut base).retain_mut(|node| {
        let path = node["path"].as_str().unwrap().to_owned();
        let Some(existing) = outline.get(&path) else {
            return false;
        };
        let role = |role: &str| existing.attributes.contains(role);
        if let Some(children) = node.get_mut("children").and_then(Value::as_object_mut) {
            children.retain(|name, target| {
                existing.children.get(name).is_some_and(|path| *target == json!(path))
            });
            if role(DESIGN) {
                // An advice that is no longer used, but whose object stays.
                for (name, target) in &existing.children {
                    let unused = outline
                        .get(target)
                        .is_some_and(|node| node.attributes.contains(ADVICE))
                        && !advice.contains(target);
                    if unused {
                        children.insert(name.clone(), json!(target));
                    }
                }
            }
        }
        let attributes = node["attributes"].as_object_mut().unwrap();
        let mut unless_there = |name: &str| {
            if !role(name) {
                attributes.remove(name);
            }
        };
        unless_there("openaec::opps::planSettings");
        if (inputs_changed[0] && role(LOAD_POINT)) || (inputs_changed[1] && role(CPT)) {
            unless_there(ORDER);
        }
        if !kept.contains(&path) && existing.foreign {
            // The object is no longer in the plan, but it is still an object of the model.
            for name in [NAME, CLASS, UNITS, METADATA, EXTERNAL] {
                attributes.remove(name);
            }
        } else if role(PILE) && existing.foreign && existing.name.as_deref() != attributes[NAME].as_str() {
            // The model has its own name for this element; the pile number is a separate value.
            names.insert(path, attributes[NAME].clone());
        }
        true
    });
    for node in nodes(ours) {
        if let Some(name) = names.get(node["path"].as_str().unwrap()) {
            node["attributes"][NAME] = name.clone();
        }
    }
    // The file keeps the order of its objects, and new ones come after them.
    nodes(ours).sort_by_key(|node| {
        outline.get(node["path"].as_str().unwrap()).map_or(usize::MAX, |node| node.place)
    });
    let original: Imports = serde_json::from_str(opened.trim_start_matches('\u{feff}'))?;
    if !original.imports.iter().any(|import| super::supported_import(&import.uri)) {
        base["imports"] = Value::Array(vec![]);
    }
    Ok(base)
}

#[derive(serde::Deserialize)]
struct Imports {
    #[serde(default)]
    imports: Vec<Import>,
}

pub(super) fn save(opened: &str, rendered: &str) -> Result<String> {
    if opened == rendered {
        return Ok(rendered.to_owned());
    }
    let mut ours: Value = serde_json::from_str(rendered)?;
    let base = prepare(opened, &mut ours)?;
    if base == ours {
        return Ok(opened.to_owned());
    }
    let result = ifcx_save::save(opened, &base, &ours).map_err(invalid)?;
    // A JSON Value alone cannot distinguish every pair of adjacent large
    // decimal tip levels. Check the exact millimetres after the patch.
    let expected = read_validated(rendered, false, None)?;
    let actual = read_validated(&result, false, None)?;
    if expected.project.inputs.bearing_capacities.is_empty()
        && !actual.project.inputs.bearing_capacities.is_empty()
    {
        return Err(invalid(
            "The file has foundation advice of another application. The pile plan cannot leave it out without another advice",
        ));
    }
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
    let mut ours = projection(edited, None)?;
    let base = prepare(opened, &mut ours)?;
    let current_project = read_validated(current, false, None)?;
    let state = State::for_project(&current_project.project)?;
    if state.shared_id.unwrap_or_else(|| state.root.to_string()) != base["header"]["id"] {
        return Err(invalid("IFCX file was replaced (header/id)"));
    }
    let merged = ifcx_save::save_onto(current, opened, &base, &ours, &[]).map_err(invalid)?;
    read_validated(&merged, false, None)?;
    Ok(merged)
}
