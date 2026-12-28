//! Projects of other applications and disciplines, recognized by what their objects say.
use std::collections::BTreeMap;

use pile_plan_core::{
    is_project_package, merge_project_document, read_project_document,
    read_project_document_with_advice, read_project_package, write_ifcpp_string,
    PileConfigurationKey, ProjectDocumentError, ProjectOpenReport, SelectedPileChoice, SkipReason,
    ValidatedPilePlanProject,
};
use serde_json::{json, Value};

const BUILDING: &str = include_str!("../../../schemas/ifcpp/fixtures/shared-building.ifcx");
const PACKAGE: &[u8] =
    include_bytes!("../../../schemas/ifcpp/fixtures/shared-building-package.ifcx");
const ADVICE: &str = include_str!("../../../schemas/ifcpp/fixtures/shared-advice.ifcx");
const HAL: &str = "38235313-3823-8313-b823-531338235313";
const EXTENSION: &str = "6da6cc5e-6da6-8c5e-ada6-cc5e6da6cc5e";

fn open(text: &str) -> ValidatedPilePlanProject {
    read_project_document(text).unwrap_or_else(|error| panic!("{error}"))
}

fn report(read: &ValidatedPilePlanProject) -> &ProjectOpenReport {
    read.open_report.as_ref().expect("a shared project has a report")
}

fn message(text: &str) -> String {
    read_project_document(text).expect_err("the project must be refused").to_string()
}

fn save(read: &ValidatedPilePlanProject) -> String {
    write_ifcpp_string(&read.project).unwrap_or_else(|error| panic!("{error}"))
}

/// All attributes by path, composed the way IFCX does it.
fn composed(text: &str) -> BTreeMap<String, Value> {
    let file: Value = serde_json::from_str(text).unwrap();
    let mut nodes = BTreeMap::<String, Value>::new();
    for node in file["data"].as_array().unwrap() {
        let into = nodes
            .entry(node["path"].as_str().unwrap().into())
            .or_insert_with(|| json!({"children":{}, "inherits":{}, "attributes":{}}));
        for part in ["children", "inherits", "attributes"] {
            for (key, value) in node[part].as_object().into_iter().flatten() {
                into[part][key] = value.clone();
            }
        }
    }
    nodes
}

/// Change the parsed file, for a variant of a fixture.
fn variant(text: &str, change: impl FnOnce(&mut Vec<Value>)) -> String {
    let mut file: Value = serde_json::from_str(text).unwrap();
    change(file["data"].as_array_mut().unwrap());
    serde_json::to_string_pretty(&file).unwrap()
}

fn attribute<'a>(nodes: &'a mut [Value], path: &str, name: &str) -> &'a mut Value {
    nodes
        .iter_mut()
        .filter(|node| node["path"] == path)
        .find_map(|node| node["attributes"].get_mut(name))
        .unwrap()
}

fn skipped(read: &ValidatedPilePlanProject) -> Vec<(SkipReason, usize)> {
    report(read).skipped.iter().map(|item| (item.reason, item.count)).collect()
}

#[test]
fn a_building_model_opens_with_its_pile_plan_and_reports_the_rest() {
    let read = open(BUILDING);
    let project = &read.project;
    assert_eq!(project.metadata.name, "Voorbeeldgebouw");
    assert_eq!(project.inputs.load_points.len(), 4);
    assert_eq!(project.inputs.load_points[0].name, "Oplegging 1");
    assert_eq!(project.inputs.load_points[0].design_load_kn, 612.5);
    assert_eq!(project.inputs.cpts[1].source_id.as_deref(), Some("002"));
    assert!(project.inputs.bearing_capacities.is_empty());
    let [plan] = project.user_state.pile_plans.as_slice() else { panic!("one plan") };
    assert_eq!((plan.id.as_str(), plan.name.as_str()), ("building", "Palenplan gebouw"));
    assert_eq!(plan.selected_piles.len(), 3);
    assert_eq!(plan.revit_marks_by_load_point[&1], "P231");
    assert_eq!(plan.active_pile_sizes, [320]);
    assert_eq!(plan.active_pile_tip_levels, [-12.5, -13.0]);
    let report = report(&read);
    assert_eq!((report.planned_piles, report.model_piles, report.pile_plans), (3, 2, 1));
    assert!(report.skipped.is_empty() && report.advice.is_empty());
    assert_eq!(save(&read), BUILDING);
}

