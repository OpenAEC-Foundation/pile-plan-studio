use pile_plan_core::{merge_project_document, read_ifcpp_str, write_ifcpp_string};

const FIXTURE: &str = include_str!("../../../schemas/ifcpp/fixtures/minimal.ifcpp");
const FULL: &str = include_str!("../../../schemas/ifcpp/fixtures/schema-9-complete.ifcpp");

fn rename(text: &str, title: &str) -> String {
    let mut project = read_ifcpp_str(text).unwrap();
    project.metadata.name = title.into();
    write_ifcpp_string(&project).unwrap()
}

fn shared() -> String {
    FIXTURE
        .replacen('{', "{\"acme\":{\"scale\":1.500},", 1)
        .replace("\"header\": {", "\"header\": {\"other\":1.5,")
        .replace("\"schemas\": {}", "\"schemas\": {\"acme::info\":{\"value\":{\"dataType\":\"Object\"}}}")
        .replace("\"imports\": [", "\"imports\": [{\"uri\":\"urn:other\",\"integrity\":\"a\"},")
        .replace("\"data\": [", r#""data": [
        {"path":"wall","attributes":{"acme::value":9007199254740993123}},
        {"path":"wall","inherits":{"type":"w"},"attributes":{"acme::big":0.1234567890123456789012345}},
        {"path":"w","attributes":{}},
        {"path":"18ff8c7d-b816-4f97-9b75-6e63d3c15aec","attributes":{"other::name":"kept"}},"#)
        .replace("\"Fundering\":", "\"wall\":\"wall\",\"Fundering\":")
        .replace("\"pileNumber\": \"001\"", "\"future\": {\"factor\":1.2300},\"pileNumber\": \"001\"")
}

#[test]
fn unchanged_text_is_byte_identical_even_with_bom_foreign_layers_and_repeated_paths() {
    for source in [
        FULL.to_string(),
        format!("\u{feff}{}\n", shared()),
        include_str!("../../../sample_project/sample_project.ifcx").to_string(),
    ] {
        let project = read_ifcpp_str(&source).unwrap();
        assert!(write_ifcpp_string(&project).unwrap() == source);
    }
}

#[test]
fn editing_a_known_field_preserves_unknown_siblings_and_exact_numbers() {
    let source = shared();
    let mut project = read_ifcpp_str(&source).unwrap();
    project.user_state.pile_plans[0]
        .revit_marks_by_load_point
        .insert(17, "P001".into());
    let saved = write_ifcpp_string(&project).unwrap();
    for token in [
        "9007199254740993123",
        "0.1234567890123456789012345",
        "1.2300",
        "1.500",
        "acme::info",
        "other::name",
        "integrity",
        "inherits",
        "P001",
    ] {
        assert!(saved.contains(token), "lost {token}");
    }
    assert_eq!(
        read_ifcpp_str(&saved).unwrap().user_state,
        project.user_state
    );
}

#[test]
fn preserves_concurrent_edits_across_saves_and_refuses_conflicts() {
    let opened = shared();
    let current = opened.replace("9007199254740993123", "9007199254740993999");
    let ours = rename(&opened, "First");
    let saved = merge_project_document(&opened, &current, &ours).unwrap();
    assert!(saved.contains("9007199254740993999") && saved.contains("First"));
    let next = rename(&opened, "Second");
    let saved = merge_project_document(&ours, &saved, &next).unwrap();
    assert!(saved.contains("9007199254740993999") && saved.contains("Second"));
    let conflict =
        merge_project_document(&opened, &rename(&opened, "Someone else"), &ours).unwrap_err();
    assert!(conflict.to_string().contains("Name"), "{conflict}");
    assert!(merge_project_document(&opened, "{}", &ours).is_err());
    assert_eq!(
        merge_project_document(&opened, &current, &opened).unwrap(),
        current
    );
}

#[test]
fn legacy_content_migrates_but_an_unrelated_document_never_becomes_an_empty_plan() {
    let mut legacy = read_ifcpp_str(FULL).unwrap();
    legacy.ifcx_state = None;
    let input = serde_json::to_string(&legacy).unwrap();
    let opened = read_ifcpp_str(&input).unwrap();
    let saved = write_ifcpp_string(&opened).unwrap();
    assert!(saved.contains("\"ifcxVersion\": \"ifcx_alpha\""));
    let reopened = read_ifcpp_str(&saved).unwrap();
    assert_eq!(opened.inputs, reopened.inputs);
    assert_eq!(opened.user_state, reopened.user_state);
    assert!(read_ifcpp_str(r#"{"header":{},"data":[]}"#).is_err());
}

#[test]
fn shared_container_keeps_its_identity_and_only_gains_a_plan_on_edit() {
    let source = include_str!("../../../schemas/ifcpp/fixtures/shared.ifcx");
    let project = read_ifcpp_str(source).unwrap();
    assert!(write_ifcpp_string(&project).unwrap() == source);
    let edited = rename(source, "New pile plan");
    let current = source.replace("9007199254740993123", "9007199254740993999");
    let merged = merge_project_document(source, &current, &edited).unwrap();
    for token in [
        "acme-project-1",
        "9007199254740993999",
        "0.1234567890123456789012345",
        "acmeField",
    ] {
        assert!(merged.contains(token), "lost {token}");
    }
    let reopened = read_ifcpp_str(&merged).unwrap();
    assert_eq!(reopened.metadata.name, "New pile plan");
    assert!(write_ifcpp_string(&reopened).unwrap() == merged);
    assert!(read_ifcpp_str(&source.replace("acme::big", "openaec::opps::document")).is_err());
    assert!(read_ifcpp_str(&source.replace("ifcx_alpha", "unsupported")).is_err());
}
