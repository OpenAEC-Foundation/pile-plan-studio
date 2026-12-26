use std::{fs, io::Write, path::Path, sync::Mutex};

use pile_plan_core::{merge_project_document, read_project_document};

// The UI and MCP can both save. Never let one observe a half-finished write.
static WRITER: Mutex<()> = Mutex::new(());

fn valid_destination(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    let Some(stem) = lower.strip_suffix(".ifcx") else {
        return false;
    };
    !stem.trim().is_empty()
        && !stem
            .split('.')
            .skip(1)
            .any(|ext| matches!(ext, "ifcpp" | "ifccad" | "ifcx"))
}

pub fn write(path: &Path, contents: &str, opened: Option<&str>) -> Result<(), String> {
    if !valid_destination(path) {
        return Err("Expected a single .ifcx extension".into());
    }
    let _guard = WRITER.lock().map_err(|e| e.to_string())?;
    let current = if opened.is_some() {
        Some(fs::read_to_string(path).map_err(|e| e.to_string())?)
    } else {
        None
    };
    let output = match (opened, &current) {
        (Some(base), Some(latest)) if base != latest => {
            merge_project_document(base, latest, contents).map_err(|e| e.to_string())?
        }
        _ => {
            // A write command must not be a way to publish arbitrary text or legacy JSON.
            let value: serde_json::Value =
                serde_json::from_str(contents.trim_start_matches('\u{feff}'))
                    .map_err(|e| e.to_string())?;
            if !value["data"].is_array() || value["header"]["ifcxVersion"] != "ifcx_alpha" {
                return Err("Expected an IFCX project".into());
            }
            read_project_document(contents).map_err(|e| format!("{e:?}"))?;
            contents.to_owned()
        }
    };
    if current.as_deref() == Some(&output) {
        return Ok(());
    }

    persist(path, output.as_bytes(), current.as_deref())
}

// A drawing is an independent IFCX file. It must never replace a shared
// project, even when a native picker offers to overwrite an existing file.
pub fn write_export(path: &Path, contents: &[u8], drawing: bool) -> Result<(), String> {
    if drawing {
        if !valid_destination(path) {
            return Err("Expected a single .ifcx extension".into());
        }
        let value: serde_json::Value =
            serde_json::from_slice(contents).map_err(|e| e.to_string())?;
        if value["header"]["ifcxVersion"] != "ifcx_alpha" || !value["data"].is_array() {
            return Err("Expected an IFCX drawing".into());
        }
        return persist(path, contents, None);
    }
    let extension = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if matches!(extension.as_str(), "ifcpp" | "ifccad" | "ifcx") {
        return Err("Choose a filename matching the export format".into());
    }
    fs::write(path, contents).map_err(|error| error.to_string())
}

fn persist(path: &Path, bytes: &[u8], current: Option<&str>) -> Result<(), String> {
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))
        .map_err(|e| e.to_string())?;
    temp.write_all(bytes).map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    if let Some(expected) = current {
        if fs::read_to_string(path).map_err(|e| e.to_string())? != expected {
            return Err("The file changed again during save".into());
        }
        temp.persist(path).map_err(|e| e.to_string())?;
    } else {
        temp.persist_noclobber(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const SAMPLE: &str = include_str!("../../../../schemas/ifcpp/fixtures/minimal.ifcpp");

    #[test]
    fn legacy_sources_and_unrelated_destinations_are_never_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        for name in [
            "Plan.IFCPP",
            "Plan.ifcpp.IfCx",
            "Plan.Ifcx.ifcpp",
            "Plan.ifcx.ifcx",
            "Plan.json",
        ] {
            let path = dir.path().join(name);
            assert!(write(&path, SAMPLE, None).is_err());
            assert!(!path.exists());
        }
        let path = dir.path().join("Plan.IfCx");
        write(&path, SAMPLE, None).unwrap();
        assert!(write(&path, SAMPLE, None).is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), SAMPLE);
    }

    #[test]
    fn drawing_exports_never_overwrite_an_existing_project() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("drawing.IFCX");
        let drawing = br#"{"header":{"ifcxVersion":"ifcx_alpha"},"data":[]}"#;
        assert!(write_export(&file, b"csv", false).is_err());
        assert!(write_export(&file, b"csv", true).is_err());
        assert!(write_export(&file.with_extension("IFCCAD"), drawing, true).is_err());
        assert!(write_export(&file.with_extension("IFCPP"), drawing, false).is_err());
        write_export(&file, drawing, true).unwrap();
        fs::write(&file, SAMPLE).unwrap();
        assert!(write_export(&file, drawing, true).is_err());
        assert_eq!(fs::read_to_string(file).unwrap(), SAMPLE);
    }

    #[test]
    fn rereads_the_destination_before_replacing_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Plan.ifcx");
        let theirs = SAMPLE.replace("Voorbeeldproject L17", "Their title");
        let ours = SAMPLE.replace("Voorbeeldproject L17", "Our title");
        fs::write(&path, &theirs).unwrap();
        let error = write(&path, &ours, Some(SAMPLE)).unwrap_err();
        assert!(error.contains("Name"), "{error}");
        assert_eq!(fs::read_to_string(&path).unwrap(), theirs);
        let other = SAMPLE.replacen('{', "{\"other\":1.500,", 1);
        fs::write(&path, other).unwrap();
        write(&path, &ours, Some(SAMPLE)).unwrap();
        let saved = fs::read_to_string(path).unwrap();
        assert!(saved.contains("1.500") && saved.contains("Our title"));
    }
}