#[test]
fn a_new_pile_number_changes_only_that_value_of_the_element() {
    let mut read = open(BUILDING);
    read.project.user_state.pile_plans[0].revit_marks_by_load_point.insert(1, "P900".into());
    let saved = save(&read);
    let (before, mut after) = (composed(BUILDING), composed(&saved));
    for token in ["12.123456789012344", "48250.1", "C45/55", "\"integrity\": \"x\""] {
        assert!(saved.contains(token), "lost {token}");
    }
    let pile = "/elements/pile-1";
    assert_eq!(after[pile]["attributes"]["openaec::foundation::pile"]["pileNumber"], "P900");
    after.get_mut(pile).unwrap()["attributes"]["openaec::foundation::pile"]["pileNumber"] =
        json!("P231");
    // The plan now also has its settings; every object of another discipline is as it was.
    let settings = "openaec::opps::planSettings";
    let plan = after.get_mut("/pile-plan").unwrap()["attributes"].as_object_mut().unwrap();
    assert!(plan.remove(settings).is_some());
    for (path, node) in &before {
        assert_eq!(&after[path], node, "{path}");
    }
    let order = |text: &str| -> Vec<String> {
        let file: Value = serde_json::from_str(text).unwrap();
        let nodes = file["data"].as_array().unwrap().iter();
        nodes.map(|node| node["path"].as_str().unwrap().into()).collect()
    };
    let kept: Vec<_> = order(&saved).into_iter().filter(|path| before.contains_key(path)).collect();
    assert_eq!(kept, order(BUILDING), "the layers keep their order");

    let again = open(&saved);
    assert_eq!(again.project.user_state, read.project.user_state);
    assert_eq!(again.project.inputs, read.project.inputs);
    assert_eq!(save(&again), saved);
}

#[test]
fn removing_and_restoring_an_assignment_never_removes_the_model_element() {
    let mut read = open(BUILDING);
    let plan = &mut read.project.user_state.pile_plans[0];
    let choice = plan.selected_piles.remove(&2).unwrap();
    let mark = plan.revit_marks_by_load_point.remove(&2).unwrap();
    let saved = save(&read);
    let element = &composed(&saved)["/elements/pile-2"];
    assert!(element["attributes"].get("openaec::foundation::pile").is_none());
    for name in ["bsi::ifc::class", "bsi::ifc::prop::Name", "usd::usdgeom::mesh"] {
        assert_eq!(element["attributes"][name], composed(BUILDING)["/elements/pile-2"]["attributes"][name]);
    }
    let again = open(&saved);
    assert_eq!(report(&again).model_piles, 3);
    let plan = &mut read.project.user_state.pile_plans[0];
    plan.selected_piles.insert(2, choice);
    plan.revit_marks_by_load_point.insert(2, mark);
    assert_eq!(save(&read), BUILDING);
}

#[test]
fn a_new_plan_and_a_removed_load_point_are_found_again() {
    let mut read = open(BUILDING);
    let mut second = read.project.user_state.pile_plans[0].clone();
    second.id = "variant-2".into();
    second.name = "Variant 2".into();
    second.selected_piles.insert(
        4,
        SelectedPileChoice {
            pile: Some(PileConfigurationKey { pile_size_mm: 350, pile_tip_level_mm: -14_000 }),
            external_references: vec![],
        },
    );
    read.project.user_state.pile_plans.push(second);
    read.project.user_state.active_pile_plan_id = "variant-2".into();
    let saved = save(&read);
    let mut again = open(&saved);
    assert_eq!(again.project.user_state, read.project.user_state);

    again.project.inputs.load_points.remove(0);
    for plan in &mut again.project.user_state.pile_plans {
        plan.selected_piles.remove(&1);
        plan.revit_marks_by_load_point.remove(&1);
    }
    let shorter = save(&again);
    let last = open(&shorter);
    assert_eq!(last.project.inputs, again.project.inputs);
    assert_eq!(last.project.user_state, again.project.user_state);
    let nodes = composed(&shorter);
    assert!(nodes.contains_key("/pile-plan/load-1"), "the building still refers to this object");
    assert!(nodes["/planning/piling"] == composed(BUILDING)["/planning/piling"]);
}

#[test]
fn someone_elses_later_change_is_kept_and_a_conflict_is_refused() {
    let mut read = open(BUILDING);
    read.project.user_state.pile_plans[0].revit_marks_by_load_point.insert(1, "P900".into());
    let edited = save(&read);
    let current = BUILDING.replace("48250.1", "51000.25").replace("P232", "P777");
    let merged = merge_project_document(BUILDING, &current, &edited).unwrap();
    for token in ["51000.25", "P777", "P900"] {
        assert!(merged.contains(token), "lost {token}");
    }
    let conflict = BUILDING.replace("P231", "P800");
    let error = merge_project_document(BUILDING, &conflict, &edited).unwrap_err();
    assert!(error.to_string().contains("/elements/pile-1"), "{error}");
}

#[test]
fn a_section_package_is_the_same_project_as_its_json_layers() {
    assert!(is_project_package(PACKAGE) && !is_project_package(BUILDING.as_bytes()));
    let package = read_project_package(PACKAGE).unwrap();
    assert_eq!(package.layers.len(), 4);
    assert_eq!(composed(&package.text), composed(BUILDING));
    let file: Value = serde_json::from_str(&package.text).unwrap();
    assert_eq!(file["header"]["id"], "urn:example:building:project");
    // The schema was inside the package: what the nodes use comes along, the rest does not.
    assert_eq!(file["imports"], json!([]));
    assert!(file["schemas"].get("example::task").is_some());
    assert!(file["schemas"].get("example::unused").is_none());
    let (read, json) = (open(&package.text), open(BUILDING));
    assert_eq!(read.project.inputs, json.project.inputs);
    assert_eq!(read.project.user_state, json.project.user_state);
    assert_eq!(read.open_report, json.open_report);
    assert_eq!(save(&read), package.text);

    for damaged in [&PACKAGE[..PACKAGE.len() / 2], b"PK\x03\x04"] {
        assert!(matches!(
            read_project_package(damaged),
            Err(ProjectDocumentError::InvalidPackage { .. })
        ));
    }
}

#[test]
fn several_advices_stay_apart_until_the_user_chooses() {
    let read = open(ADVICE);
    let report = report(&read);
    assert!(report.advice_choice_required);
    assert!(read.project.inputs.bearing_capacities.is_empty());
    assert_eq!(read.project.metadata.name, "Voorbeeld funderingsadvies");
    let ids: Vec<_> = read.project.inputs.cpts.iter().map(|cpt| cpt.source_id.as_deref()).collect();
    assert_eq!(ids, [Some("S01"), Some("007")]);
    let [hal, extension] = report.advice.as_slice() else { panic!("two advices") };
    assert_eq!((hal.path.as_str(), extension.path.as_str()), (HAL, EXTENSION));
    assert_eq!(hal.calculation.as_deref(), Some("Hal"));
    assert_eq!(extension.calculation.as_deref(), Some("Uitbreiding"));
    assert_ne!(hal.pile_type, extension.pile_type);
    assert_eq!(hal.overlaps, [EXTENSION]);
    assert_eq!(save(&read), ADVICE);

    assert!(read_project_document_with_advice(ADVICE, &[HAL.into(), EXTENSION.into()]).is_err());
    assert!(read_project_document_with_advice(ADVICE, &["no-such-advice".into()]).is_err());
}

#[test]
fn the_chosen_advice_is_used_and_found_again_after_saving() {
    for (chosen, resistance) in [(HAL, 655.2), (EXTENSION, 327.6)] {
        let mut read = read_project_document_with_advice(ADVICE, &[chosen.into()]).unwrap();
        let rows = &read.project.inputs.bearing_capacities;
        assert_eq!((rows[0].pile_tip_level_m, rows[0].frd_kn), (-17.5, resistance));
        assert!(rows.iter().filter(|row| row.missing).count() > 0);
        assert!(rows.iter().filter(|row| row.missing).all(|row| row.frd_kn == 0.0));
        // The choice itself is an edit: the next reader finds the same advice.
        let recorded = save(&read);
        let found = open(&recorded);
        assert!(!report(&found).advice_choice_required);
        assert_eq!(found.project.inputs, read.project.inputs);
        assert_eq!(save(&found), recorded);
        // Also next to a change that someone else saved in the meantime.
        let current = ADVICE.replacen("Voorbeeld funderingsadvies", "Ander onderwerp", 1);
        let merged = merge_project_document(ADVICE, &current, &recorded).unwrap();
        assert_eq!(open(&merged).project.inputs, read.project.inputs);
        assert!(merged.contains("Ander onderwerp"));
        read.project.metadata.name = "Palenplan".into();
        let saved = save(&read);
        let again = open(&saved);
        assert_eq!(again.project.inputs, read.project.inputs);
        assert!(!report(&again).advice_choice_required);
        let used: Vec<_> = report(&again).advice.iter().filter(|item| item.used).collect();
        assert_eq!(used.len(), 1);
        assert_eq!(used[0].path, chosen);
        let (before, after) = (composed(ADVICE), composed(&saved));
        for (path, node) in &before {
            assert_eq!(&after[path], node, "{path}");
        }
        assert_eq!(save(&again), saved);
    }
}

#[test]
fn a_computed_zero_is_a_value_and_a_missing_value_is_not() {
    let read = read_project_document_with_advice(ADVICE, &[HAL.into()]).unwrap();
    let rows = &read.project.inputs.bearing_capacities;
    assert!(rows.iter().any(|row| !row.missing && row.frd_kn == 0.0));
}

#[test]
fn advice_that_the_plan_no_longer_uses_stays_for_its_application() {
    let mut read = read_project_document_with_advice(ADVICE, &[HAL.into()]).unwrap();
    read.project.metadata.name = "Palenplan".into();
    let mut again = open(&save(&read));
    again.project.inputs.bearing_capacities.clear();
    let saved = save(&again);
    assert_eq!(composed(&saved)[HAL], composed(ADVICE)[HAL]);
    // The other advice of the file is not silently taken instead.
    let last = open(&saved);
    assert!(last.project.inputs.bearing_capacities.is_empty());
    assert!(report(&last).advice_choice_required);
}

#[test]
fn the_only_advice_of_the_file_cannot_silently_come_back() {
    let source = variant(ADVICE, |nodes| nodes.retain(|node| node["path"] != EXTENSION));
    let mut read = open(&source);
    read.project.inputs.bearing_capacities.clear();
    let error = write_ifcpp_string(&read.project).unwrap_err().to_string();
    assert!(error.contains("another application"), "{error}");
}

#[test]
fn one_advice_needs_no_choice_and_a_cpt_without_position_is_reported() {
    let source = variant(ADVICE, |nodes| {
        nodes.retain(|node| node["path"] != EXTENSION);
        for node in nodes.iter_mut().filter(|node| node["attributes"]["openaec::cpt"]["sourceId"] == "007") {
            node["attributes"].as_object_mut().unwrap().remove("openaec::cpt");
        }
    });
    let read = open(&source);
    let report = report(&read);
    assert!(!report.advice_choice_required && report.advice[0].used);
    assert_eq!(read.project.inputs.cpts.len(), 1);
    assert!(read.project.inputs.bearing_capacities.iter().all(|row| row.cpt_id == 1));
    let [(SkipReason::AdviceRowWithoutCpt, rows)] = skipped(&read)[..] else { panic!("one reason") };
    assert_eq!(rows + report.advice_rows, 8);
    assert_eq!(save(&read), source);
}

#[test]
fn incomplete_objects_are_left_out_and_named() {
    let source = variant(BUILDING, |nodes| {
        let load = "openaec::foundation::loadPoint";
        attribute(nodes, "/pile-plan/load-1", load).as_object_mut().unwrap().remove("fed");
        attribute(nodes, "/pile-plan/load-4", load).as_object_mut().unwrap().remove("x");
        attribute(nodes, "/pile-plan/cpt-1", "openaec::cpt").as_object_mut().unwrap().remove("y");
        let pile = "openaec::foundation::pile";
        attribute(nodes, "/elements/pile-2", pile).as_object_mut().unwrap().remove("tipLevel");
    });
    let mut read = open(&source);
    assert_eq!(
        skipped(&read),
        [
            (SkipReason::LoadPointWithoutLoad, 1),
            (SkipReason::LoadPointIncomplete, 1),
            (SkipReason::CptWithoutPosition, 1),
            (SkipReason::PileIncomplete, 1),
            (SkipReason::PileWithoutLoadPoint, 1),
        ]
    );
    assert_eq!(report(&read).skipped[0].paths, ["/pile-plan/load-1"]);
    assert_eq!(read.project.user_state.pile_plans[0].selected_piles.len(), 1);
    assert_eq!(save(&read), source);
    // An edit next to it does not fill in, repair or remove what was incomplete.
    read.project.metadata.name = "Ander project".into();
    let saved = save(&read);
    let (before, after) = (composed(&source), composed(&saved));
    for path in ["/pile-plan/load-1", "/pile-plan/load-4", "/pile-plan/cpt-1", "/elements/pile-2"] {
        assert_eq!(before[path], after[path], "{path}");
    }
}

#[test]
fn piles_without_a_plan_get_one_and_two_piles_on_a_load_point_are_not_chosen_between() {
    let source = variant(BUILDING, |nodes| {
        for node in nodes.iter_mut().filter(|node| node["path"] == "/pile-plan") {
            node["attributes"].as_object_mut().unwrap().remove("openaec::foundation::pilePlan");
        }
        attribute(nodes, "/elements/pile-2", "openaec::foundation::pile")["loadPoint"] =
            json!("/pile-plan/load-1");
    });
    let mut read = open(&source);
    assert_eq!(report(&read).pile_plans, 0);
    assert_eq!(skipped(&read), [(SkipReason::SeveralPilesOnLoadPoint, 2)]);
    let plan = &mut read.project.user_state.pile_plans[0];
    assert_eq!(plan.selected_piles.keys().collect::<Vec<_>>(), [&3]);
    assert_eq!(save(&open(&source)), source);
    plan.name = "Palenplan A".into();
    let again = open(&save(&read));
    assert_eq!(again.project.user_state, read.project.user_state);
    assert_eq!(report(&again).pile_plans, 1);
}

#[test]
fn repeated_paths_and_types_are_composed() {
    let source = variant(BUILDING, |nodes| {
        // A stronger layer moves a pile tip, and a type gives its instances a name.
        nodes.push(json!({"path":"/elements/pile-3","attributes":{"openaec::foundation::pile":
            {"loadPoint":"/pile-plan/load-3","pileNumber":"P233","pileSize":320,"tipLevel":-15.25}}}));
        nodes.push(json!({"path":"/pile-plan/load-2","inherits":{"type":"/types/load"}}));
        nodes.push(json!({"path":"/types/load","attributes":{"bsi::ifc::prop::Name":"Kolom",
            "openaec::foundation::loadPoint":{"number":99,"x":0,"y":0,"fed":1}}}));
        nodes.push(json!({"path":"/pile-plan","children":{"cpt-2":null}}));
    });
    let read = open(&source);
    assert_eq!(read.project.inputs.load_points.len(), 4, "a type is not a load point");
    assert_eq!(read.project.inputs.load_points[1].name, "Kolom");
    assert_eq!(read.project.inputs.load_points[1].design_load_kn, 540.0);
    assert_eq!(read.project.inputs.cpts.len(), 2);
    let pile = read.project.user_state.pile_plans[0].selected_piles[&3].pile.clone().unwrap();
    assert_eq!(pile.pile_tip_level_mm, -15_250);
}

#[test]
fn another_application_can_add_advice_to_a_saved_pile_plan() {
    let own = include_str!("../../../schemas/ifcpp/fixtures/minimal.ifcpp");
    let native = save(&open(own));
    assert!(open(&native).open_report.is_none());
    let cpt = composed(&native)
        .into_iter()
        .find(|(_, node)| node["attributes"].get("openaec::cpt").is_some())
        .unwrap()
        .0;
    let source = variant(&native, |nodes| {
        nodes.push(json!({"path":"extern-advies","attributes":{"bsi::ifc::prop::Name":"Nieuw advies",
            "openaec::foundation::bearingAdvice":{"entries":[{"order":0,"cpt":cpt,"pileSize":999,
            "tipLevel":-30,"direction":"compression","availability":"available","resistance":5}]}}}));
    });
    let mut read = open(&source);
    let before = open(&native);
    assert_eq!(read.project.inputs, before.project.inputs);
    let offered = report(&read).advice.iter().find(|item| item.path == "extern-advies").unwrap();
    assert!(!offered.used);
    assert_eq!(save(&read), source);
    read.project.metadata.name = "Hernoemd".into();
    let saved = save(&read);
    assert_eq!(composed(&saved)["extern-advies"], composed(&source)["extern-advies"]);
    assert_eq!(open(&saved).project.inputs, before.project.inputs);
}

#[test]
fn damaged_or_ambiguous_projects_are_refused_with_the_object() {
    let change = |path: &'static str, name: &'static str, field: &'static str, value: Value| {
        variant(BUILDING, move |nodes| attribute(nodes, path, name)[field] = value)
    };
    let load = "openaec::foundation::loadPoint";
    let pile = "openaec::foundation::pile";
    for (source, expected) in [
        (change("/elements/pile-1", pile, "loadPoint", json!("/nowhere")), "/nowhere"),
        (change("/elements/pile-1", pile, "loadPoint", json!("/elements/wall")), "/elements/wall"),
        (change("/pile-plan/load-2", load, "number", json!(1)), "duplicate load point number 1"),
        (change("/pile-plan/load-2", load, "fed", json!("540")), "fed"),
        (change("/pile-plan/cpt-2", "openaec::cpt", "sourceId", json!("001")), "001"),
        (change("/pile-plan", "openaec::project::units", "coordinates", json!("m")), "units"),
        (BUILDING.replace("ifcx_alpha", "ifcx_beta"), "ifcx_beta"),
        (BUILDING.replace("example::task", "openaec::opps::grouping"), "/planning/piling"),
        ("{\"header\":{},\"data\":[]}".into(), "id"),
        ("{\"header\":{\"id\":\"a\",\"ifcxVersion\":\"ifcx_alpha\"},\"data\":[]}".into(), "no data"),
        ("not json".into(), "JSON"),
    ] {
        let error = message(&source);
        assert!(error.contains(expected), "{expected}: {error}");
    }
    let duplicate = variant(ADVICE, |nodes| {
        let entries = &mut attribute(nodes, HAL, "openaec::foundation::bearingAdvice")["entries"];
        let row = entries[0].clone();
        entries.as_array_mut().unwrap().push(row);
    });
    assert!(message(&duplicate).contains(HAL));
}
